#!/usr/bin/env node
/** Import one verified encrypted Supabase business snapshot to a new SQLCipher DB. */

import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hasVerifiedR2ExportProvenance } from "./r2-export-provenance.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const expectedProjectRef = "urkhlsfhbxuwsdtshpfb";
const tables = ["profiles", "tasks", "events", "notes"];
const targetRoot = path.join(projectRoot, ".local-data", "r2-imports");
const exportTempRoot = path.join(projectRoot, ".cache", "r2-export-tmp");
const importTempRoot = path.join(projectRoot, ".cache", "r2-import-tmp");
let aclPowerShell;

function usage() {
  return [
    "Usage:",
    "  node scripts/import-r2-business-data.mjs --encrypted-dump <D-path> --target-db <new-D-path> --key-file <DPAPI-key-D-path>",
    "",
    "The encrypted dump must have its export manifest and SHA-256 sidecar beside it.",
    `The source project is fixed to ${expectedProjectRef}; the target must be a new file under ${targetRoot}.`,
  ].join("\n");
}

function parseArgs(argv) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
    return { help: true };
  }
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (
      !["--encrypted-dump", "--target-db", "--key-file"].includes(flag) ||
      !value ||
      values.has(flag)
    ) {
      throw new Error(usage());
    }
    values.set(flag, value);
  }
  for (const flag of ["--encrypted-dump", "--target-db", "--key-file"]) {
    if (!values.has(flag)) throw new Error(usage());
  }
  if (process.platform !== "win32") {
    throw new Error("R2 business import requires Windows DPAPI and SQLCipher.");
  }

  const encryptedDump = resolveDPath(
    values.get("--encrypted-dump"),
    "encrypted dump",
  );
  const targetDatabase = resolveDPath(
    values.get("--target-db"),
    "target database",
  );
  const keyFile = resolveDPath(values.get("--key-file"), "DPAPI key file");
  if (!isInside(targetRoot, targetDatabase)) {
    throw new Error(
      "The new target database must be under the approved D: R2 import directory.",
    );
  }
  if (
    path.resolve(targetDatabase).toLowerCase() ===
    path
      .resolve(path.join(projectRoot, ".local-data", "local_secretary.db"))
      .toLowerCase()
  ) {
    throw new Error(
      "The legacy local database is not an allowed R2 import target.",
    );
  }
  return { encryptedDump, targetDatabase, keyFile };
}

function resolveDPath(value, name) {
  if (!path.isAbsolute(value))
    throw new Error(`${name} must be an absolute D: path.`);
  const resolved = path.resolve(value);
  if (!/^D:\\/iu.test(resolved)) throw new Error(`${name} must remain on D:.`);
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

function requireRegularFile(filePath, label) {
  assertNoReparsePoints(filePath);
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`${label} must be a regular file.`);
  }
  return stat;
}

function resolveAclPowerShell() {
  const configured = process.env.LOCAL_R2_ACL_POWERSHELL?.trim();
  if (configured) return configured;

  const candidates =
    process.platform === "win32"
      ? ["pwsh.exe", "powershell.exe"]
      : ["pwsh", "powershell"];
  const probeArgs = [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "Get-Command Get-Acl -ErrorAction Stop | Out-Null",
  ];
  for (const executable of candidates) {
    const probe = spawnSync(executable, probeArgs, {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024,
    });
    if (!probe.error && probe.status === 0) return executable;
  }
  throw new Error(
    "No PowerShell executable with Get-Acl support is available; set LOCAL_R2_ACL_POWERSHELL to a working PowerShell path.",
  );
}

function runAcl(mode, targetPath) {
  const script = path.join(projectRoot, "scripts", "r2-private-acl.ps1");
  const result = spawnSync(
    (aclPowerShell ??= resolveAclPowerShell()),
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
    const detail =
      result.error?.message ??
      result.stderr?.trim().slice(0, 800) ??
      `exit status ${result.status}`;
    throw new Error(
      `Could not ${mode} for an R2 path; check the local Windows ACL. ${detail}`,
    );
  }
}

function makePrivateTempDirectory(root) {
  fs.mkdirSync(root, { recursive: true });
  assertNoReparsePoints(root);
  const directory = path.join(root, `${process.pid}-${crypto.randomUUID()}`);
  fs.mkdirSync(directory);
  try {
    runAcl("protect-directory", directory);
  } catch (error) {
    fs.rmdirSync(directory);
    throw error;
  }
  return directory;
}

function removeOwnTempDirectory(directory, root) {
  if (!directory) return true;
  const resolvedRoot = `${path.resolve(root).replace(/[\\/]+$/u, "")}${path.sep}`;
  const resolvedDirectory = path.resolve(directory);
  if (
    !resolvedDirectory.toLowerCase().startsWith(resolvedRoot.toLowerCase()) ||
    !fs.existsSync(resolvedDirectory) ||
    fs.lstatSync(resolvedDirectory).isSymbolicLink()
  ) {
    return !fs.existsSync(resolvedDirectory);
  }
  try {
    fs.rmSync(resolvedDirectory, { recursive: true, force: true });
  } catch {
    return false;
  }
  return !fs.existsSync(resolvedDirectory);
}

async function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

function requireCountRecord(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`The export manifest ${name} is invalid.`);
  }
  const keys = Object.keys(value).sort();
  if (keys.join(",") !== [...tables].sort().join(",")) {
    throw new Error(
      `The export manifest ${name} does not name the four business tables.`,
    );
  }
  for (const table of tables) {
    if (!Number.isSafeInteger(value[table]) || value[table] < 0) {
      throw new Error(
        `The export manifest ${name} contains an invalid ${table} count.`,
      );
    }
  }
  return Object.fromEntries(tables.map((table) => [table, value[table]]));
}

function readAndVerifyExportManifest(encryptedDump) {
  const manifestPath = `${encryptedDump}.manifest.json`;
  const stat = requireRegularFile(manifestPath, "Export manifest");
  if (stat.size > 1024 * 1024)
    throw new Error("The export manifest is too large.");
  runAcl("verify-file", encryptedDump);
  runAcl("verify-file", `${encryptedDump}.sha256`);
  runAcl("verify-file", manifestPath);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const encryptedStat = requireRegularFile(encryptedDump, "Encrypted dump");
  const ownerFilteredSource =
    manifest.source_mode === "owner-filtered-supabase-cli-query-v1";
  if (
    manifest.status !== "encrypted-export-created" ||
    manifest.project_ref !== expectedProjectRef ||
    manifest.owner_scope_verified !== true ||
    manifest.owner_auth_user_matches !== 1 ||
    !hasVerifiedR2ExportProvenance(manifest) ||
    manifest.counts_unchanged_during_export !== true ||
    manifest.encrypted_output_acl_verified !== true ||
    manifest.plaintext_archive_removed !== true ||
    path.resolve(manifest.encrypted_path).toLowerCase() !==
      encryptedDump.toLowerCase() ||
    manifest.encrypted_bytes !== encryptedStat.size ||
    !/^[0-9a-f]{64}$/u.test(manifest.encrypted_sha256) ||
    !Number.isFinite(Date.parse(manifest.exported_at))
  ) {
    throw new Error(
      "The export manifest does not describe a completed, unchanged, protected R2 export.",
    );
  }
  if (
    !Array.isArray(manifest.tables) ||
    manifest.tables.length !== tables.length ||
    [...manifest.tables].sort().join(",") !==
      ["public.events", "public.notes", "public.profiles", "public.tasks"].join(
        ",",
      )
  ) {
    throw new Error(
      "The export manifest table inventory is not the reviewed R2 mapping.",
    );
  }
  const before = requireCountRecord(
    manifest.snapshot_counts_before_export,
    "pre-export counts",
  );
  const after = requireCountRecord(
    manifest.snapshot_counts_after_export,
    "post-export counts",
  );
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error(
      "The export manifest source counts changed during the export.",
    );
  }
  if (ownerFilteredSource && before.profiles !== 1) {
    throw new Error(
      "The Owner-filtered export must contain exactly one Owner profile.",
    );
  }
  const sidecar = fs.readFileSync(`${encryptedDump}.sha256`, "utf8").trim();
  if (
    sidecar !== `${manifest.encrypted_sha256}  ${path.basename(encryptedDump)}`
  ) {
    throw new Error(
      "The encrypted dump SHA-256 sidecar does not match its export manifest.",
    );
  }
  return { manifest, expectedCounts: after };
}

async function stageWithBusinessCopySql(plainDump, stagingDirectory, manifest) {
  const { stageR2BusinessCopySql } =
    await import("../apps/api/dist/local-data/r2-business-import.js");
  return stageR2BusinessCopySql(
    fs.createReadStream(plainDump),
    stagingDirectory,
    manifest.project_ref,
    manifest.exported_at,
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const { encryptedDump, targetDatabase, keyFile } = options;
  assertNoReparsePoints(encryptedDump);
  assertNoReparsePoints(targetDatabase);
  assertNoReparsePoints(keyFile);
  const encryptedStat = requireRegularFile(encryptedDump, "Encrypted dump");
  requireRegularFile(keyFile, "DPAPI key file");
  if (encryptedStat.size < 60 || encryptedStat.size > 2 * 1024 * 1024 * 1024) {
    throw new Error(
      "The encrypted dump size is outside the import tool's accepted range.",
    );
  }
  const { manifest, expectedCounts } =
    readAndVerifyExportManifest(encryptedDump);
  const digest = await sha256File(encryptedDump);
  if (digest !== manifest.encrypted_sha256) {
    throw new Error(
      "The encrypted dump SHA-256 does not match the export manifest.",
    );
  }

  fs.mkdirSync(path.dirname(targetDatabase), { recursive: true });
  assertNoReparsePoints(path.dirname(targetDatabase));
  for (const filePath of [
    targetDatabase,
    `${targetDatabase}-wal`,
    `${targetDatabase}-shm`,
  ]) {
    if (fs.existsSync(filePath)) {
      throw new Error(
        "The R2 target database and its WAL/SHM sidecars must not exist.",
      );
    }
  }

  let decryptDirectory;
  let stagingParent;
  let localDatabase;
  const previousEnvironment = new Map(
    [
      "LOCAL_DB_KEY_HEX",
      "LOCAL_DB_KEY_PATH",
      "LOCAL_DB_ENCRYPTION_REQUIRED",
      "NODE_ENV",
    ].map((name) => [name, process.env[name]]),
  );
  try {
    decryptDirectory = makePrivateTempDirectory(exportTempRoot);
    stagingParent = makePrivateTempDirectory(importTempRoot);
    const plainDump = path.join(decryptDirectory, "business-data.sql");
    const stagingDirectory = path.join(stagingParent, "staged-business-data");
    const decrypt = spawnSync(
      process.execPath,
      [
        path.join(projectRoot, "scripts", "decrypt-r2-pgdump.mjs"),
        "--input",
        encryptedDump,
        "--output",
        plainDump,
      ],
      { stdio: "inherit", windowsHide: true },
    );
    if (decrypt.error || decrypt.status !== 0) {
      throw new Error(
        "The encrypted R2 dump could not be authenticated and decrypted.",
      );
    }
    runAcl("verify-file", plainDump);
    const plainStat = requireRegularFile(plainDump, "Decrypted dump");
    if (plainStat.size > 2 * 1024 * 1024 * 1024) {
      throw new Error(
        "The decrypted business archive exceeds the 2 GiB import limit.",
      );
    }
    const stagedManifest = await stageWithBusinessCopySql(
      plainDump,
      stagingDirectory,
      manifest,
    );
    const stagedCounts = Object.fromEntries(
      tables.map((table) => [table, stagedManifest.tables[table].count]),
    );
    if (JSON.stringify(stagedCounts) !== JSON.stringify(expectedCounts)) {
      throw new Error(
        "Staged table counts do not match the protected source export counts.",
      );
    }

    process.env.LOCAL_DB_KEY_PATH = keyFile;
    process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
    process.env.NODE_ENV = "production";
    delete process.env.LOCAL_DB_KEY_HEX;
    const { LocalDatabase } =
      await import("../apps/api/dist/local-data/database.js");
    localDatabase = new LocalDatabase(targetDatabase);
    const cipher = String(
      localDatabase.db.pragma("cipher", { simple: true }) || "",
    ).toLowerCase();
    if (cipher !== "sqlcipher")
      throw new Error(
        "The new R2 target did not open with the configured SQLCipher cipher.",
      );
    const { importR2BusinessSnapshot } =
      await import("../apps/api/dist/local-data/r2-business-import.js");
    const result = await importR2BusinessSnapshot(
      localDatabase.db,
      stagingDirectory,
      expectedProjectRef,
      expectedCounts,
      true,
    );
    const integrity = localDatabase.db.pragma("integrity_check", {
      simple: true,
    });
    if (integrity !== "ok")
      throw new Error(
        "The imported R2 database failed SQLite integrity_check.",
      );
    const foreignKeyErrors = localDatabase.db.pragma("foreign_key_check");
    if (foreignKeyErrors.length !== 0) {
      throw new Error("The imported R2 database failed foreign_key_check.");
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          status: "synthetic-or-protected-import-complete-review-required",
          project_ref: result.project_ref,
          schema_version: Number(
            localDatabase.db.pragma("user_version", { simple: true }),
          ),
          cipher,
          counts: result.counts,
          hashes: result.hashes,
          integrity_check: integrity,
          foreign_key_errors: foreignKeyErrors.length,
          database_path: targetDatabase,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    if (localDatabase?.db.open) localDatabase.db.close();
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    const cleanupResults = [
      [stagingParent, importTempRoot],
      [decryptDirectory, exportTempRoot],
    ].map(([directory, root]) => ({
      directory,
      removed: removeOwnTempDirectory(directory, root),
    }));
    const cleanupFailures = cleanupResults
      .filter((result) => !result.removed)
      .map((result) => result.directory);
    if (cleanupFailures.length > 0) {
      process.exitCode = 1;
      process.stderr.write(
        `R2 temporary cleanup failed; inspect only these tool-owned directories before retrying: ${cleanupFailures.join(", ")}\n`,
      );
    }
  }
}

main().catch((error) => {
  process.stderr.write(`R2 business import failed: ${error.message}\n`);
  process.exitCode = 1;
});
