import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { openLocalSqliteDatabase } from "../apps/api/dist/local-data/database-key.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const ownerId = process.env.LOCAL_OWNER_ID;
const configuredDbPath =
  process.env.LOCAL_DB_PATH || path.join(".local-data", "local_secretary.db");
const dbPath = path.isAbsolute(configuredDbPath)
  ? configuredDbPath
  : path.resolve(projectRoot, configuredDbPath);

if (!ownerId || !UUID_REGEX.test(ownerId)) {
  throw new Error(
    "Set LOCAL_OWNER_ID to the configured owner UUID before pairing.",
  );
}
if (!fs.existsSync(dbPath)) {
  throw new Error(
    "Start the System API once so its local database is initialized.",
  );
}

const db = openLocalSqliteDatabase(dbPath, projectRoot, process.env);
try {
  const table = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rev4_device_pairings'",
    )
    .get();
  if (!table) {
    throw new Error(
      "Start the System API once so it can initialize the local schema.",
    );
  }

  const codeHash = (code) =>
    crypto.createHash("sha256").update(code, "utf8").digest("hex");
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO rev4_device_pairings
      (code_hash, owner_id, created_at, expires_at, used_at, failed_attempts)
    VALUES (?, ?, ?, ?, NULL, 0)
  `);

  let pairingCode;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = crypto.randomInt(100000, 1000000).toString();
    if (
      insert.run(codeHash(candidate), ownerId, createdAt, expiresAt).changes ===
      1
    ) {
      pairingCode = candidate;
      break;
    }
  }
  if (!pairingCode)
    throw new Error("Unable to allocate a unique pairing code.");
  process.stdout.write(`Pairing code: ${pairingCode}\nExpires: ${expiresAt}\n`);
} finally {
  db.close();
}
