import { execFileSync } from "node:child_process";
import Database from "better-sqlite3-multiple-ciphers";
import type BetterSqlite3 from "better-sqlite3-multiple-ciphers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEY_FILE_PREFIX = "GF-LOCAL-DB-KEY-V1:";
const KEY_PATTERN = /^[0-9a-f]{64}$/iu;

function powershellScriptPath(projectRoot: string): string {
  return path.join(projectRoot, "scripts", "protect-local-db-key.ps1");
}

function runDpapi(
  projectRoot: string,
  operation: "protect" | "unprotect",
  input: Buffer,
): Buffer {
  if (process.platform !== "win32") {
    throw new Error(
      "The local database key store is available on Windows only.",
    );
  }
  const stdout = execFileSync(
    process.env.LOCAL_DB_KEY_POWERSHELL || "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "RemoteSigned",
      "-File",
      powershellScriptPath(
        path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          "../../../..",
        ),
      ),
      operation,
    ],
    {
      input: input.toString("base64"),
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    },
  ).trim();
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      stdout,
    )
  ) {
    throw new Error(
      "The local database key store returned an invalid payload.",
    );
  }
  return Buffer.from(stdout, "base64");
}

export function protectLocalDatabaseKeyHex(
  keyHex: string,
  projectRoot: string,
): string {
  if (!KEY_PATTERN.test(keyHex)) {
    throw new Error(
      "A local database key must be 32 random bytes in hex form.",
    );
  }
  const protectedKey = runDpapi(
    projectRoot,
    "protect",
    Buffer.from(keyHex, "utf8"),
  );
  return `${KEY_FILE_PREFIX}${protectedKey.toString("base64")}\n`;
}

export function readLocalDatabaseKeyHex(
  keyFilePath: string,
  projectRoot: string,
): string {
  let envelope: string;
  try {
    envelope = fs.readFileSync(keyFilePath, "utf8").trim();
  } catch {
    throw new Error(
      "The DPAPI-protected local database key file is unavailable.",
    );
  }
  if (!envelope.startsWith(KEY_FILE_PREFIX)) {
    throw new Error("The local database key file has an unsupported format.");
  }
  const encoded = envelope.slice(KEY_FILE_PREFIX.length);
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      encoded,
    )
  ) {
    throw new Error("The local database key file is malformed.");
  }
  const protectedKey = Buffer.from(encoded, "base64");
  const plaintext = runDpapi(projectRoot, "unprotect", protectedKey);
  const keyHex = plaintext.toString("utf8");
  plaintext.fill(0);
  if (!KEY_PATTERN.test(keyHex)) {
    throw new Error("The unwrapped local database key has an invalid length.");
  }
  return keyHex;
}

function resolveConfiguredPath(
  configured: string | undefined,
  projectRoot: string,
  fallback: string,
): string {
  const value = configured?.trim() || fallback;
  return path.isAbsolute(value) ? value : path.resolve(projectRoot, value);
}

function isIsolatedTestDatabase(
  databasePath: string,
  projectRoot: string,
): boolean {
  const relative = path.relative(projectRoot, path.resolve(databasePath));
  const segments = relative
    .split(path.sep)
    .map((segment) => segment.toLowerCase());
  return (
    segments.length >= 3 &&
    segments[0] === ".cache" &&
    segments[1] === "test-dbs"
  );
}

export function resolveLocalDatabaseKeyHex(
  databasePath: string,
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const keyFilePath = resolveConfiguredPath(
    env.LOCAL_DB_KEY_PATH,
    projectRoot,
    path.join(".local-data", "local_secretary.key.dpapi"),
  );
  const testDatabase = isIsolatedTestDatabase(databasePath, projectRoot);
  const encryptionRequired =
    !testDatabase ||
    env.LOCAL_DB_ENCRYPTION_REQUIRED?.trim().toLowerCase() === "true";

  if (env.LOCAL_DB_KEY_HEX?.trim()) {
    if (env.NODE_ENV === "production") {
      throw new Error(
        "Production local databases require a DPAPI-protected key file; raw key environment variables are disabled.",
      );
    }
    const testKey = env.LOCAL_DB_KEY_HEX.trim();
    if (!KEY_PATTERN.test(testKey)) {
      throw new Error(
        "LOCAL_DB_KEY_HEX must contain exactly 32 bytes in hex form.",
      );
    }
    return testKey;
  }

  if (fs.existsSync(keyFilePath)) {
    return readLocalDatabaseKeyHex(keyFilePath, projectRoot);
  }
  if (encryptionRequired) {
    throw new Error(
      "The local database requires encryption, but its DPAPI key file is missing. Initialize a new encrypted database path with `npm run local:db-key:init`.",
    );
  }
  return undefined;
}

export function resolveLocalDatabaseKeyPath(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveConfiguredPath(
    env.LOCAL_DB_KEY_PATH,
    projectRoot,
    path.join(".local-data", "local_secretary.key.dpapi"),
  );
}

export function openLocalSqliteDatabase(
  databasePath: string,
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
  options: { readonly?: boolean } = {},
): BetterSqlite3.Database {
  const keyHex = resolveLocalDatabaseKeyHex(databasePath, projectRoot, env);
  if (
    keyHex &&
    fs.existsSync(databasePath) &&
    fs.statSync(databasePath).size >= 16
  ) {
    const file = fs.openSync(databasePath, "r");
    const header = Buffer.alloc(16);
    try {
      fs.readSync(file, header, 0, header.length, 0);
    } finally {
      fs.closeSync(file);
    }
    if (header.toString("binary") === "SQLite format 3\0") {
      throw new Error(
        "The configured local database is plaintext. Use the protected export/import migration path to move it to a new encrypted database.",
      );
    }
  }

  const database = new Database(databasePath, {
    timeout: 5000,
    ...(options.readonly ? { readonly: true, fileMustExist: true } : {}),
  });
  if (!keyHex) return database;

  try {
    database.pragma("cipher = 'sqlcipher'");
    database.pragma("legacy = 4");
    const keyBytes = Buffer.from(keyHex, "utf8");
    try {
      database.key(keyBytes);
      database.prepare("PRAGMA user_version").get();
    } finally {
      keyBytes.fill(0);
    }
    return database;
  } catch {
    database.close();
    throw new Error(
      "The local database cannot be opened with its configured key.",
    );
  }
}
