import pg from "pg";
import { setTimeout as delay } from "node:timers/promises";
import { OpenAICompatibleModelProvider } from "../infra/home-ai-gateway/src/rev4/openai-compatible-model-provider.mjs";
import { buildRemoteMemoryEmbeddingModelKey } from "../infra/home-ai-gateway/src/rev4/memory-embedding-profile.mjs";
import {
  uuid,
  fail,
  parseArgs,
  isMain,
  safeError,
  transaction,
} from "./m9-common.mjs";

export const EMBEDDING_MODEL = "@cf/google/embeddinggemma-300m";
export const EMBEDDING_KEY =
  buildRemoteMemoryEmbeddingModelKey(EMBEDDING_MODEL);
export function embeddingProvider({
  apiBaseUrl,
  apiKey,
  model = EMBEDDING_MODEL,
  fetchImpl = fetch,
  usage,
}) {
  if (model !== EMBEDDING_MODEL || !apiKey || !apiBaseUrl)
    fail("M9_EMBEDDING_CONFIG_REQUIRED");
  const url = new URL(apiBaseUrl);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "api.cloudflare.com" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1\/?$/u.test(url.pathname)
  )
    fail("M9_WORKERS_AI_ENDPOINT_REQUIRED");
  const provider = new OpenAICompatibleModelProvider({
    apiBaseUrl,
    apiKey,
    embeddingModel: model,
    memoryEmbeddingModelKey: EMBEDDING_KEY,
  });
  // The provider returns a vector only. Observe a cloned response to retain
  // numeric usage and HTTP status without changing the Gateway implementation.
  provider.apiFetch = async (route, body, signal) => {
    if (route !== "/embeddings" || body.model !== EMBEDDING_MODEL)
      fail("M9_EMBEDDING_ONLY");
    const response = await fetchImpl(`${provider.apiBaseUrl}${route}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(60000),
      redirect: "error",
    });
    if (response.status === 429) usage.rateLimited = true;
    let payload;
    try {
      payload = await response.clone().json();
    } catch {
      /* Provider validates the original response. */
    }
    const neurons = payload?.usage?.neurons;
    if (
      typeof neurons === "number" &&
      Number.isFinite(neurons) &&
      neurons >= 0
    ) {
      usage.neurons += neurons;
      usage.responsesWithNeurons++;
    } else usage.responsesWithoutNeurons++;
    return response;
  };
  return provider;
}
export async function reembedMemory({
  databaseUrl = process.env.DATABASE_URL,
  ownerId,
  batchSize = 5,
  delayMs = 1000,
  apiBaseUrl = process.env.AI_API_BASE_URL,
  apiKey = process.env.AI_API_KEY,
  model = process.env.AI_EMBEDDING_MODEL || EMBEDDING_MODEL,
  fetchImpl = fetch,
  log = (entry) => console.log(JSON.stringify(entry)),
}) {
  ownerId = uuid(ownerId);
  if (
    !databaseUrl ||
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 20 ||
    !Number.isInteger(delayMs) ||
    delayMs < 0 ||
    delayMs > 60000
  )
    fail("M9_EMBEDDING_CONFIG_REQUIRED");
  const usage = {
    neurons: 0,
    responsesWithNeurons: 0,
    responsesWithoutNeurons: 0,
    rateLimited: false,
  };
  const provider = embeddingProvider({
    apiBaseUrl,
    apiKey,
    model,
    fetchImpl,
    usage,
  });
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  let written = 0;
  let cursor = "00000000-0000-0000-0000-000000000000";
  try {
    await client.query(
      "SELECT pg_advisory_lock(hashtext('m9-data-migration'))",
    );
    while (true) {
      const { rows } = await client.query(
        `SELECT m.id, m.value, m.version, m.updated_at FROM public.memory_items m
        LEFT JOIN public.memory_embeddings e ON e.item_id=m.id
        WHERE m.owner_id=$1 AND m.status='active' AND m.id>$2::uuid
          AND (e.item_id IS NULL OR e.embedding_model_key<>$3 OR e.dimensions<>768 OR e.updated_at<m.updated_at)
        ORDER BY m.id LIMIT $4`,
        [ownerId, cursor, EMBEDDING_KEY, batchSize],
      );
      if (!rows.length) break;
      for (const row of rows) {
        let vector;
        try {
          vector = await provider.embed({
            text: row.value,
            purpose: "document",
            signal: AbortSignal.timeout(60000),
          });
        } catch {
          fail(
            usage.rateLimited
              ? "M9_EMBEDDING_RATE_LIMITED"
              : "M9_EMBEDDING_FAILED",
          );
        }
        if (vector.length !== 768 || !vector.every(Number.isFinite))
          fail("M9_INVALID_VECTOR");
        // Re-check status and version under a lock. Never attach a stale vector
        // after deletion, expiry or an edit while the network call was in flight.
        await transaction(client, async () => {
          const current = await client.query(
            "SELECT id FROM public.memory_items WHERE id=$1 AND owner_id=$2 AND status='active' AND version=$3 AND updated_at=$4 FOR UPDATE",
            [row.id, ownerId, row.version, row.updated_at],
          );
          if (!current.rows.length) fail("M9_MEMORY_CHANGED_DURING_EMBEDDING");
          await client.query(
            `INSERT INTO public.memory_embeddings (item_id, embedding_model_key, dimensions, embedding, updated_at)
            VALUES ($1,$2,768,$3::extensions.vector,now()) ON CONFLICT(item_id) DO UPDATE SET
            embedding_model_key=excluded.embedding_model_key, dimensions=excluded.dimensions, embedding=excluded.embedding, updated_at=excluded.updated_at`,
            [row.id, EMBEDDING_KEY, JSON.stringify(vector)],
          );
        });
        written++;
        cursor = row.id;
      }
      log({
        table: "memory_embeddings",
        count: written,
        neurons: usage.neurons,
      });
      await delay(delayMs);
    }
    return { count: written, ...usage };
  } finally {
    log({
      table: "memory_embeddings",
      count: written,
      neurons: usage.neurons,
      usage_response_count: usage.responsesWithNeurons,
      usage_missing_count: usage.responsesWithoutNeurons,
    });
    await client.end();
  }
}
if (isMain(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2), [
      "--owner-id",
      "--batch-size",
      "--delay-ms",
    ]);
    await reembedMemory({
      ownerId: args["--owner-id"],
      batchSize: Number(args["--batch-size"] ?? 5),
      delayMs: Number(args["--delay-ms"] ?? 1000),
    });
  } catch (error) {
    safeError(error);
  }
}
