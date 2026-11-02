// Live System tests run against the local Supabase Postgres (M2 schema).
// Set DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:25432/postgres;
// without it these tests are skipped.
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PostgresDatabase } from "../apps/api/dist/local-data/postgres-database.js";
import {
  extractBearerToken,
  SupabaseRequestAuthenticator,
} from "../apps/api/dist/auth/supabase-request-authenticator.js";
import { SupabaseFileObjectStore } from "../apps/api/dist/local-data/file-object-store.js";

export const pgSkip = process.env.DATABASE_URL
  ? false
  : "DATABASE_URL is not set";

/**
 * Registers auth.users rows for `ids` (owner FK target) before this file's
 * tests and deletes them afterwards; owner rows cascade. Returns the ids.
 */
export function useTestOwners(...ids) {
  const owners = ids.length ? ids : [randomUUID()];
  test.before(async () => {
    if (pgSkip) return;
    const db = PostgresDatabase.getInstance();
    await db.run("DELETE FROM auth.users WHERE id = ANY(?::uuid[])", [owners]);
    for (const id of owners) {
      await db.run(
        "INSERT INTO auth.users (id, email, aud, role) VALUES (?, ?, 'authenticated', 'authenticated')",
        [id, `${id}@system.test`],
      );
    }
  });
  test.after(async () => {
    if (pgSkip) return;
    const db = PostgresDatabase.getInstance();
    await db.run("DELETE FROM auth.users WHERE id = ANY(?::uuid[])", [owners]);
    await db.close();
  });
  return owners;
}

/** Inserts a live Supabase Auth session for `ownerId`, as OwnerSessionGuard checks. */
export async function insertTestSession(ownerId, sessionId = randomUUID()) {
  await PostgresDatabase.getInstance().run(
    "INSERT INTO auth.sessions (id, user_id, created_at, updated_at) VALUES (?, ?, now(), now())",
    [sessionId, ownerId],
  );
  return sessionId;
}

function unsignedJwt(payload) {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(payload)}.${"s".repeat(43)}`;
}

/**
 * Makes `ownerId` the System owner (OWNER_USER_ID) and replaces only the
 * remote Supabase Auth getUser call: a token's `sub` becomes the user.
 * OwnerSessionGuard and its auth.sessions check stay real.
 */
export function useOwnerAuth(ownerId) {
  process.env.OWNER_USER_ID = ownerId;
  SupabaseRequestAuthenticator.prototype.authenticate = async (header) => {
    const token = extractBearerToken(header);
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    return { user: { id: payload.sub }, supabase: {} };
  };
}

/** Keeps local file bytes in memory instead of Supabase Storage. */
export function useMemoryFileStore() {
  const objects = new Map();
  Object.assign(SupabaseFileObjectStore.prototype, {
    put: async (path, content) => void objects.set(path, Buffer.from(content)),
    get: async (path) => {
      if (!objects.has(path)) throw new Error("LOCAL_FILE_STORAGE_READ_FAILED");
      return objects.get(path);
    },
    remove: async (path) => void objects.delete(path),
  });
  return objects;
}

/** Request headers for a new live session of `userId`. */
export async function ownerHeaders(userId, sessionId = randomUUID()) {
  await insertTestSession(userId, sessionId);
  return {
    authorization: `Bearer ${unsignedJwt({ sub: userId, session_id: sessionId })}`,
    "content-type": "application/json",
  };
}
