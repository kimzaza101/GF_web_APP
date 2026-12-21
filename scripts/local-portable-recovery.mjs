#!/usr/bin/env node
/** Create and restore passphrase-protected, portable SQLCipher recovery archives. */

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import "reflect-metadata";

import {
  openLocalSqliteDatabase,
  protectLocalDatabaseKeyHex,
  resolveLocalDatabaseKeyHex,
} from "../apps/api/dist/local-data/database-key.js";
import {
  createInitialRev4GrantKeyring,
  getRev4GrantKeyStorePath,
  protectRev4GrantKeyringEnvelope,
  readProtectedRev4GrantKeyring,
  writeRev4GrantKeyring,
} from "../apps/api/dist/assistant-runtime/rev4-grant-key-store.js";
import {
  createRecoveryTombstoneRpcClient,
  Rev4RecoveryTombstonesService,
} from "../apps/api/dist/assistant-runtime/rev4-recovery-tombstones.service.js";
import { Rev4ConversationRepository } from "../apps/api/dist/assistant-runtime/rev4-conversation.repository.js";
import { LocalFileRepository } from "../apps/api/dist/local-data/local-file.repository.js";
import { PersonalMemoryRepository } from "../apps/api/dist/local-data/personal-memory.repository.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARCHIVE_MAGIC = Buffer.from("GFREC002", "ascii");
const ARCHIVE_VERSION = 1;
const KDF_LOG_N = 17;
const KDF_N = 2 ** KDF_LOG_N;
const KDF_R = 8;
const KDF_P = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 8 + 1 + 4 + 4 + 4 + SALT_BYTES + IV_BYTES;
const KEY_BYTES = 32;
const MAX_MANIFEST_BYTES = 16 * 1024;
const MAX_PASSPHRASE_BYTES = 1024;
const MIN_PASSPHRASE_BYTES = 20;
const SNAPSHOT_MAX_BYTES = 2 ** 38;
const ARCHIVE_MAX_BYTES =
  HEADER_BYTES +
  4 +
  MAX_MANIFEST_BYTES +
  KEY_BYTES +
  SNAPSHOT_MAX_BYTES +
  TAG_BYTES;
const SNAPSHOT_DIGEST = /^[0-9a-f]{64}$/u;
const KEY_HEX = /^[0-9a-f]{64}$/iu;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function pathEntryExists(filePath) {
  return fs.lstatSync(filePath, { throwIfNoEntry: false }) !== undefined;
}
async function safeHashFile(filePath) {
  const hash = crypto.createHash("sha256");
  let bytes = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { bytes, sha256: hash.digest("hex") };
}

function requireAbsolute(rawPath, label) {
  if (typeof rawPath !== "string" || !path.isAbsolute(rawPath)) {
    throw new Error(`${label} must be an absolute path.`);
  }
  return path.resolve(rawPath);
}

function requireNewFilePath(rawPath, label) {
  const resolved = requireAbsolute(rawPath, label);
  const unresolvedParent = path.dirname(resolved);
  if (fs.lstatSync(unresolvedParent).isSymbolicLink()) {
    throw new Error(`${label} parent must not be a link.`);
  }
  const parent = fs.realpathSync(unresolvedParent);
  if (!fs.statSync(parent).isDirectory()) {
    throw new Error(`${label} parent must be a directory.`);
  }
  const destination = path.join(parent, path.basename(resolved));
  if (pathEntryExists(destination)) {
    throw new Error(`${label} already exists or its parent is a link.`);
  }
  return destination;
}

function readPassphraseBytes(value) {
  const passphrase = Buffer.isBuffer(value)
    ? Buffer.from(value)
    : Buffer.from(String(value).normalize("NFC"), "utf8");
  try {
    assertRecoverySecretLength(passphrase);
    return passphrase;
  } catch (error) {
    passphrase.fill(0);
    throw error;
  }
}

export function assertRecoverySecretLength(secretBytes) {
  if (
    !Buffer.isBuffer(secretBytes) ||
    secretBytes.length < MIN_PASSPHRASE_BYTES ||
    secretBytes.length > MAX_PASSPHRASE_BYTES
  ) {
    throw new Error("Recovery secret must be 20 to 1024 UTF-8 bytes.");
  }
  return secretBytes.length;
}

function deriveKey(passphraseInput, salt) {
  const passphrase = readPassphraseBytes(passphraseInput);
  try {
    return crypto.scryptSync(passphrase, salt, KEY_BYTES, {
      N: KDF_N,
      r: KDF_R,
      p: KDF_P,
      maxmem: 256 * 1024 * 1024,
    });
  } finally {
    passphrase.fill(0);
  }
}

function createHeader(salt, iv) {
  const header = Buffer.alloc(HEADER_BYTES);
  ARCHIVE_MAGIC.copy(header, 0);
  header.writeUInt8(ARCHIVE_VERSION, 8);
  header.writeUInt32BE(KDF_LOG_N, 9);
  header.writeUInt32BE(KDF_R, 13);
  header.writeUInt32BE(KDF_P, 17);
  salt.copy(header, 21);
  iv.copy(header, 21 + SALT_BYTES);
  return header;
}

function parseHeader(header) {
  if (
    header.length !== HEADER_BYTES ||
    !header.subarray(0, 8).equals(ARCHIVE_MAGIC)
  ) {
    throw new Error("Unsupported portable recovery archive.");
  }
  if (
    header.readUInt8(8) !== ARCHIVE_VERSION ||
    header.readUInt32BE(9) !== KDF_LOG_N ||
    header.readUInt32BE(13) !== KDF_R ||
    header.readUInt32BE(17) !== KDF_P
  ) {
    throw new Error("Portable recovery archive parameters are unsupported.");
  }
  return {
    salt: header.subarray(21, 21 + SALT_BYTES),
    iv: header.subarray(21 + SALT_BYTES, HEADER_BYTES),
  };
}

function validateManifest(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.archiveVersion !== ARCHIVE_VERSION ||
    value.ownerScope !== "single-local-owner" ||
    !Number.isSafeInteger(value.schemaVersion) ||
    value.schemaVersion < 1 ||
    value.schemaVersion > 100 ||
    !Number.isSafeInteger(value.snapshotBytes) ||
    value.snapshotBytes <= 0 ||
    value.snapshotBytes > SNAPSHOT_MAX_BYTES ||
    typeof value.snapshotSha256 !== "string" ||
    !SNAPSHOT_DIGEST.test(value.snapshotSha256) ||
    typeof value.createdAt !== "string" ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    !value.tableCounts ||
    typeof value.tableCounts !== "object" ||
    Array.isArray(value.tableCounts)
  ) {
    throw new Error("Recovery archive manifest is invalid.");
  }
  const tableEntries = Object.entries(value.tableCounts);
  if (
    tableEntries.length > 512 ||
    tableEntries.some(
      ([name, count]) =>
        !/^[A-Za-z0-9_]+$/u.test(name) ||
        !Number.isSafeInteger(count) ||
        count < 0,
    )
  ) {
    throw new Error("Recovery archive table inventory is invalid.");
  }
  return value;
}

function createPayloadParser(snapshotPath) {
  let pending = Buffer.alloc(0);
  let manifestLength;
  let manifest;
  let databaseKey;
  let snapshotBytes = 0;
  const snapshotHash = crypto.createHash("sha256");

  const parser = new Transform({
    transform(chunk, _encoding, callback) {
      try {
        let data = Buffer.from(chunk);
        if (!databaseKey) {
          pending = pending.length ? Buffer.concat([pending, data]) : data;
          data = Buffer.alloc(0);
          if (manifestLength === undefined && pending.length >= 4) {
            manifestLength = pending.readUInt32BE(0);
            if (manifestLength < 2 || manifestLength > MAX_MANIFEST_BYTES) {
              throw new Error("Recovery archive manifest length is invalid.");
            }
          }
          const prefixBytes =
            manifestLength === undefined
              ? Number.POSITIVE_INFINITY
              : 4 + manifestLength + KEY_BYTES;
          if (pending.length >= prefixBytes) {
            const manifestStart = 4;
            const manifestEnd = manifestStart + manifestLength;
            manifest = validateManifest(
              JSON.parse(
                pending.subarray(manifestStart, manifestEnd).toString("utf8"),
              ),
            );
            databaseKey = Buffer.from(
              pending.subarray(manifestEnd, manifestEnd + KEY_BYTES),
            );
            data = Buffer.from(pending.subarray(manifestEnd + KEY_BYTES));
            pending.fill(0);
            pending = Buffer.alloc(0);
          }
        }

        if (databaseKey && data.length) {
          snapshotBytes += data.length;
          if (snapshotBytes > manifest.snapshotBytes) {
            throw new Error(
              "Recovery archive snapshot exceeds its manifest size.",
            );
          }
          snapshotHash.update(data);
          this.push(data);
        }
        callback();
      } catch (error) {
        callback(error instanceof Error ? error : new Error(String(error)));
      }
    },
    flush(callback) {
      try {
        if (!databaseKey || !manifest || pending.length) {
          throw new Error("Recovery archive payload is truncated.");
        }
        const actualHash = snapshotHash.digest("hex");
        if (
          snapshotBytes !== manifest.snapshotBytes ||
          !crypto.timingSafeEqual(
            Buffer.from(actualHash, "hex"),
            Buffer.from(manifest.snapshotSha256, "hex"),
          )
        ) {
          throw new Error("Recovery archive snapshot reconciliation failed.");
        }
        callback();
      } catch (error) {
        callback(error instanceof Error ? error : new Error(String(error)));
      }
    },
  });

  parser.recovery = () => ({
    manifest,
    databaseKey: databaseKey ? Buffer.from(databaseKey) : undefined,
  });
  parser.wipe = () => {
    pending.fill(0);
    databaseKey?.fill(0);
    pending = Buffer.alloc(0);
    databaseKey = undefined;
  };
  parser.snapshotPath = snapshotPath;
  return parser;
}

export async function createPortableRecoveryArchive({
  snapshotPath,
  databaseKeyHex,
  schemaVersion,
  tableCounts,
  passphrase,
  archivePath,
  createdAt = new Date().toISOString(),
}) {
  const resolvedSnapshot = fs.realpathSync(
    requireAbsolute(snapshotPath, "SQLCipher snapshot"),
  );
  if (
    !fs.statSync(resolvedSnapshot).isFile() ||
    !KEY_HEX.test(databaseKeyHex)
  ) {
    throw new Error("SQLCipher snapshot or database key is invalid.");
  }
  const snapshotHeader = Buffer.alloc(16);
  const snapshotHandle = fs.openSync(resolvedSnapshot, "r");
  try {
    fs.readSync(snapshotHandle, snapshotHeader, 0, snapshotHeader.length, 0);
  } finally {
    fs.closeSync(snapshotHandle);
  }
  if (snapshotHeader.toString("binary") === "SQLite format 3\0") {
    throw new Error("Refusing to package a plaintext SQLite snapshot.");
  }
  const snapshotDatabase = openLocalSqliteDatabase(
    resolvedSnapshot,
    ROOT,
    {
      NODE_ENV: "recovery",
      LOCAL_DB_ENCRYPTION_REQUIRED: "true",
      LOCAL_DB_KEY_HEX: databaseKeyHex,
    },
    { readonly: true },
  );
  try {
    ensureDatabaseIntegrity(snapshotDatabase);
    ensureSingleOwnerScope(snapshotDatabase);
    const actualCounts = getRecoveryTableInventory(snapshotDatabase);
    if (
      snapshotDatabase.pragma("user_version", { simple: true }) !==
        schemaVersion ||
      JSON.stringify(actualCounts) !== JSON.stringify(tableCounts)
    ) {
      throw new Error(
        "Recovery archive snapshot schema or counts do not match its inventory.",
      );
    }
  } finally {
    snapshotDatabase.close();
  }
  const snapshot = await safeHashFile(resolvedSnapshot);
  if (snapshot.bytes <= 16 || snapshot.bytes > SNAPSHOT_MAX_BYTES) {
    throw new Error("SQLCipher snapshot size is outside the supported range.");
  }
  const manifest = validateManifest({
    archiveVersion: ARCHIVE_VERSION,
    ownerScope: "single-local-owner",
    schemaVersion,
    snapshotBytes: snapshot.bytes,
    snapshotSha256: snapshot.sha256,
    createdAt,
    tableCounts,
  });
  const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
  if (manifestBytes.length > MAX_MANIFEST_BYTES) {
    throw new Error("Recovery archive table inventory is too large.");
  }
  const destination = requireNewFilePath(
    archivePath,
    "Recovery archive destination",
  );
  if (!destination.toLowerCase().endsWith(".gfrec")) {
    throw new Error(
      "Recovery archive destination must use the .gfrec extension.",
    );
  }
  const keyBytes = Buffer.from(databaseKeyHex, "hex");
  const prefix = Buffer.alloc(4 + manifestBytes.length + KEY_BYTES);
  prefix.writeUInt32BE(manifestBytes.length, 0);
  manifestBytes.copy(prefix, 4);
  keyBytes.copy(prefix, 4 + manifestBytes.length);
  let stagedPath;
  let archiveKey;
  try {
    stagedPath = `${destination}.${crypto.randomUUID()}.partial`;
    const salt = crypto.randomBytes(SALT_BYTES);
    const iv = crypto.randomBytes(IV_BYTES);
    const header = createHeader(salt, iv);
    archiveKey = deriveKey(passphrase, salt);
    const cipher = crypto.createCipheriv("aes-256-gcm", archiveKey, iv, {
      authTagLength: TAG_BYTES,
    });
    cipher.setAAD(header);
    async function* plaintextPayload() {
      yield prefix;
      for await (const chunk of fs.createReadStream(resolvedSnapshot))
        yield chunk;
    }
    fs.writeFileSync(stagedPath, header, { flag: "wx" });
    await pipeline(
      Readable.from(plaintextPayload()),
      cipher,
      fs.createWriteStream(stagedPath, { flags: "a" }),
    );
    const tag = cipher.getAuthTag();
    const handle = fs.openSync(stagedPath, "a");
    try {
      fs.writeSync(handle, tag);
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    fs.renameSync(stagedPath, destination);
    const archive = await safeHashFile(destination);
    return {
      archiveBytes: archive.bytes,
      archiveSha256: archive.sha256,
      snapshotBytes: snapshot.bytes,
      snapshotSha256: snapshot.sha256,
      schemaVersion: manifest.schemaVersion,
      kdf: "scrypt-n131072-r8-p1",
      encryption: "AES-256-GCM",
    };
  } finally {
    archiveKey?.fill(0);
    keyBytes.fill(0);
    prefix.fill(0);
    if (stagedPath && fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
  }
}

export async function openPortableRecoveryArchive({
  archivePath,
  snapshotPath,
  passphrase,
}) {
  const archive = fs.realpathSync(
    requireAbsolute(archivePath, "Recovery archive"),
  );
  const snapshot = requireNewFilePath(
    snapshotPath,
    "Recovery staging snapshot",
  );
  const descriptor = fs.openSync(archive, "r");
  let header;
  let tag;
  let archiveSize;
  try {
    const stat = fs.fstatSync(descriptor);
    archiveSize = stat.size;
    if (
      !stat.isFile() ||
      archiveSize <= HEADER_BYTES + TAG_BYTES + 4 + KEY_BYTES ||
      archiveSize > ARCHIVE_MAX_BYTES
    ) {
      throw new Error("Portable recovery archive is truncated.");
    }
    header = Buffer.alloc(HEADER_BYTES);
    tag = Buffer.alloc(TAG_BYTES);
    if (
      fs.readSync(descriptor, header, 0, HEADER_BYTES, 0) !== HEADER_BYTES ||
      fs.readSync(descriptor, tag, 0, TAG_BYTES, archiveSize - TAG_BYTES) !==
        TAG_BYTES
    ) {
      throw new Error("Portable recovery archive is truncated.");
    }
  } finally {
    fs.closeSync(descriptor);
  }
  const { salt, iv } = parseHeader(header);
  const archiveKey = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", archiveKey, iv, {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const parser = createPayloadParser(snapshot);
  try {
    await pipeline(
      fs.createReadStream(archive, {
        start: HEADER_BYTES,
        end: archiveSize - TAG_BYTES - 1,
      }),
      decipher,
      parser,
      fs.createWriteStream(snapshot, { flags: "wx" }),
    );
    const recovery = parser.recovery();
    return {
      ...recovery,
      snapshotPath: snapshot,
      archiveBytes: archiveSize,
      archiveSha256: (await safeHashFile(archive)).sha256,
      kdf: "scrypt-n131072-r8-p1",
      encryption: "AES-256-GCM",
    };
  } catch (error) {
    if (fs.existsSync(snapshot)) fs.unlinkSync(snapshot);
    throw error;
  } finally {
    archiveKey.fill(0);
    tag.fill(0);
    parser.wipe();
  }
}

export function getRecoveryTableInventory(database) {
  const names = database
    .pragma("table_list")
    .filter(
      (table) =>
        table.schema === "main" &&
        table.type === "table" &&
        !table.name.startsWith("sqlite_"),
    )
    .map((table) => table.name)
    .sort();
  const counts = {};
  for (const name of names) {
    const quoted = `"${name.replaceAll('"', '""')}"`;
    counts[name] = database
      .prepare(`SELECT COUNT(*) AS count FROM ${quoted}`)
      .get().count;
  }
  return counts;
}

export function ensureSingleOwnerScope(database) {
  const tables = database
    .pragma("table_list")
    .filter(
      (table) =>
        table.schema === "main" &&
        table.type === "table" &&
        !table.name.startsWith("sqlite_"),
    );
  if (!tables.some((table) => table.name === "rev4_local_owner_binding")) {
    throw new Error("Recovery requires one local Owner binding.");
  }
  const bindingRows = database
    .prepare("SELECT owner_id FROM rev4_local_owner_binding")
    .all();
  const ownerId =
    bindingRows.length === 1 && typeof bindingRows[0].owner_id === "string"
      ? bindingRows[0].owner_id
      : undefined;
  if (!ownerId) {
    throw new Error("Recovery requires exactly one local Owner binding.");
  }

  let ownerTableCount = 0;
  for (const table of tables) {
    const tableName = `"${table.name.replaceAll('"', '""')}"`;
    const columns = database
      .pragma(`table_xinfo(${tableName})`)
      .map((column) => column.name);
    const ownerColumn = columns.includes("owner_id")
      ? "owner_id"
      : columns.includes("user_id")
        ? "user_id"
        : table.name === "profiles" && columns.includes("id")
          ? "id"
          : undefined;
    if (!ownerColumn) continue;
    ownerTableCount += 1;
    const quotedColumn = `"${ownerColumn}"`;
    const result = database
      .prepare(
        `SELECT SUM(CASE WHEN ${quotedColumn} IS NULL OR ${quotedColumn} <> ? THEN 1 ELSE 0 END) AS mismatches FROM ${tableName}`,
      )
      .get(ownerId);
    if (result.mismatches > 0) {
      throw new Error(
        "Recovery refuses rows outside the single local Owner binding.",
      );
    }
  }
  return { ownerBindingCount: 1, ownerTableCount };
}

function ensureDatabaseIntegrity(database) {
  if (database.pragma("integrity_check", { simple: true }) !== "ok") {
    throw new Error("SQLCipher integrity_check failed.");
  }
  if (database.pragma("foreign_key_check").length > 0) {
    throw new Error("SQLCipher foreign_key_check reported violations.");
  }
}

function configuredDatabasePath() {
  const configured =
    process.env.LOCAL_DB_PATH ||
    path.join(ROOT, ".local-data", "local_secretary.db");
  return path.resolve(configured);
}

function assertLocalDPath(filePath, label) {
  const resolved = path.resolve(filePath);
  if (path.parse(resolved).root.toLowerCase() !== "d:\\") {
    throw new Error(`${label} must stay on D:.`);
  }
  return resolved;
}

function runPowerShellJson(script) {
  const output = execFileSync(
    process.env.LOCAL_RECOVERY_POWERSHELL || "powershell.exe",
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
    {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return JSON.parse(output.trim());
}

export function verifyIndependentRecoveryTarget(targetPath) {
  if (process.platform !== "win32") {
    throw new Error(
      "Independent recovery targets are verified on Windows only.",
    );
  }
  const destination = requireAbsolute(
    targetPath,
    "Recovery archive destination",
  );
  const parent = fs.realpathSync(path.dirname(destination));
  const resolved = path.join(parent, path.basename(destination));
  const approvedRoot = path
    .resolve("H:\\My Drive\\AIIIIIIIIIIII")
    .toLowerCase();
  const normalizedParent = path.resolve(parent).toLowerCase();
  if (
    normalizedParent !== approvedRoot &&
    !normalizedParent.startsWith(`${approvedRoot}${path.sep.toLowerCase()}`)
  ) {
    throw new Error(
      "Recovery archive must be inside the Owner-approved H:\\My Drive\\AIIIIIIIIIIII folder.",
    );
  }
  if (!resolved.toLowerCase().endsWith(".gfrec")) {
    throw new Error(
      "Recovery archive destination must use the .gfrec extension.",
    );
  }
  if (pathEntryExists(resolved)) {
    throw new Error(
      "Recovery archive destination already exists; overwrite is disabled.",
    );
  }
  const check = String.raw`
$ErrorActionPreference = 'Stop'
$logical = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='H:'"
$running = @(Get-Process -Name GoogleDriveFS -ErrorAction SilentlyContinue).Count -gt 0
$mount = $logical -and $running
if (-not $mount) { throw 'Owner-approved Google Drive My Drive mount is unavailable.' }
[pscustomobject]@{ provider='Google Drive File Stream'; mountAvailable=$true; driveType=[int]$logical.DriveType } | ConvertTo-Json -Compress
`;
  const provider = runPowerShellJson(check);
  if (
    provider.provider !== "Google Drive File Stream" ||
    provider.mountAvailable !== true
  ) {
    throw new Error(
      "Recovery destination did not verify as the approved offsite mount.",
    );
  }
  return {
    destination: resolved,
    provider: provider.provider,
    archiveExtension: ".gfrec",
  };
}

export function ensureRecoveryGrantKeyStore(
  projectRoot = ROOT,
  env = process.env,
) {
  const filePath = getRev4GrantKeyStorePath(projectRoot, env);
  if (pathEntryExists(filePath)) {
    const entry = fs.lstatSync(filePath);
    if (!entry.isFile() || entry.isSymbolicLink()) {
      throw new Error("Existing System grant key store is not a regular file.");
    }
    readProtectedRev4GrantKeyring(projectRoot, env);
    return {
      filePath,
      created: false,
      previousProfileGrantsInvalidated: false,
    };
  }
  const keyring = createInitialRev4GrantKeyring();
  writeRev4GrantKeyring(keyring, projectRoot, env);
  return {
    filePath,
    created: true,
    previousProfileGrantsInvalidated: true,
  };
}

async function readHidden(label) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new Error("Recovery secret input requires an interactive terminal.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      input.removeListener("data", onData);
      input.removeListener("error", onError);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else {
        const result = Buffer.from(value.normalize("NFC"), "utf8");
        value = "";
        resolve(result);
      }
      if (error) value = "";
    };
    const onError = (error) => finish(error);
    const onData = (chunk) => {
      const text = String(chunk);
      for (const character of text) {
        if (character === "\u0003" || character === "\u0004") {
          finish(new Error("Recovery secret entry was cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\b" || character === "\u007f") {
          value = [...value].slice(0, -1).join("");
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    process.stdout.write(label);
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
    input.once("error", onError);
  });
}

async function readNewSecret() {
  const first = await readHidden(
    "Recovery secret (hidden; 20-1024 UTF-8 bytes; save it in Owner password manager and a separate offline copy first): ",
  );
  let second;
  try {
    assertRecoverySecretLength(first);
    second = await readHidden("Re-enter recovery secret (hidden): ");
    assertRecoverySecretLength(second);
    if (
      first.length !== second.length ||
      !crypto.timingSafeEqual(first, second)
    ) {
      throw new Error("Recovery secret entries do not match.");
    }
    return first;
  } catch (error) {
    first.fill(0);
    throw error;
  } finally {
    second?.fill(0);
  }
}

export async function readRecoverySecretFromPipe(pipePath) {
  const prefix = "\\\\.\\pipe\\gf-recovery-";
  if (
    typeof pipePath !== "string" ||
    !pipePath.toLowerCase().startsWith(prefix) ||
    !/^[0-9a-f]{32}$/iu.test(pipePath.slice(prefix.length))
  ) {
    throw new Error("Recovery secret pipe path is invalid.");
  }

  const chunks = [];
  let receivedBytes = 0;
  let frame;
  try {
    frame = await new Promise((resolve, reject) => {
      const client = net.createConnection({ path: pipePath });
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        client.removeAllListeners("data");
        client.removeAllListeners("end");
        client.removeAllListeners("error");
        client.removeAllListeners("timeout");
        client.removeAllListeners("close");
        client.destroy();
        if (error) reject(error);
        else resolve(value);
      };

      client.setTimeout(30_000);
      client.on("data", (chunk) => {
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_PASSPHRASE_BYTES + 4) {
          chunk.fill(0);
          finish(new Error("Recovery secret pipe payload is invalid."));
          return;
        }
        chunks.push(Buffer.from(chunk));
        chunk.fill(0);
      });
      client.once("end", () => {
        finish(undefined, Buffer.concat(chunks, receivedBytes));
      });
      client.once("error", () => {
        finish(new Error("Recovery secret pipe could not be read."));
      });
      client.once("timeout", () => {
        finish(new Error("Recovery secret pipe timed out."));
      });
      client.once("close", () => {
        finish(
          new Error("Recovery secret pipe closed before its payload ended."),
        );
      });
    });

    if (frame.length < 4) {
      throw new Error("Recovery secret pipe payload is invalid.");
    }
    const secretBytes = frame.readUInt32LE(0);
    if (
      secretBytes < MIN_PASSPHRASE_BYTES ||
      secretBytes > MAX_PASSPHRASE_BYTES ||
      frame.length !== secretBytes + 4
    ) {
      throw new Error("Recovery secret pipe payload is invalid.");
    }
    return Buffer.from(frame.subarray(4));
  } finally {
    frame?.fill(0);
    for (const chunk of chunks) chunk.fill(0);
  }
}

async function readExistingSecret() {
  const pipePath = process.env.REV4_RECOVERY_SECRET_PIPE;
  const secret = pipePath
    ? await readRecoverySecretFromPipe(pipePath)
    : await readHidden("Recovery secret (hidden; 20-1024 UTF-8 bytes): ");
  try {
    assertRecoverySecretLength(secret);
    return secret;
  } catch (error) {
    secret.fill(0);
    throw error;
  }
}

function ensureSnapshotIntegrity(database, expectedCounts) {
  ensureDatabaseIntegrity(database);
  ensureSingleOwnerScope(database);
  const userVersion = database.pragma("user_version", { simple: true });
  if (
    expectedCounts?.schemaVersion !== undefined &&
    userVersion !== expectedCounts.schemaVersion
  ) {
    throw new Error(
      "Restored SQLCipher schema version does not match the archive.",
    );
  }
  const counts = getRecoveryTableInventory(database);
  if (
    expectedCounts?.tableCounts &&
    JSON.stringify(counts) !== JSON.stringify(expectedCounts.tableCounts)
  ) {
    throw new Error(
      "Restored SQLCipher table counts do not match the archive.",
    );
  }
  return { userVersion, tableCounts: counts };
}

/** Apply the same deletion and expiry rules before a recovered DB is published. */
export function replayRecoveryPolicies(
  database,
  referenceNow = new Date(),
  remoteTombstones = [],
) {
  if (!Number.isFinite(referenceNow.getTime())) {
    throw new Error("Invalid recovery policy reference time.");
  }
  if (!Array.isArray(remoteTombstones)) {
    throw new Error("Recovery deletion tombstones must be an array.");
  }
  const localDatabase = { db: database };
  const memories = new PersonalMemoryRepository(localDatabase);
  const conversations = new Rev4ConversationRepository(localDatabase, memories);
  const files = new LocalFileRepository(localDatabase);

  const bindings = database
    .prepare(
      "SELECT singleton_id, owner_id FROM rev4_local_owner_binding ORDER BY singleton_id",
    )
    .all();
  if (bindings.length !== 1 || typeof bindings[0].owner_id !== "string") {
    throw new Error("Recovery requires exactly one local Owner binding.");
  }
  const ownerId = bindings[0].owner_id;
  const seenConversationIds = new Set();
  let replayedDeletionTombstones = 0;
  const allowedTombstoneKeys = new Set([
    "ownerId",
    "tombstoneId",
    "conversationId",
    "createdAt",
    "appliedAt",
  ]);
  for (const tombstone of remoteTombstones) {
    if (
      !tombstone ||
      typeof tombstone !== "object" ||
      Array.isArray(tombstone) ||
      Object.keys(tombstone).some((key) => !allowedTombstoneKeys.has(key)) ||
      Object.keys(tombstone).length !== allowedTombstoneKeys.size ||
      typeof tombstone.ownerId !== "string" ||
      tombstone.ownerId.toLowerCase() !== ownerId.toLowerCase() ||
      typeof tombstone.tombstoneId !== "string" ||
      !UUID_PATTERN.test(tombstone.tombstoneId) ||
      typeof tombstone.conversationId !== "string" ||
      !UUID_PATTERN.test(tombstone.conversationId) ||
      typeof tombstone.createdAt !== "string" ||
      !Number.isFinite(Date.parse(tombstone.createdAt)) ||
      (tombstone.appliedAt !== null &&
        (typeof tombstone.appliedAt !== "string" ||
          !Number.isFinite(Date.parse(tombstone.appliedAt)))) ||
      seenConversationIds.has(tombstone.conversationId.toLowerCase())
    ) {
      throw new Error(
        "Recovery deletion tombstone is invalid or out of scope.",
      );
    }
    seenConversationIds.add(tombstone.conversationId.toLowerCase());
  }
  const revokedDeviceSessions = database
    .prepare(
      `UPDATE rev4_device_sessions SET revoked_at = ?
       WHERE owner_id = ? AND revoked_at IS NULL`,
    )
    .run(referenceNow.toISOString(), ownerId).changes;
  const interruptedRuns = conversations.recoverInterruptedRuns();
  for (const tombstone of remoteTombstones) {
    if (conversations.hasConversation(ownerId, tombstone.conversationId)) {
      conversations.beginDeleteConversation(ownerId, tombstone.conversationId);
      conversations.purgeDeletedConversation(ownerId, tombstone.conversationId);
      replayedDeletionTombstones += 1;
    }
  }
  const deletedConversations = database
    .prepare(
      `SELECT id, owner_id FROM rev4_conversations
       WHERE deleted_at IS NOT NULL ORDER BY deleted_at, id`,
    )
    .all();
  let purgedConversations = 0;
  let purgedConversationMemories = 0;
  for (const conversation of deletedConversations) {
    purgedConversationMemories += conversations.purgeDeletedConversation(
      conversation.owner_id,
      conversation.id,
    );
    purgedConversations += 1;
  }

  const memory = memories.enforceRetentionPolicy(referenceNow);
  const runArtifacts = conversations.purgeExpiredRunArtifacts(referenceNow);
  const fileUploads = files.purgeExpiredUploads(referenceNow);
  ensureDatabaseIntegrity(database);
  ensureSingleOwnerScope(database);
  return {
    interruptedRuns,
    revokedDeviceSessions,
    remoteTombstonesChecked: remoteTombstones.length,
    replayedDeletionTombstones,
    purgedConversations,
    purgedConversationMemories,
    memory,
    runArtifacts,
    fileUploads,
  };
}

export async function preparePortableRecoverySnapshotForPublish(
  database,
  tombstoneService,
  referenceNow = new Date(),
) {
  if (
    !tombstoneService ||
    typeof tombstoneService.listConversationDeletions !== "function"
  ) {
    throw new Error("Recovery tombstone service is required before publish.");
  }
  const bindings = database
    .prepare(
      "SELECT singleton_id, owner_id FROM rev4_local_owner_binding ORDER BY singleton_id",
    )
    .all();
  if (bindings.length !== 1 || typeof bindings[0].owner_id !== "string") {
    throw new Error("Recovery requires exactly one local Owner binding.");
  }
  const ownerId = bindings[0].owner_id;
  const remoteTombstones =
    await tombstoneService.listConversationDeletions(ownerId);
  const recoveryPolicy = replayRecoveryPolicies(
    database,
    referenceNow,
    remoteTombstones,
  );
  return { ownerId, remoteTombstones, recoveryPolicy };
}

async function createRecoveryBackup(destinationPath) {
  const destination = verifyIndependentRecoveryTarget(destinationPath);
  const sourcePath = assertLocalDPath(
    fs.realpathSync(configuredDatabasePath()),
    "Source database",
  );
  const dbKeyHex = resolveLocalDatabaseKeyHex(sourcePath, ROOT, process.env);
  if (!dbKeyHex) throw new Error("Refusing a plaintext source database.");
  const tempRoot = path.join(ROOT, ".cache", "recovery-staging");
  fs.mkdirSync(tempRoot, { recursive: true });
  const realTempRoot = assertLocalDPath(
    fs.realpathSync(tempRoot),
    "Recovery staging directory",
  );
  const stageDirectory = fs.mkdtempSync(
    path.join(realTempRoot, "portable-backup-"),
  );
  const snapshotPath = path.join(stageDirectory, "snapshot.sqlcipher");
  let secret;
  let sourceDatabase;
  let snapshotDatabase;
  try {
    secret = await readNewSecret();
    sourceDatabase = openLocalSqliteDatabase(sourcePath, ROOT, process.env);
    ensureDatabaseIntegrity(sourceDatabase);
    ensureSingleOwnerScope(sourceDatabase);
    const sourceVersion = sourceDatabase.pragma("user_version", {
      simple: true,
    });
    const sourceCounts = getRecoveryTableInventory(sourceDatabase);
    sourceDatabase.prepare("VACUUM INTO ?").run(snapshotPath);
    sourceDatabase.close();
    sourceDatabase = undefined;

    snapshotDatabase = openLocalSqliteDatabase(
      snapshotPath,
      ROOT,
      process.env,
      {
        readonly: true,
      },
    );
    const snapshotInventory = ensureSnapshotIntegrity(snapshotDatabase, {
      schemaVersion: sourceVersion,
      tableCounts: sourceCounts,
    });
    snapshotDatabase.close();
    snapshotDatabase = undefined;

    const result = await createPortableRecoveryArchive({
      snapshotPath,
      databaseKeyHex: dbKeyHex,
      schemaVersion: snapshotInventory.userVersion,
      tableCounts: snapshotInventory.tableCounts,
      passphrase: secret,
      archivePath: destination.destination,
    });
    process.stdout.write(
      `${JSON.stringify({
        operation: "portable-recovery-backup",
        provider: destination.provider,
        encrypted: true,
        dataAndDatabaseKeyIncluded: true,
        currentUserDpapiDependency: false,
        destination: destination.destination,
        ...result,
      })}\n`,
    );
  } finally {
    secret?.fill(0);
    if (snapshotDatabase?.open) snapshotDatabase.close();
    if (sourceDatabase?.open) sourceDatabase.close();
    fs.rmSync(stageDirectory, { recursive: true, force: true });
  }
}

function requireRestoreTarget(rawDatabasePath, rawKeyPath) {
  const databasePath = assertLocalDPath(
    requireAbsolute(rawDatabasePath, "Restore database destination"),
    "Restore database destination",
  );
  const keyPath = assertLocalDPath(
    requireAbsolute(rawKeyPath, "Restore key destination"),
    "Restore key destination",
  );
  for (const candidate of [
    databasePath,
    `${databasePath}-wal`,
    `${databasePath}-shm`,
    keyPath,
  ]) {
    if (pathEntryExists(candidate)) {
      throw new Error(
        "Restore refuses to overwrite an existing database, sidecar, or key file.",
      );
    }
  }
  const databaseParent = assertLocalDPath(
    fs.realpathSync(path.dirname(databasePath)),
    "Resolved restore database destination",
  );
  const keyParent = assertLocalDPath(
    fs.realpathSync(path.dirname(keyPath)),
    "Resolved restore key destination",
  );
  return {
    databasePath: path.join(databaseParent, path.basename(databasePath)),
    keyPath: path.join(keyParent, path.basename(keyPath)),
  };
}

export function protectRecoveryStagingDirectory(directoryPath) {
  const directory = assertLocalDPath(
    fs.realpathSync(directoryPath),
    "Recovery staging directory",
  );
  if (
    process.platform !== "win32" ||
    fs.lstatSync(directoryPath).isSymbolicLink()
  ) {
    throw new Error(
      "Recovery staging requires a regular Windows D: directory.",
    );
  }
  const encoded = Buffer.from(directory, "utf8").toString("base64");
  const result = runPowerShellJson(String.raw`
$ErrorActionPreference = 'Stop'
$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$current = [Security.Principal.WindowsIdentity]::GetCurrent().User
$allowed = @($current, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))
$security = [Security.AccessControl.DirectorySecurity]::new()
$security.SetAccessRuleProtection($true, $false)
foreach ($sid in $allowed) {
  $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit', [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
  $security.AddAccessRule($rule)
}
[IO.Directory]::SetAccessControl($target, $security)
$actual = [IO.Directory]::GetAccessControl($target)
$rules = @($actual.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
$wanted = @($allowed | ForEach-Object { $_.Value } | Sort-Object)
$seen = @($rules | ForEach-Object { $_.IdentityReference.Value } | Sort-Object)
if (-not $actual.AreAccessRulesProtected -or $rules.Count -ne 3 -or ($wanted -join ',') -ne ($seen -join ',')) { throw 'Recovery staging ACL verification failed.' }
foreach ($rule in $rules) {
  if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or $rule.IsInherited -or $rule.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl) { throw 'Recovery staging ACL rights verification failed.' }
}
[pscustomobject]@{ protected=$true; allowedPrincipalCount=3 } | ConvertTo-Json -Compress
`);
  if (result.protected !== true || result.allowedPrincipalCount !== 3) {
    throw new Error("Recovery staging ACL verification failed.");
  }
  return result;
}

function fsyncFile(filePath) {
  const handle = fs.openSync(filePath, "r+");
  try {
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
}

function fileIdentity(filePath) {
  const entry = fs.lstatSync(filePath, { bigint: true });
  if (!entry.isFile() || entry.isSymbolicLink()) {
    throw new Error("Recovery publication artifact is not a regular file.");
  }
  return { device: String(entry.dev), inode: String(entry.ino) };
}

async function publicationArtifact(stagedPath, targetPath) {
  fsyncFile(stagedPath);
  const digest = await safeHashFile(stagedPath);
  return { stagedPath, targetPath, ...digest, ...fileIdentity(stagedPath) };
}

function writePublicationJournal(journalPath, journal, exclusive = false) {
  // An interrupted rewrite is invalid and therefore fails closed during reconciliation.
  const handle = fs.openSync(journalPath, exclusive ? "wx" : "r+");
  try {
    const bytes = Buffer.from(JSON.stringify(journal), "utf8");
    fs.writeSync(handle, bytes, 0, bytes.length, 0);
    fs.ftruncateSync(handle, bytes.length);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
}

async function recordedArtifactMatches(filePath, artifact) {
  if (!pathEntryExists(filePath)) return false;
  const identity = fileIdentity(filePath);
  if (
    identity.device !== artifact.device ||
    identity.inode !== artifact.inode
  ) {
    throw new Error("Recovery journal cannot remove an unrecorded artifact.");
  }
  const digest = await safeHashFile(filePath);
  if (digest.bytes !== artifact.bytes || digest.sha256 !== artifact.sha256) {
    throw new Error(
      "Recovery journal artifact changed; manual inspection is required.",
    );
  }
  return true;
}

/** Reconcile only ciphertext artifacts whose identities and hashes were recorded before publish. */
export async function reconcileInterruptedRecoveryPublication({
  databasePath,
  keyPath,
  env = process.env,
}) {
  const unresolvedDatabase = assertLocalDPath(
    requireAbsolute(databasePath, "Restore database destination"),
    "Restore database destination",
  );
  const unresolvedKey = assertLocalDPath(
    requireAbsolute(keyPath, "Restore key destination"),
    "Restore key destination",
  );
  const database = path.join(
    assertLocalDPath(
      fs.realpathSync(path.dirname(unresolvedDatabase)),
      "Resolved restore database destination",
    ),
    path.basename(unresolvedDatabase),
  );
  const key = path.join(
    assertLocalDPath(
      fs.realpathSync(path.dirname(unresolvedKey)),
      "Resolved restore key destination",
    ),
    path.basename(unresolvedKey),
  );
  const journalPath = `${database}.recovery-publish.json`;
  if (!pathEntryExists(journalPath))
    return { found: false, rolledBack: false, committed: false };
  const entry = fs.lstatSync(journalPath);
  if (!entry.isFile() || entry.isSymbolicLink() || entry.size > 16 * 1024) {
    throw new Error("Recovery publication journal is invalid.");
  }
  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  } catch {
    throw new Error("Recovery publication journal is invalid.");
  }
  const allowedTargets = [database, key, getRev4GrantKeyStorePath(ROOT, env)];
  const stagingRoot = fs.realpathSync(
    path.join(ROOT, ".cache", "recovery-staging"),
  );
  if (
    journal?.version !== 1 ||
    !["publishing", "committed"].includes(journal.state) ||
    typeof journal.stageDirectory !== "string" ||
    path.dirname(journal.stageDirectory) !== stagingRoot ||
    !path.basename(journal.stageDirectory).startsWith("portable-restore-") ||
    typeof journal.stageDevice !== "string" ||
    typeof journal.stageInode !== "string" ||
    !Array.isArray(journal.artifacts) ||
    journal.artifacts.length < 2 ||
    journal.artifacts.length > 3 ||
    journal.artifacts.some(
      (artifact, index) =>
        artifact.targetPath !== allowedTargets[index] ||
        typeof artifact.stagedPath !== "string" ||
        path.dirname(artifact.stagedPath) !==
          path.dirname(artifact.targetPath) ||
        !artifact.stagedPath.startsWith(`${artifact.targetPath}.`) ||
        !artifact.stagedPath.endsWith(".partial") ||
        !Number.isSafeInteger(artifact.bytes) ||
        artifact.bytes <= 0 ||
        !SNAPSHOT_DIGEST.test(artifact.sha256) ||
        typeof artifact.device !== "string" ||
        typeof artifact.inode !== "string",
    )
  ) {
    throw new Error("Recovery publication journal is out of scope.");
  }
  if (pathEntryExists(journal.stageDirectory)) {
    const stageEntry = fs.lstatSync(journal.stageDirectory, { bigint: true });
    if (
      !stageEntry.isDirectory() ||
      stageEntry.isSymbolicLink() ||
      String(stageEntry.dev) !== journal.stageDevice ||
      String(stageEntry.ino) !== journal.stageInode ||
      fs.realpathSync(journal.stageDirectory) !== journal.stageDirectory
    ) {
      throw new Error(
        "Recovery journal staging directory changed; manual inspection is required.",
      );
    }
  }
  // Validate every file before deleting any file. A conflict keeps the journal intact.
  const matched = [];
  for (const artifact of journal.artifacts) {
    const staged = await recordedArtifactMatches(artifact.stagedPath, artifact);
    const published = await recordedArtifactMatches(
      artifact.targetPath,
      artifact,
    );
    if (journal.state === "committed" && !published) {
      throw new Error("Committed recovery publication is missing an artifact.");
    }
    matched.push({ artifact, staged, published });
  }
  for (const { artifact, staged, published } of matched.reverse()) {
    if (journal.state !== "committed" && published)
      fs.unlinkSync(artifact.targetPath);
    if (staged) fs.unlinkSync(artifact.stagedPath);
  }
  if (pathEntryExists(journal.stageDirectory))
    fs.rmSync(journal.stageDirectory, { recursive: true });
  fs.unlinkSync(journalPath);
  return {
    found: true,
    rolledBack: journal.state !== "committed",
    committed: journal.state === "committed",
  };
}

/** Full restore path; injectable service/checkpoints are used only by controlled fixtures. */
export async function restorePortableRecoveryArchive({
  archivePath,
  databasePath: rawDatabasePath,
  keyPath: rawKeyPath,
  passphrase,
  env = process.env,
  tombstoneService = new Rev4RecoveryTombstonesService(
    createRecoveryTombstoneRpcClient(),
  ),
  referenceNow = new Date(),
  onCheckpoint = () => {},
}) {
  const reconciled = await reconcileInterruptedRecoveryPublication({
    databasePath: rawDatabasePath,
    keyPath: rawKeyPath,
    env,
  });
  if (reconciled.committed) {
    throw new Error(
      "A prior recovery publication was committed; verify the existing outputs before proceeding.",
    );
  }
  const target = requireRestoreTarget(rawDatabasePath, rawKeyPath);
  const archive = fs.realpathSync(
    requireAbsolute(archivePath, "Recovery archive"),
  );
  const tempRoot = path.join(ROOT, ".cache", "recovery-staging");
  fs.mkdirSync(tempRoot, { recursive: true });
  const realTempRoot = assertLocalDPath(
    fs.realpathSync(tempRoot),
    "Recovery staging directory",
  );
  const stageDirectory = fs.mkdtempSync(
    path.join(realTempRoot, "portable-restore-"),
  );
  const snapshotPath = path.join(stageDirectory, "restored.sqlcipher");
  const restorePartialPath = `${target.databasePath}.${crypto.randomUUID()}.partial`;
  const keyPartialPath = `${target.keyPath}.${crypto.randomUUID()}.partial`;
  const stageKeyPath = path.join(
    stageDirectory,
    "recovered-current-user.key.dpapi",
  );
  let secret;
  let snapshotDatabase;
  let remoteTombstones = [];
  const grantKeyPath = getRev4GrantKeyStorePath(ROOT, env);
  const grantPartialPath = `${grantKeyPath}.${crypto.randomUUID()}.partial`;
  const journalPath = `${target.databasePath}.recovery-publish.json`;
  let journal;
  let grantKeyStore;
  try {
    protectRecoveryStagingDirectory(stageDirectory);
    await onCheckpoint("staging-protected", { stageDirectory, target });
    secret = readPassphraseBytes(passphrase);
    const opened = await openPortableRecoveryArchive({
      archivePath: archive,
      snapshotPath,
      passphrase: secret,
    });
    let recoveredKeyHex = opened.databaseKey.toString("hex");
    let protectedKey = "";
    try {
      protectedKey = protectLocalDatabaseKeyHex(recoveredKeyHex, ROOT);
    } finally {
      recoveredKeyHex = "";
      opened.databaseKey.fill(0);
      opened.databaseKey = undefined;
    }
    const stageKeyContent = Buffer.from(protectedKey, "utf8");
    protectedKey = "";
    try {
      fs.writeFileSync(stageKeyPath, stageKeyContent, { flag: "wx" });
    } finally {
      stageKeyContent.fill(0);
    }
    const restoreEnv = {
      ...env,
      NODE_ENV: "recovery",
      LOCAL_DB_KEY_PATH: stageKeyPath,
    };
    delete restoreEnv.LOCAL_DB_KEY_HEX;
    snapshotDatabase = openLocalSqliteDatabase(snapshotPath, ROOT, restoreEnv);
    ensureSnapshotIntegrity(snapshotDatabase, opened.manifest);
    const preparedRecovery = await preparePortableRecoverySnapshotForPublish(
      snapshotDatabase,
      tombstoneService,
      referenceNow,
    );
    remoteTombstones = preparedRecovery.remoteTombstones;
    const recoveryPolicy = preparedRecovery.recoveryPolicy;
    const inventory = ensureSnapshotIntegrity(snapshotDatabase);
    const ownerScope = ensureSingleOwnerScope(snapshotDatabase);
    const activeSessionCount = snapshotDatabase
      .prepare(
        "SELECT COUNT(*) AS count FROM rev4_device_sessions WHERE revoked_at IS NULL",
      )
      .get().count;
    if (activeSessionCount !== 0) {
      throw new Error(
        "Recovery refuses to publish a database with active prior-profile sessions.",
      );
    }
    const tableCountDeltas = [
      ...new Set([
        ...Object.keys(opened.manifest.tableCounts),
        ...Object.keys(inventory.tableCounts),
      ]),
    ]
      .sort()
      .filter(
        (table) =>
          (opened.manifest.tableCounts[table] ?? 0) !==
          (inventory.tableCounts[table] ?? 0),
      )
      .map((table) => ({
        table,
        archived: opened.manifest.tableCounts[table] ?? 0,
        restored: inventory.tableCounts[table] ?? 0,
        delta:
          (inventory.tableCounts[table] ?? 0) -
          (opened.manifest.tableCounts[table] ?? 0),
      }));
    snapshotDatabase.close();
    snapshotDatabase = undefined;

    fs.copyFileSync(
      snapshotPath,
      restorePartialPath,
      fs.constants.COPYFILE_EXCL,
    );
    const verifyEnv = { ...restoreEnv, LOCAL_DB_PATH: restorePartialPath };
    const publishedCheck = openLocalSqliteDatabase(
      restorePartialPath,
      ROOT,
      verifyEnv,
    );
    try {
      ensureSnapshotIntegrity(publishedCheck, inventory);
    } finally {
      publishedCheck.close();
    }
    fs.copyFileSync(stageKeyPath, keyPartialPath, fs.constants.COPYFILE_EXCL);
    const artifacts = [
      await publicationArtifact(restorePartialPath, target.databasePath),
      await publicationArtifact(keyPartialPath, target.keyPath),
    ];
    await onCheckpoint("before-grant-key-store", { stageDirectory, target });
    if (pathEntryExists(grantKeyPath)) {
      if (
        !fs.lstatSync(grantKeyPath).isFile() ||
        fs.lstatSync(grantKeyPath).isSymbolicLink()
      ) {
        throw new Error(
          "Existing System grant key store is not a regular file.",
        );
      }
      readProtectedRev4GrantKeyring(ROOT, env);
      grantKeyStore = {
        created: false,
        previousProfileGrantsInvalidated: false,
      };
    } else {
      fs.mkdirSync(path.dirname(grantKeyPath), { recursive: true });
      const envelope = protectRev4GrantKeyringEnvelope(
        createInitialRev4GrantKeyring(referenceNow),
        ROOT,
      );
      fs.writeFileSync(grantPartialPath, envelope, { flag: "wx", mode: 0o600 });
      artifacts.push(await publicationArtifact(grantPartialPath, grantKeyPath));
      grantKeyStore = { created: true, previousProfileGrantsInvalidated: true };
    }
    const stageEntry = fs.lstatSync(stageDirectory, { bigint: true });
    journal = {
      version: 1,
      state: "publishing",
      artifacts,
      stageDirectory,
      stageDevice: String(stageEntry.dev),
      stageInode: String(stageEntry.ino),
    };
    writePublicationJournal(journalPath, journal, true);
    for (let index = 0; index < artifacts.length; index++) {
      // Re-resolve both parents and sidecars immediately before exclusive linking.
      if (index === 0)
        requireRestoreTarget(target.databasePath, target.keyPath);
      const artifact = artifacts[index];
      if (
        fs.realpathSync(path.dirname(artifact.targetPath)) !==
          path.dirname(artifact.targetPath) ||
        pathEntryExists(artifact.targetPath) ||
        pathEntryExists(`${target.databasePath}-wal`) ||
        pathEntryExists(`${target.databasePath}-shm`)
      ) {
        throw new Error(
          "Recovery publication destination changed or already exists.",
        );
      }
      fs.linkSync(artifact.stagedPath, artifact.targetPath);
      await onCheckpoint(
        `published-${index === 0 ? "database" : index === 1 ? "key" : "grant-key-store"}`,
        { stageDirectory, target, journalPath },
      );
    }
    journal.state = "committed";
    writePublicationJournal(journalPath, journal);
    await onCheckpoint("local-committed", {
      stageDirectory,
      target,
      journalPath,
    });
    let tombstoneMarkersUpdated = 0;
    for (let offset = 0; offset < remoteTombstones.length; offset += 500) {
      const page = remoteTombstones.slice(offset, offset + 500);
      try {
        await tombstoneService.markConversationDeletionsApplied(
          page[0].ownerId,
          page.map((tombstone) => tombstone.conversationId),
        );
        tombstoneMarkersUpdated += page.length;
      } catch {
        // The restored DB already includes every tombstone; a retained marker is safe.
        break;
      }
    }
    const result = {
      operation: "portable-recovery-restore",
      encrypted: true,
      databasePath: target.databasePath,
      dpapiKeyPath: target.keyPath,
      restoredCurrentUserDpapiKey: true,
      currentUserGrantKeyStoreCreated: grantKeyStore.created,
      previousProfileGrantsInvalidated:
        grantKeyStore.previousProfileGrantsInvalidated,
      tombstonesFetched: remoteTombstones.length,
      tombstoneMarkersUpdated,
      schemaVersion: inventory.userVersion,
      tableCounts: inventory.tableCounts,
      archivedTableCounts: opened.manifest.tableCounts,
      recoveryPolicy,
      archiveSha256: opened.archiveSha256,
      snapshotSha256: opened.manifest.snapshotSha256,
      integrity: "ok",
      foreignKeyViolations: 0,
      ownerBindingCount: ownerScope.ownerBindingCount,
      ownerScopedTableCount: ownerScope.ownerTableCount,
      activeSessionCount,
      rePairRequired: true,
      tableCountDeltas,
      recoveryStagingAclRestricted: true,
      exclusivePublication: true,
      interruptedPublicationRolledBack: reconciled.rolledBack,
    };
    await reconcileInterruptedRecoveryPublication({
      databasePath: target.databasePath,
      keyPath: target.keyPath,
      env,
    });
    return result;
  } catch (error) {
    if (journal && pathEntryExists(journalPath)) {
      await reconcileInterruptedRecoveryPublication({
        databasePath: target.databasePath,
        keyPath: target.keyPath,
        env,
      });
    }
    throw error;
  } finally {
    secret?.fill(0);
    if (snapshotDatabase?.open) snapshotDatabase.close();
    for (const partial of [
      restorePartialPath,
      keyPartialPath,
      grantPartialPath,
    ]) {
      // Keep journal-owned files if rollback could not validate them.
      if (!pathEntryExists(journalPath) && fs.existsSync(partial))
        fs.unlinkSync(partial);
    }
    fs.rmSync(stageDirectory, { recursive: true, force: true });
  }
}

async function restoreRecoveryBackup(archivePath, databasePath, keyPath) {
  const secret = await readExistingSecret();
  try {
    const result = await restorePortableRecoveryArchive({
      archivePath,
      databasePath,
      keyPath,
      passphrase: secret,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    secret.fill(0);
  }
}

async function main() {
  const [operation, ...args] = process.argv.slice(2);
  if (operation === "backup" && args.length === 1) {
    await createRecoveryBackup(args[0]);
    return;
  }
  if (operation === "restore" && args.length === 3) {
    await restoreRecoveryBackup(args[0], args[1], args[2]);
    return;
  }
  process.stderr.write(
    [
      "Usage:",
      "  npm run local:db:portable-recovery -- backup <H:\\My Drive\\...\\new-archive.gfrec>",
      "  npm run local:db:portable-recovery -- restore <archive.gfrec> <new-D:-database.db> <new-D:-key.dpapi>",
      "Recovery secret is typed only into a hidden prompt or delivered over a one-use ACL-protected local pipe for cross-profile restore; it is never accepted as an argument or environment value.",
    ].join("\n") + "\n",
  );
  process.exitCode = 2;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
