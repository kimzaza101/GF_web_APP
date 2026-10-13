import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalSqliteDatabase } from "../apps/api/dist/local-data/database-key.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function usage() {
  return [
    "Usage:",
    "  node scripts/manage-local-device-sessions.mjs list",
    "  node scripts/manage-local-device-sessions.mjs revoke <session-uuid> [--confirm]",
    "",
    "Set LOCAL_OWNER_ID and optionally LOCAL_DB_PATH before running.",
    "Revocation is a dry run unless --confirm is supplied.",
  ].join("\n");
}

function parseCommand(args) {
  if (args.length === 1 && args[0] === "list") return { action: "list" };
  if (
    (args.length === 2 || args.length === 3) &&
    args[0] === "revoke" &&
    UUID_REGEX.test(args[1]) &&
    (args.length === 2 || args[2] === "--confirm")
  ) {
    return {
      action: "revoke",
      sessionId: args[1],
      confirmed: args[2] === "--confirm",
    };
  }
  throw new Error(usage());
}

function requiredEnvironment() {
  const ownerId = process.env.LOCAL_OWNER_ID;
  if (!ownerId || !UUID_REGEX.test(ownerId)) {
    throw new Error("Set LOCAL_OWNER_ID to the configured owner UUID.");
  }
  const configuredDbPath =
    process.env.LOCAL_DB_PATH || path.join(".local-data", "local_secretary.db");
  const dbPath = path.isAbsolute(configuredDbPath)
    ? configuredDbPath
    : path.resolve(projectRoot, configuredDbPath);
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Local database does not exist: ${dbPath}`);
  }
  return { ownerId, dbPath };
}

function assertSessionSchema(db) {
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(rev4_device_sessions)")
      .all()
      .map((column) => column.name),
  );
  const required = [
    "session_id",
    "owner_id",
    "device_id",
    "access_expires_at",
    "refresh_expires_at",
    "created_at",
    "last_refreshed_at",
    "revoked_at",
  ];
  if (required.some((column) => !columns.has(column))) {
    throw new Error(
      "Local database is missing the Rev4 device-session schema; start the System API once, then retry.",
    );
  }
}

function listSessions(db, ownerId) {
  const sessions = db
    .prepare(
      `SELECT session_id, device_id, created_at, last_refreshed_at,
              access_expires_at, refresh_expires_at
       FROM rev4_device_sessions
       WHERE owner_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?
       ORDER BY created_at DESC
       LIMIT 100`,
    )
    .all(ownerId, new Date().toISOString());
  if (sessions.length === 0) {
    process.stdout.write("No active device sessions for this owner.\n");
    return;
  }
  for (const session of sessions) {
    process.stdout.write(
      `${JSON.stringify({
        sessionId: session.session_id,
        deviceId: session.device_id,
        createdAt: session.created_at,
        lastRefreshedAt: session.last_refreshed_at,
        accessExpiresAt: session.access_expires_at,
        refreshExpiresAt: session.refresh_expires_at,
      })}\n`,
    );
  }
}

function revokeSession(db, ownerId, sessionId, confirmed) {
  const target = db
    .prepare(
      `SELECT session_id, device_id FROM rev4_device_sessions
       WHERE session_id = ? AND owner_id = ? AND revoked_at IS NULL
         AND refresh_expires_at > ?`,
    )
    .get(sessionId, ownerId, new Date().toISOString());
  if (!target) {
    process.stdout.write(
      "No active session for this configured owner matched that ID.\n",
    );
    return;
  }
  if (!confirmed) {
    process.stdout.write(
      `DRY RUN: would revoke session ${target.session_id} on device ${target.device_id}. Re-run with --confirm to apply.\n`,
    );
    return;
  }

  const revokedAt = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = db
      .prepare(
        `UPDATE rev4_device_sessions SET revoked_at = ?
         WHERE session_id = ? AND owner_id = ? AND revoked_at IS NULL
           AND refresh_expires_at > ?`,
      )
      .run(revokedAt, sessionId, ownerId, revokedAt);
    db.exec("COMMIT;");
    if (result.changes === 1) {
      process.stdout.write(
        `Revoked session ${target.session_id} on device ${target.device_id}.\n`,
      );
    } else {
      process.stdout.write(
        "Session changed before revocation; list active sessions and retry if needed.\n",
      );
    }
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  }
}

try {
  const command = parseCommand(process.argv.slice(2));
  const { ownerId, dbPath } = requiredEnvironment();
  const db = openLocalSqliteDatabase(dbPath, projectRoot, process.env, {
    readonly: command.action === "list",
  });
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    assertSessionSchema(db);
    if (command.action === "list") listSessions(db, ownerId);
    else revokeSession(db, ownerId, command.sessionId, command.confirmed);
  } finally {
    db.close();
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
