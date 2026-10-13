#!/usr/bin/env node
/** Import an Owner-filtered Supabase Management API snapshot into a new SQLCipher staging DB. */

import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const expectedProjectRef = "urkhlsfhbxuwsdtshpfb";
const tables = ["profiles", "tasks", "events", "notes"];
const fields = {
  profiles: [
    "id",
    "display_name",
    "avatar_url",
    "timezone",
    "locale",
    "created_at",
    "updated_at",
  ],
  tasks: [
    "id",
    "user_id",
    "title",
    "description",
    "status",
    "priority",
    "due_date",
    "due_at",
    "completed_at",
    "version",
    "created_at",
    "updated_at",
    "idempotency_key",
    "idempotency_hash",
  ],
  events: [
    "id",
    "user_id",
    "title",
    "description",
    "start_at",
    "end_at",
    "location",
    "version",
    "created_at",
    "updated_at",
  ],
  notes: [
    "id",
    "user_id",
    "title",
    "content",
    "version",
    "created_at",
    "updated_at",
  ],
};
const importTempRoot = path.join(projectRoot, ".cache", "r2-import-tmp");
const targetRoot = path.join(projectRoot, ".local-data", "r2-imports");

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (
      !["--target-db", "--key-file"].includes(flag) ||
      !value ||
      values.has(flag)
    ) {
      throw new Error(
        "usage: node import-r2-owner-sqlcipher.mjs --target-db <new-D-path> --key-file <DPAPI-key-D-path>",
      );
    }
    values.set(flag, value);
  }
  for (const flag of ["--target-db", "--key-file"]) {
    if (!values.has(flag))
      throw new Error("R2 Owner import arguments are incomplete.");
  }
  if (process.platform !== "win32") {
    throw new Error("R2 Owner import requires Windows DPAPI and SQLCipher.");
  }
  return {
    targetDatabase: resolveDPath(values.get("--target-db"), "target database"),
    keyFile: resolveDPath(values.get("--key-file"), "DPAPI key file"),
  };
}

function resolveDPath(value, label) {
  if (!path.isAbsolute(value)) throw new Error(`${label} must be absolute.`);
  const resolved = path.resolve(value);
  if (!/^D:\\/iu.test(resolved)) throw new Error(`${label} must remain on D:.`);
  return resolved;
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function assertNoReparsePoints(inputPath) {
  let current = path.resolve(inputPath);
  const driveRoot = path.parse(current).root;
  while (current.toLowerCase() !== driveRoot.toLowerCase()) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error("R2 paths may not traverse a symbolic link or junction.");
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function runAcl(mode, targetPath) {
  const script = path.join(projectRoot, "scripts", "r2-private-acl.ps1");
  const result = spawnSync(
    "pwsh.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      script,
      "-Mode",
      mode,
      "-Path",
      targetPath,
    ],
    { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 },
  );
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.stdout || "")
      .trim()
      .split(/\r?\n/u)[0];
    throw new Error(
      `Could not ${mode} the R2 Owner staging path ${targetPath}; ${detail || "verify its Windows ACL."}`,
    );
  }
}

async function readStdin(maxBytes = 64 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error(
        "The Owner-scoped snapshot exceeds the 64 MiB staging limit.",
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString("utf8");
}

async function validateSnapshot(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("The Owner-scoped Supabase result is invalid.");
  }
  if (input.owner_user_matches !== 1) {
    throw new Error(
      "The Owner email did not match exactly one Supabase Auth user.",
    );
  }
  if (
    !input.rows ||
    typeof input.rows !== "object" ||
    Array.isArray(input.rows)
  ) {
    throw new Error("The Owner-scoped business rows are missing.");
  }
  if (
    !input.counts ||
    typeof input.counts !== "object" ||
    Array.isArray(input.counts)
  ) {
    throw new Error("The Owner-scoped count summary is missing.");
  }
  const source = {};
  const counts = {};
  for (const table of tables) {
    const rows = input.rows[table];
    const count = input.counts[table];
    if (
      !Array.isArray(rows) ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count !== rows.length ||
      rows.length > 100_000
    ) {
      throw new Error(
        `The Owner-scoped ${table} rows do not match their count.`,
      );
    }
    counts[table] = count;
    source[table] = rows;
  }
  if (counts.profiles !== 1) {
    throw new Error(
      "The Owner-scoped snapshot must contain exactly one profile.",
    );
  }

  const { validateR2BusinessRow } =
    await import("../apps/api/dist/local-data/r2-business-import.js");
  const normalized = {};
  let ownerId;
  for (const table of tables) {
    normalized[table] = source[table].map((inputRow) => {
      const row = validateR2BusinessRow(table, inputRow);
      if (table === "profiles") ownerId = row.id;
      else if (row.user_id !== ownerId) {
        throw new Error(
          `The Owner-scoped ${table} row references another profile.`,
        );
      }
      return row;
    });
  }
  return { counts, rows: normalized };
}

function encodeCopyValue(value) {
  if (value === null) return "\\N";
  if (typeof value === "boolean" || typeof value === "object") {
    throw new Error(
      "The Owner-scoped snapshot contains an unsupported field value.",
    );
  }
  const text = String(value);
  if (text.includes("\u0000")) {
    throw new Error(
      "The Owner-scoped snapshot contains an invalid text value.",
    );
  }
  return text
    .replaceAll("\\", "\\\\")
    .replaceAll("\b", "\\b")
    .replaceAll("\f", "\\f")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replaceAll("\v", "\\v");
}

function buildCopySql(snapshot) {
  const sections = ["SET client_encoding = 'UTF8';"];
  for (const table of tables) {
    const columns = fields[table];
    sections.push(
      [
        `COPY public.${table} (${columns.join(", ")}) FROM stdin;`,
        ...snapshot.rows[table].map((row) =>
          columns.map((column) => encodeCopyValue(row[column])).join("\t"),
        ),
        "\\.",
      ].join("\n"),
    );
  }
  return `${sections.join("\n")}\n`;
}

function removeOwnedTemp(directory) {
  if (!directory || !fs.existsSync(directory)) return true;
  const root = `${path.resolve(importTempRoot).replace(/[\\/]+$/u, "")}${path.sep}`;
  const resolved = path.resolve(directory);
  if (
    !resolved.toLowerCase().startsWith(root.toLowerCase()) ||
    fs.lstatSync(resolved).isSymbolicLink()
  ) {
    return false;
  }
  fs.rmSync(resolved, { recursive: true, force: true });
  return !fs.existsSync(resolved);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!isInside(targetRoot, options.targetDatabase)) {
    throw new Error(
      "The Owner snapshot target must be a new file under D: R2 imports.",
    );
  }
  if (
    path.resolve(options.targetDatabase).toLowerCase() ===
    path
      .resolve(path.join(projectRoot, ".local-data", "local_secretary.db"))
      .toLowerCase()
  ) {
    throw new Error(
      "The canonical database is not an allowed R2 staging target.",
    );
  }
  assertNoReparsePoints(options.targetDatabase);
  assertNoReparsePoints(options.keyFile);
  const keyStat = fs.lstatSync(options.keyFile);
  if (!keyStat.isFile() || keyStat.isSymbolicLink()) {
    throw new Error("The DPAPI database key path is not a regular file.");
  }
  fs.mkdirSync(path.dirname(options.targetDatabase), { recursive: true });
  for (const candidate of [
    options.targetDatabase,
    `${options.targetDatabase}-wal`,
    `${options.targetDatabase}-shm`,
  ]) {
    if (fs.existsSync(candidate)) {
      throw new Error(
        "The new Owner SQLCipher target and its sidecars must not exist.",
      );
    }
  }

  const snapshot = await validateSnapshot(JSON.parse(await readStdin()));
  const copySql = buildCopySql(snapshot);
  if (Buffer.byteLength(copySql, "utf8") > 64 * 1024 * 1024) {
    throw new Error("The Owner-scoped COPY representation exceeds 64 MiB.");
  }

  let stagingParent;
  let localDatabase;
  let targetCreated = false;
  let succeeded = false;
  let result;
  let cleanupError;
  const envNames = [
    "LOCAL_DB_KEY_HEX",
    "LOCAL_DB_KEY_PATH",
    "LOCAL_DB_ENCRYPTION_REQUIRED",
    "NODE_ENV",
  ];
  const previousEnvironment = new Map(
    envNames.map((name) => [name, process.env[name]]),
  );
  try {
    fs.mkdirSync(importTempRoot, { recursive: true });
    assertNoReparsePoints(importTempRoot);
    stagingParent = path.join(
      importTempRoot,
      `${process.pid}-${crypto.randomUUID()}`,
    );
    fs.mkdirSync(stagingParent);
    runAcl("protect-directory", stagingParent);
    const stagingDirectory = path.join(stagingParent, "staged-business-data");

    const { stageR2BusinessCopySql, importR2BusinessSnapshot } =
      await import("../apps/api/dist/local-data/r2-business-import.js");
    const staged = await stageR2BusinessCopySql(
      Readable.from([copySql]),
      stagingDirectory,
      expectedProjectRef,
    );
    runAcl("verify-directory", stagingParent);
    runAcl("verify-directory", stagingDirectory);
    for (const table of tables) {
      if (staged.tables[table].count !== snapshot.counts[table]) {
        throw new Error(
          `The staged ${table} count differs from the source snapshot.`,
        );
      }
      runAcl(
        "verify-file",
        path.join(stagingDirectory, staged.tables[table].file),
      );
    }
    runAcl("verify-file", path.join(stagingDirectory, "manifest.json"));

    process.env.LOCAL_DB_KEY_PATH = options.keyFile;
    process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
    process.env.NODE_ENV = "production";
    delete process.env.LOCAL_DB_KEY_HEX;
    const { LocalDatabase } =
      await import("../apps/api/dist/local-data/database.js");
    localDatabase = new LocalDatabase(options.targetDatabase);
    targetCreated = true;
    const cipher = String(
      localDatabase.db.pragma("cipher", { simple: true }) || "",
    ).toLowerCase();
    if (cipher !== "sqlcipher") {
      throw new Error("The Owner staging target is not using SQLCipher.");
    }
    const imported = await importR2BusinessSnapshot(
      localDatabase.db,
      stagingDirectory,
      expectedProjectRef,
      snapshot.counts,
      true,
    );
    if (
      Number(
        localDatabase.db.prepare("SELECT COUNT(*) AS count FROM profiles").get()
          .count,
      ) !== 1
    ) {
      throw new Error(
        "The Owner SQLCipher staging database does not contain one profile.",
      );
    }
    const integrity = localDatabase.db.pragma("integrity_check", {
      simple: true,
    });
    if (integrity !== "ok") {
      throw new Error(
        "The Owner SQLCipher staging database failed integrity_check.",
      );
    }
    const foreignKeyErrors = localDatabase.db.pragma("foreign_key_check");
    if (foreignKeyErrors.length !== 0) {
      throw new Error(
        "The Owner SQLCipher staging database failed foreign_key_check.",
      );
    }
    result = {
      status: "owner-scoped-managed-query-import-complete-review-required",
      project_ref: imported.project_ref,
      owner_scope:
        "one internally matched Auth user; all imported rows map to its single profile",
      counts: imported.counts,
      hashes: imported.hashes,
      schema_version: Number(
        localDatabase.db.pragma("user_version", { simple: true }),
      ),
      cipher,
      integrity_check: integrity,
      foreign_key_errors: foreignKeyErrors.length,
      database_path: options.targetDatabase,
      database_bytes: fs.statSync(options.targetDatabase).size,
      staged_plaintext_removed: false,
      hosted_data_changed: false,
    };
    succeeded = true;
  } finally {
    if (localDatabase?.db.open) localDatabase.db.close();
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (!removeOwnedTemp(stagingParent)) {
      cleanupError = new Error(
        "Owner staging plaintext cleanup could not be verified.",
      );
    }
    if (!succeeded && targetCreated) {
      for (const candidate of [
        options.targetDatabase,
        `${options.targetDatabase}-wal`,
        `${options.targetDatabase}-shm`,
      ]) {
        if (fs.existsSync(candidate)) fs.rmSync(candidate, { force: true });
      }
    }
  }
  if (cleanupError) throw cleanupError;
  if (result) {
    result.staged_plaintext_removed = true;
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }
}

main().catch((error) => {
  process.stderr.write(
    `Owner-scoped R2 staging import failed: ${error.message}\n`,
  );
  process.exitCode = 1;
});
