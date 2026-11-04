import { Injectable, Optional } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type {
  PersonalMemoryAutoCandidate,
  PersonalMemory,
  PersonalMemoryCandidateCreate,
  PersonalMemoryReview,
} from "@secretary/contracts";
import {
  normalizeMemoryEvidence,
  validateAutomaticMemoryCandidate,
} from "@secretary/contracts";
import { PostgresDatabase } from "./postgres-database.js";
import type { SqliteRow } from "./sqlite-mapping.js";

type MemoryRow = SqliteRow & {
  id: string;
  fact_group_id: string;
  owner_id: string;
  kind: PersonalMemory["kind"];
  key: string | null;
  value: string;
  status: PersonalMemory["status"];
  confidence: number;
  source_conversation_id: string | null;
  source_message_id: string | null;
  source_run_id: string | null;
  source_created_at: string | null;
  created_at: string;
  updated_at: string;
  valid_from: string;
  valid_until: string | null;
  expires_at: string | null;
  supersedes_id: string | null;
  version: number;
};

const MEMORY_SELECT = `
  SELECT id, fact_group_id, owner_id, kind, key, value, status, confidence,
         source_conversation_id, source_message_id, source_run_id,
         source_created_at, created_at, updated_at, valid_from,
         valid_until, expires_at, supersedes_id, version
  FROM memory_items`;

const MAX_OWNER_ITEMS = 5000;
const MAX_SEARCH_RESULTS = 100;
const MEMORY_EMBEDDING_PROFILE_DIMENSIONS: Record<string, number> = {
  "eg-ollama-rqd-v1-d768": 768,
  "eg-ollama-rqd-v2-d512": 512,
  "oai-compat-v1-d768": 768,
};
const PROJECT_MEMORY_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

function embeddingDimensionsForKey(embeddingModelKey: string): number | null {
  const profile = embeddingModelKey.split("/").at(-1) ?? "";
  return MEMORY_EMBEDDING_PROFILE_DIMENSIONS[profile] ?? null;
}

export interface AutomaticMemoryPolicyReceipt {
  action: "stored" | "updated" | "ignored";
  reason:
    | "accepted"
    | "low_confidence"
    | "unsupported_evidence"
    | "sensitive_data"
    | "duplicate"
    | "pending_conflict"
    | "temporal_conflict"
    | "disabled"
    | "limit_reached";
  memoryId: string | null;
}

export interface LocalVectorMemoryCandidate {
  id: string;
  owner_id: string;
  value: string;
  status: "active";
  valid_from: string;
  valid_until: string | null;
  expires_at: string | null;
  embedding_model: string;
  embedding: number[];
}

@Injectable()
export class PersonalMemoryRepository {
  private readonly db: PostgresDatabase;

  public constructor(@Optional() database?: PostgresDatabase) {
    this.db = database ?? PostgresDatabase.getInstance();
  }

  public async createCandidate(
    ownerId: string,
    input: PersonalMemoryCandidateCreate,
    status: "pending" | "active" = "pending",
  ): Promise<PersonalMemory> {
    return runImmediateTransaction(this.db, async () => {
      const now = new Date().toISOString();
      const validFrom = input.valid_from ?? now;
      const validUntil = input.valid_until ?? null;
      const expiresAt = retentionExpiryForMemory(
        input.kind,
        input.expires_at ?? null,
        now,
        validFrom,
      );
      if (expiresAt && Date.parse(expiresAt) <= Date.parse(validFrom)) {
        throw new Error("INVALID_MEMORY_VALIDITY");
      }
      if ((await this.ownerItemCount(ownerId)) >= MAX_OWNER_ITEMS) {
        throw new Error("MEMORY_LIMIT_REACHED");
      }
      const sourceCreatedAt = input.source_conversation_id
        ? await this.assertSource(ownerId, input)
        : null;

      const id = randomUUID();
      await this.db.run(
        `INSERT INTO memory_items
            (id, fact_group_id, owner_id, kind, key, value, status, confidence,
             source_conversation_id, source_message_id, source_run_id,
             source_created_at, created_at, updated_at, valid_from,
             valid_until, expires_at, supersedes_id, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1.0, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)`,
        [
          id,
          id,
          ownerId,
          input.kind,
          input.key ?? null,
          input.value,
          status,
          input.source_conversation_id ?? null,
          input.source_message_id ?? null,
          input.source_run_id ?? null,
          sourceCreatedAt,
          now,
          now,
          new Date(validFrom).toISOString(),
          validUntil ? new Date(validUntil).toISOString() : null,
          expiresAt ? new Date(expiresAt).toISOString() : null,
        ],
      );
      return (await this.get(ownerId, id))!;
    });
  }

  public async applyAutomaticPolicy(
    ownerId: string,
    input: PersonalMemoryAutoCandidate,
    embeddingModelKey: string,
    embedding: number[],
  ): Promise<AutomaticMemoryPolicyReceipt> {
    return runImmediateTransaction(this.db, async () => {
      const source = await this.getSource(ownerId, input);
      if (!source) throw new Error("MEMORY_SOURCE_NOT_FOUND");
      if (
        input.source_created_at &&
        new Date(input.source_created_at).toISOString() !== source.created_at
      ) {
        throw new Error("MEMORY_SOURCE_NOT_FOUND");
      }

      const policy = validateAutomaticMemoryCandidate(input, source.content);
      if (policy !== "accepted") {
        return { action: "ignored", reason: policy, memoryId: null };
      }
      if (
        !embeddingModelKey.trim() ||
        embeddingModelKey.length > 128 ||
        embeddingDimensionsForKey(embeddingModelKey) !== embedding.length ||
        !embedding.every(Number.isFinite)
      ) {
        throw new Error("INVALID_MEMORY_EMBEDDING");
      }

      const now = new Date().toISOString();
      const validFrom = new Date(input.valid_from ?? now).toISOString();
      const expiresAt = retentionExpiryForMemory(
        input.kind,
        input.expires_at ?? null,
        now,
        validFrom,
      );
      const pending = (await this.db.get(
        `SELECT id FROM memory_items
           WHERE owner_id = ? AND kind = ? AND key = ? AND status = 'pending'
           LIMIT 1`,
        [ownerId, input.kind, input.key ?? null],
      )) as { id: string } | undefined;
      if (pending) {
        return {
          action: "ignored",
          reason: "pending_conflict",
          memoryId: pending.id,
        };
      }

      const existing = (await this.db.get(
        `SELECT id, value, valid_from FROM memory_items
           WHERE owner_id = ? AND kind = ? AND key = ? AND status = 'active'
             AND valid_from <= ?
             AND (valid_until IS NULL OR valid_until > ?)
             AND (expires_at IS NULL OR expires_at > ?)
           ORDER BY valid_from DESC, updated_at DESC, id DESC LIMIT 1`,
        [ownerId, input.kind, input.key ?? null, now, now, now],
      )) as { id: string; value: string; valid_from: string } | undefined;
      if (
        existing &&
        normalizeMemoryEvidence(existing.value) ===
          normalizeMemoryEvidence(input.value)
      ) {
        return {
          action: "ignored",
          reason: "duplicate",
          memoryId: existing.id,
        };
      }
      if (
        existing &&
        Date.parse(validFrom) <= Date.parse(existing.valid_from)
      ) {
        return {
          action: "ignored",
          reason: "temporal_conflict",
          memoryId: existing.id,
        };
      }
      const future = (await this.db.get(
        `SELECT id FROM memory_items
           WHERE owner_id = ? AND kind = ? AND key = ? AND status = 'active'
             AND valid_from >= ?
             AND (valid_until IS NULL OR valid_until > ?)
           LIMIT 1`,
        [ownerId, input.kind, input.key ?? null, validFrom, validFrom],
      )) as { id: string } | undefined;
      if (future) {
        return {
          action: "ignored",
          reason: "temporal_conflict",
          memoryId: future.id,
        };
      }
      if ((await this.ownerItemCount(ownerId)) >= MAX_OWNER_ITEMS) {
        return { action: "ignored", reason: "limit_reached", memoryId: null };
      }

      const id = randomUUID();
      const sourceCreatedAt = source.created_at;
      await this.db.run(
        `INSERT INTO memory_items
            (id, fact_group_id, owner_id, kind, key, value, status, confidence,
             source_conversation_id, source_message_id, source_run_id,
             source_created_at, created_at, updated_at, valid_from,
             valid_until, expires_at, supersedes_id, version)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          id,
          id,
          ownerId,
          input.kind,
          input.key ?? null,
          input.value,
          input.confidence,
          input.source_conversation_id!,
          input.source_message_id!,
          input.source_run_id!,
          sourceCreatedAt,
          now,
          now,
          validFrom,
          input.valid_until ? new Date(input.valid_until).toISOString() : null,
          expiresAt,
          existing?.id ?? null,
        ],
      );
      await this.db.run(
        `INSERT INTO memory_embeddings
             (item_id, embedding_model_key, dimensions, embedding, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        [
          id,
          embeddingModelKey,
          embedding.length,
          JSON.stringify(embedding),
          now,
        ],
      );
      if (existing)
        await this.supersedeCurrentFact(
          ownerId,
          input.kind,
          input.key ?? null,
          validFrom,
          id,
          now,
        );
      return {
        action: existing ? "updated" : "stored",
        reason: "accepted",
        memoryId: id,
      };
    });
  }

  public async listPending(
    ownerId: string,
    limit = 100,
  ): Promise<PersonalMemory[]> {
    const rows = (await this.db.all(
      `${MEMORY_SELECT}
         WHERE owner_id = ? AND status = 'pending'
         ORDER BY created_at ASC, id ASC LIMIT ?`,
      [ownerId, clampLimit(limit)],
    )) as MemoryRow[];
    return rows.map(mapMemory);
  }

  public async listActive(
    ownerId: string,
    options: { query?: string; limit?: number; referenceNow?: string } = {},
  ): Promise<PersonalMemory[]> {
    const now = options.referenceNow
      ? new Date(options.referenceNow).toISOString()
      : new Date().toISOString();
    const limit = clampLimit(options.limit ?? MAX_SEARCH_RESULTS);
    const query = options.query?.trim() ?? "";
    const temporal = `m.owner_id = ? AND m.status = 'active'
      AND m.valid_from <= ? AND (m.valid_until IS NULL OR m.valid_until > ?)
      AND (m.expires_at IS NULL OR m.expires_at > ?)`;
    const parameters: Array<string | number> = [ownerId, now, now, now];
    const from = "memory_items m";
    const select = `SELECT m.id, m.fact_group_id, m.owner_id, m.kind, m.key, m.value, m.status,
      m.confidence, m.source_conversation_id, m.source_message_id,
      m.source_run_id, m.source_created_at, m.created_at, m.updated_at,
      m.valid_from, m.valid_until, m.expires_at, m.supersedes_id, m.version`;
    let where = temporal;
    if (query) {
      // Case-insensitive substring match; pg_trgm indexes replace memory_fts.
      const pattern = `%${query.replace(/[\\%_]/gu, (char) => `\\${char}`)}%`;
      where +=
        " AND (COALESCE(m.key, '') ILIKE ? ESCAPE '\\' OR m.value ILIKE ? ESCAPE '\\')";
      parameters.push(pattern, pattern);
    }
    parameters.push(limit);
    const rows = (await this.db.all(
      `${select} FROM ${from}
         WHERE ${where}
         ORDER BY m.valid_from DESC, m.updated_at DESC, m.id DESC
         LIMIT ?`,
      parameters,
    )) as MemoryRow[];
    return rows.map(mapMemory);
  }

  public async get(
    ownerId: string,
    id: string,
  ): Promise<PersonalMemory | null> {
    const row = (await this.db.get(
      `${MEMORY_SELECT} WHERE owner_id = ? AND id = ?`,
      [ownerId, id],
    )) as MemoryRow | undefined;
    return row ? mapMemory(row) : null;
  }

  public async storeEmbedding(
    ownerId: string,
    id: string,
    embeddingModelKey: string,
    embedding: number[],
  ): Promise<boolean> {
    if (
      !embeddingModelKey.trim() ||
      embeddingModelKey.length > 128 ||
      embeddingDimensionsForKey(embeddingModelKey) !== embedding.length ||
      !embedding.every(Number.isFinite)
    ) {
      throw new Error("INVALID_MEMORY_EMBEDDING");
    }
    const item = (await this.db.get(
      "SELECT status FROM memory_items WHERE id = ? AND owner_id = ?",
      [id, ownerId],
    )) as { status: string } | undefined;
    if (!item || !["pending", "active"].includes(item.status)) return false;

    await this.db.run(
      `INSERT INTO memory_embeddings
           (item_id, embedding_model_key, dimensions, embedding, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           embedding_model_key = excluded.embedding_model_key,
           dimensions = excluded.dimensions,
           embedding = excluded.embedding,
           updated_at = excluded.updated_at`,
      [
        id,
        embeddingModelKey,
        embedding.length,
        JSON.stringify(embedding),
        new Date().toISOString(),
      ],
    );
    return true;
  }

  public async searchVector(options: {
    ownerId: string;
    embeddingModelKey: string;
    queryVector: number[];
    referenceNow: string;
    limit: number;
  }): Promise<LocalVectorMemoryCandidate[]> {
    const vectorDimensions = embeddingDimensionsForKey(
      options.embeddingModelKey,
    );
    if (
      vectorDimensions === null ||
      options.queryVector.length !== vectorDimensions ||
      !options.queryVector.every(Number.isFinite) ||
      !Number.isInteger(options.limit) ||
      options.limit < 1 ||
      options.limit > 20
    ) {
      throw new Error("INVALID_MEMORY_VECTOR_SEARCH");
    }
    const now = new Date(options.referenceNow).toISOString();
    const rows = (await this.db.all(
      `SELECT m.id, m.owner_id, m.value, m.status, m.valid_from,
                m.valid_until, m.expires_at, e.embedding_model_key,
                e.embedding::text AS vector_json
         FROM memory_items m
         JOIN memory_embeddings e ON e.item_id = m.id
         WHERE m.owner_id = ? AND m.status = 'active'
           AND m.valid_from <= ?
           AND (m.valid_until IS NULL OR m.valid_until > ?)
           AND (m.expires_at IS NULL OR m.expires_at > ?)
           AND e.embedding_model_key = ? AND e.dimensions = ?
         ORDER BY m.valid_from DESC, m.updated_at DESC, m.id DESC
         LIMIT ?`,
      [
        options.ownerId,
        now,
        now,
        now,
        options.embeddingModelKey,
        vectorDimensions,
        MAX_OWNER_ITEMS,
      ],
    )) as Array<{
      id: string;
      owner_id: string;
      value: string;
      status: "active";
      valid_from: string;
      valid_until: string | null;
      expires_at: string | null;
      embedding_model_key: string;
      vector_json: string;
    }>;

    return rows
      .flatMap((row) => {
        let embedding: unknown;
        try {
          embedding = JSON.parse(row.vector_json) as unknown;
        } catch {
          return [];
        }
        if (
          !Array.isArray(embedding) ||
          embedding.length !== vectorDimensions ||
          !embedding.every(
            (value) => typeof value === "number" && Number.isFinite(value),
          )
        ) {
          return [];
        }
        let dot = 0;
        let normQuery = 0;
        let normEmbedding = 0;
        for (let index = 0; index < vectorDimensions; index += 1) {
          dot += options.queryVector[index] * embedding[index];
          normQuery += options.queryVector[index] ** 2;
          normEmbedding += embedding[index] ** 2;
        }
        return [
          {
            candidate: {
              id: row.id,
              owner_id: row.owner_id,
              value: row.value,
              status: "active" as const,
              valid_from: row.valid_from,
              valid_until: row.valid_until,
              expires_at: row.expires_at,
              embedding_model: row.embedding_model_key,
              embedding,
            },
            similarity:
              normQuery > 0 && normEmbedding > 0
                ? dot / (Math.sqrt(normQuery) * Math.sqrt(normEmbedding))
                : 0,
          },
        ];
      })
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, options.limit)
      .map((ranked) => ranked.candidate);
  }

  public async review(
    ownerId: string,
    id: string,
    input: PersonalMemoryReview,
  ): Promise<{
    item: PersonalMemory | null;
    action: "approved" | "edited" | "rejected";
  }> {
    return runImmediateTransaction(this.db, async () => {
      const candidate = await this.get(ownerId, id);
      if (!candidate || candidate.status !== "pending") {
        throw new Error("MEMORY_NOT_FOUND");
      }
      if (candidate.version !== input.expected_version) {
        throw new Error("MEMORY_VERSION_CONFLICT");
      }
      if (input.action === "reject") {
        await this.deleteRows([candidate.id]);
        await this.auditDeletion();
        return { item: null, action: "rejected" as const };
      }

      const now = new Date().toISOString();
      if (input.action === "edit") {
        if ((await this.ownerItemCount(ownerId)) >= MAX_OWNER_ITEMS) {
          throw new Error("MEMORY_LIMIT_REACHED");
        }
        const validFrom = new Date(input.valid_from).toISOString();
        const validUntil = input.valid_until
          ? new Date(input.valid_until).toISOString()
          : null;
        const expiresAt = retentionExpiryForMemory(
          input.kind,
          input.expires_at,
          now,
          validFrom,
        );
        if (validUntil && Date.parse(validUntil) <= Date.parse(validFrom)) {
          throw new Error("INVALID_MEMORY_VALIDITY");
        }
        if (expiresAt && Date.parse(expiresAt) <= Date.parse(validFrom)) {
          throw new Error("INVALID_MEMORY_VALIDITY");
        }
        const oldEnd = new Date(
          Math.max(Date.parse(now), Date.parse(candidate.valid_from) + 1),
        ).toISOString();
        await this.db.run(
          `UPDATE memory_items SET status = 'superseded', valid_until = ?,
               updated_at = ?, version = version + 1
             WHERE id = ? AND owner_id = ? AND status = 'pending' AND version = ?`,
          [oldEnd, now, candidate.id, ownerId, input.expected_version],
        );
        const newId = await this.insertReviewedVersion(
          ownerId,
          candidate,
          input,
          validFrom,
          validUntil,
          expiresAt,
          now,
        );
        await this.supersedeCurrentFact(
          ownerId,
          input.kind,
          input.key,
          validFrom,
          newId,
          now,
        );
        return {
          item: await this.get(ownerId, newId),
          action: "edited" as const,
        };
      }

      await this.supersedeCurrentFact(
        ownerId,
        candidate.kind,
        candidate.key,
        candidate.valid_from,
        candidate.id,
        now,
      );
      const changed = await this.db.run(
        `UPDATE memory_items SET status = 'active', updated_at = ?,
             version = version + 1
           WHERE id = ? AND owner_id = ? AND status = 'pending' AND version = ?`,
        [now, candidate.id, ownerId, input.expected_version],
      );
      if (changed !== 1) throw new Error("MEMORY_VERSION_CONFLICT");
      return {
        item: await this.get(ownerId, candidate.id),
        action: "approved" as const,
      };
    });
  }

  public async delete(ownerId: string, id: string): Promise<boolean> {
    return runImmediateTransaction(this.db, async () => {
      const memory = await this.get(ownerId, id);
      if (!memory) return false;
      await this.deleteRows(await this.memoryFamily(ownerId, id));
      await this.auditDeletion();
      return true;
    });
  }

  /** Apply the selected retention policy to stored rows and purge expired facts. */
  public async enforceRetentionPolicy(referenceNow = new Date()): Promise<{
    preferencesWithoutExpiry: number;
    boundedProjectFacts: number;
    purgedProjectFacts: number;
  }> {
    const now = referenceNow.toISOString();
    return runImmediateTransaction(this.db, async () => {
      const preferencesWithoutExpiry = await this.db.run(
        `UPDATE memory_items SET expires_at = NULL
           WHERE kind = 'preference' AND expires_at IS NOT NULL`,
        [],
      );
      const projects = (await this.db.all(
        `SELECT id, created_at, valid_from, expires_at FROM memory_items
           WHERE kind = 'project'`,
        [],
      )) as Array<{
        id: string;
        created_at: string;
        valid_from: string;
        expires_at: string | null;
      }>;
      let boundedProjectFacts = 0;
      for (const project of projects) {
        const retentionStart = Math.max(
          Date.parse(project.created_at),
          Date.parse(project.valid_from),
        );
        const maximumExpiry = new Date(
          retentionStart + PROJECT_MEMORY_RETENTION_MS,
        ).toISOString();
        if (
          !project.expires_at ||
          Date.parse(project.expires_at) > Date.parse(maximumExpiry)
        ) {
          await this.db.run(
            "UPDATE memory_items SET expires_at = ? WHERE id = ?",
            [maximumExpiry, project.id],
          );
          boundedProjectFacts += 1;
        }
      }
      const purgedProjectFacts =
        await this.purgeExpiredProjectFactsInTransaction(now);
      return {
        preferencesWithoutExpiry,
        boundedProjectFacts,
        purgedProjectFacts,
      };
    });
  }

  public async purgeExpiredProjectFacts(
    referenceNow = new Date(),
  ): Promise<number> {
    return runImmediateTransaction(
      this.db,
      async () =>
        await this.purgeExpiredProjectFactsInTransaction(
          referenceNow.toISOString(),
        ),
    );
  }

  public async deleteBySourceConversation(
    ownerId: string,
    conversationId: string,
  ): Promise<number> {
    return runImmediateTransaction(
      this.db,
      async () =>
        await this.deleteBySourceConversationInTransaction(
          ownerId,
          conversationId,
        ),
    );
  }

  public async deleteBySourceConversationInTransaction(
    ownerId: string,
    conversationId: string,
  ): Promise<number> {
    const rows = (await this.db.all(
      `SELECT id FROM memory_items
         WHERE owner_id = ? AND source_conversation_id = ?`,
      [ownerId, conversationId],
    )) as Array<{ id: string }>;
    if (rows.length === 0) return 0;
    const ids = new Set<string>();
    for (const row of rows) {
      for (const id of await this.memoryFamily(ownerId, row.id)) ids.add(id);
    }
    await this.deleteRows([...ids]);
    await this.auditDeletion();
    return ids.size;
  }

  private async insertReviewedVersion(
    ownerId: string,
    candidate: PersonalMemory,
    input: Extract<PersonalMemoryReview, { action: "edit" }>,
    validFrom: string,
    validUntil: string | null,
    expiresAt: string | null,
    now: string,
  ): Promise<string> {
    const id = randomUUID();
    const group = (await this.db.get(
      "SELECT fact_group_id FROM memory_items WHERE owner_id = ? AND id = ?",
      [ownerId, candidate.id],
    )) as { fact_group_id: string } | undefined;
    await this.db.run(
      `INSERT INTO memory_items
          (id, fact_group_id, owner_id, kind, key, value, status, confidence,
           source_conversation_id, source_message_id, source_run_id,
           source_created_at, created_at, updated_at, valid_from,
           valid_until, expires_at, supersedes_id, version)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        group?.fact_group_id ?? candidate.id,
        ownerId,
        input.kind,
        input.key,
        input.value,
        candidate.confidence,
        candidate.source_conversation_id,
        candidate.source_message_id,
        candidate.source_run_id,
        candidate.source_created_at,
        now,
        now,
        validFrom,
        validUntil,
        expiresAt,
        candidate.id,
      ],
    );
    return id;
  }

  private async supersedeCurrentFact(
    ownerId: string,
    kind: PersonalMemory["kind"],
    key: string | null,
    validFrom: string,
    newId: string,
    now: string,
  ): Promise<void> {
    if (key === null) return;
    const futureOverlap = await this.db.get(
      `SELECT id FROM memory_items
         WHERE owner_id = ? AND kind = ? AND key = ? AND status = 'active'
           AND id <> ? AND valid_from >= ?
           AND (valid_until IS NULL OR valid_until > ?)
         LIMIT 1`,
      [ownerId, kind, key, newId, validFrom, validFrom],
    );
    if (futureOverlap) throw new Error("MEMORY_TEMPORAL_CONFLICT");
    const prior = (await this.db.get(
      `SELECT id, fact_group_id, valid_from FROM memory_items
         WHERE owner_id = ? AND kind = ? AND key = ? AND status = 'active'
           AND id <> ? AND valid_from < ?
           AND (valid_until IS NULL OR valid_until > ?)
         ORDER BY valid_from DESC, id DESC LIMIT 1`,
      [ownerId, kind, key, newId, validFrom, validFrom],
    )) as { id: string; fact_group_id: string; valid_from: string } | undefined;
    if (!prior) return;
    if (Date.parse(prior.valid_from) >= Date.parse(validFrom)) {
      throw new Error("MEMORY_TEMPORAL_CONFLICT");
    }
    const isEffectiveNow = Date.parse(validFrom) <= Date.parse(now);
    await this.db.run(
      `UPDATE memory_items SET status = ?, valid_until = ?,
           updated_at = ?, version = version + 1
         WHERE id = ? AND owner_id = ? AND status = 'active'`,
      [
        isEffectiveNow ? "superseded" : "active",
        validFrom,
        now,
        prior.id,
        ownerId,
      ],
    );
    const newGroup = (await this.db.get(
      "SELECT fact_group_id FROM memory_items WHERE id = ? AND owner_id = ?",
      [newId, ownerId],
    )) as { fact_group_id: string } | undefined;
    if (newGroup) {
      await this.db.run(
        "UPDATE memory_items SET fact_group_id = ? WHERE owner_id = ? AND fact_group_id = ?",
        [prior.fact_group_id, ownerId, newGroup.fact_group_id],
      );
    }
  }

  private async assertSource(
    ownerId: string,
    input: PersonalMemoryCandidateCreate,
  ): Promise<string> {
    const row = await this.getSource(ownerId, input);
    if (!row) throw new Error("MEMORY_SOURCE_NOT_FOUND");
    if (
      input.source_created_at &&
      new Date(input.source_created_at).toISOString() !== row.created_at
    ) {
      throw new Error("MEMORY_SOURCE_NOT_FOUND");
    }
    return row.created_at;
  }

  private async getSource(
    ownerId: string,
    input: Pick<
      PersonalMemoryAutoCandidate,
      "source_conversation_id" | "source_message_id" | "source_run_id"
    >,
  ): Promise<{ created_at: string; content: string } | null> {
    if (
      !input.source_conversation_id ||
      !input.source_message_id ||
      !input.source_run_id
    ) {
      throw new Error("MEMORY_SOURCE_NOT_FOUND");
    }
    const row = (await this.db.get(
      `SELECT m.id, m.created_at, m.content
         FROM rev4_messages m
         JOIN rev4_conversations c
           ON c.id = m.conversation_id AND c.owner_id = m.owner_id
         WHERE m.id = ? AND m.conversation_id = ? AND m.owner_id = ?
           AND m.run_id = ? AND m.role = 'user' AND c.deleted_at IS NULL`,
      [
        input.source_message_id,
        input.source_conversation_id,
        ownerId,
        input.source_run_id,
      ],
    )) as { created_at: string; content: string } | undefined;
    if (!row) {
      return null;
    }
    return row;
  }

  private async memoryFamily(ownerId: string, id: string): Promise<string[]> {
    const row = (await this.db.get(
      `SELECT fact_group_id FROM memory_items WHERE owner_id = ? AND id = ?`,
      [ownerId, id],
    )) as { fact_group_id: string } | undefined;
    if (!row) return [];
    const rows = (await this.db.all(
      "SELECT id FROM memory_items WHERE owner_id = ? AND fact_group_id = ?",
      [ownerId, row.fact_group_id],
    )) as Array<{ id: string }>;
    return rows.map((item) => item.id);
  }

  private async deleteRows(ids: string[]): Promise<void> {
    for (const id of ids)
      await this.db.run("DELETE FROM memory_items WHERE id = ?", [id]);
  }

  private async purgeExpiredProjectFactsInTransaction(
    now: string,
  ): Promise<number> {
    const rows = (await this.db.all(
      `SELECT id FROM memory_items
         WHERE kind = 'project' AND expires_at IS NOT NULL AND expires_at <= ?`,
      [now],
    )) as Array<{ id: string }>;
    if (rows.length === 0) return 0;
    await this.deleteRows(rows.map((row) => row.id));
    await this.auditDeletion();
    return rows.length;
  }

  private async auditDeletion(): Promise<void> {
    await this.db.run(
      "INSERT INTO memory_deletion_audit(operation_id, occurred_at) VALUES (?, ?)",
      [randomUUID(), new Date().toISOString()],
    );
  }

  private async ownerItemCount(ownerId: string): Promise<number> {
    const row = (await this.db.get(
      "SELECT count(*) AS count FROM memory_items WHERE owner_id = ?",
      [ownerId],
    )) as { count: number };
    return Number(row.count);
  }
}

async function runImmediateTransaction<T>(
  db: PostgresDatabase,
  operation: () => Promise<T>,
): Promise<T> {
  return db.transaction(async () => {
    // One Memory write lock, as SQLite's BEGIN IMMEDIATE gave.
    await db.run("SELECT pg_advisory_xact_lock(hashtext('memory'))");
    return operation();
  });
}

function clampLimit(value: number): number {
  if (!Number.isInteger(value) || value < 1) return 1;
  return Math.min(value, MAX_SEARCH_RESULTS);
}

function retentionExpiryForMemory(
  kind: PersonalMemory["kind"],
  requestedExpiry: string | null,
  storedAt: string,
  validFrom: string,
): string | null {
  if (kind === "preference") return null;
  if (kind !== "project") {
    return requestedExpiry ? new Date(requestedExpiry).toISOString() : null;
  }
  const retentionStart = Math.max(Date.parse(storedAt), Date.parse(validFrom));
  const maximumExpiry = new Date(
    retentionStart + PROJECT_MEMORY_RETENTION_MS,
  ).toISOString();
  if (
    requestedExpiry &&
    Date.parse(requestedExpiry) < Date.parse(maximumExpiry)
  ) {
    return new Date(requestedExpiry).toISOString();
  }
  return maximumExpiry;
}

function mapMemory(row: MemoryRow): PersonalMemory {
  return {
    id: row.id,
    owner_id: row.owner_id,
    kind: row.kind,
    key: row.key,
    value: row.value,
    status: row.status,
    confidence: Number(row.confidence),
    source_conversation_id: row.source_conversation_id,
    source_message_id: row.source_message_id,
    source_run_id: row.source_run_id,
    source_created_at: row.source_created_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    valid_from: row.valid_from,
    valid_until: row.valid_until,
    expires_at: row.expires_at,
    supersedes_id: row.supersedes_id,
    version: Number(row.version),
  };
}
