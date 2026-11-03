import { fileURLToPath } from "node:url";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { mask, required } from "./lib.mjs";

export function onlyCounts(value) {
  function counts(object) {
    if (
      !object ||
      typeof object !== "object" ||
      Array.isArray(object) ||
      !Object.keys(object).length
    )
      throw new Error("Invalid maintenance counts.");
    const result = {};
    for (const [key, count] of Object.entries(object)) {
      if (
        !/^[a-zA-Z][a-zA-Z0-9]{0,63}$/u.test(key) ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        throw new Error("Invalid maintenance count.");
      result[key] = count;
    }
    return result;
  }
  if (!Number.isSafeInteger(value?.fileUploads) || value.fileUploads < 0)
    throw new Error("Invalid maintenance count.");
  return {
    memory: counts(value.memory),
    runArtifacts: counts(value.runArtifacts),
    fileUploads: value.fileUploads,
  };
}
export async function maintenance({
  fetchImpl = fetch,
  sleep = delay,
  now = Date.now,
  windowMs = 180_000,
} = {}) {
  const base = required("API_BASE_URL").replace(/\/$/u, "");
  const url = new URL(base);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "API_BASE_URL must be HTTPS without credentials/query/fragment.",
    );
  const token = required("MAINTENANCE_TOKEN");
  if (Buffer.byteLength(token) < 32 || /[\r\n]/u.test(token))
    throw new Error("Invalid maintenance token.");
  mask(base);
  mask(token);
  const end = now() + windowMs;
  let healthy = false;
  while (now() < end) {
    const start = now();
    try {
      const response = await fetchImpl(`${base}/health`, {
        redirect: "error",
        signal: AbortSignal.timeout(Math.max(1, Math.min(5000, end - now()))),
      });
      healthy = response.status === 200;
      await response.body?.cancel();
      if (healthy) break;
    } catch {
      /* a sleeping host may not accept connections yet */
    }
    const pause = Math.min(
      Math.max(0, 5000 - (now() - start)),
      Math.max(0, end - now()),
    );
    if (pause) await sleep(pause);
  }
  if (!healthy)
    throw new Error("API did not return health 200 within three minutes.");
  const response = await fetchImpl(`${base}/internal/maintenance`, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(180_000),
  });
  if (response.status !== 200)
    throw new Error("Maintenance did not return HTTP 200.");
  return onlyCounts(await response.json());
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(JSON.stringify(await maintenance()));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
