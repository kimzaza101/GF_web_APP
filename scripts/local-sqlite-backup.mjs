import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  openLocalSqliteDatabase,
  resolveLocalDatabaseKeyHex,
} from "../apps/api/dist/local-data/database-key.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const workspaceVolume = path.parse(projectRoot).root.toLowerCase();
const pythonScript = path.join(
  projectRoot,
  "scripts",
  "sqlite_local_backup.py",
);
const UUID = crypto.randomUUID();

function usage() {
  return [
    "Usage:",
    "  npm run local:db:backup -- backup <new-absolute-D:-backup.dpapi> [D:-temp-dir]",
    "  npm run local:db:backup -- restore <backup.dpapi> <new-absolute-D:-database.db> [D:-temp-dir]",
    "",
    "LOCAL_DB_PATH selects the source database and encryption key configuration.",
    "The restored database uses that same SQLCipher key and is never overwritten.",
  ].join("\n");
}

function requireAbsolute(rawPath, label) {
  if (!path.isAbsolute(rawPath))
    throw new Error(`${label} must be an absolute path.`);
  return path.resolve(rawPath);
}

function assertWorkspaceVolume(targetPath, label) {
  const volume = path.parse(path.resolve(targetPath)).root.toLowerCase();
  if (!volume || volume !== workspaceVolume) {
    throw new Error(`${label} must stay on the workspace volume.`);
  }
}

function requireNewDatabasePath(databasePath) {
  if (
    [databasePath, `${databasePath}-wal`, `${databasePath}-shm`].some((item) =>
      fs.existsSync(item),
    )
  ) {
    throw new Error("Refusing to overwrite an existing database or sidecar.");
  }
  const parent = fs.realpathSync(path.dirname(databasePath));
  assertWorkspaceVolume(parent, "Database destination");
  return path.join(parent, path.basename(databasePath));
}

function ensureIntegrity(database) {
  const integrity = database.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") throw new Error("SQLCipher integrity_check failed.");
  const foreignKeyErrors = database.pragma("foreign_key_check");
  if (Array.isArray(foreignKeyErrors) && foreignKeyErrors.length > 0) {
    throw new Error("SQLCipher foreign_key_check reported violations.");
  }
}

function resolveTempPaths(rawTempRoot) {
  const tempRoot = path.resolve(rawTempRoot);
  fs.mkdirSync(tempRoot, { recursive: true });
  const realTempRoot = fs.realpathSync(tempRoot);
  assertWorkspaceVolume(realTempRoot, "Temporary directory");
  const wrapperTempRoot = `${realTempRoot}-dpapi`;
  fs.mkdirSync(wrapperTempRoot, { recursive: true });
  const realWrapperTempRoot = fs.realpathSync(wrapperTempRoot);
  assertWorkspaceVolume(realWrapperTempRoot, "DPAPI temporary directory");
  if (
    realTempRoot === realWrapperTempRoot ||
    realTempRoot.startsWith(`${realWrapperTempRoot}${path.sep}`) ||
    realWrapperTempRoot.startsWith(`${realTempRoot}${path.sep}`)
  ) {
    throw new Error(
      "SQLCipher and DPAPI temporary directories must be separate.",
    );
  }
  return { tempRoot: realTempRoot, wrapperTempRoot: realWrapperTempRoot };
}

function createOwnedTempDirectory(parent, purpose) {
  return fs.mkdtempSync(path.join(parent, `gf-sqlcipher-${purpose}-`));
}

function removeOwnedTempDirectory(directoryPath, parent, purpose) {
  if (!directoryPath || !fs.existsSync(directoryPath)) return;
  const resolved = path.resolve(directoryPath);
  if (
    path.dirname(resolved) !== parent ||
    !path.basename(resolved).startsWith(`gf-sqlcipher-${purpose}-`)
  ) {
    throw new Error(
      "Refusing to remove a temporary directory outside its owned path.",
    );
  }
  fs.rmSync(resolved, { recursive: true, force: true });
}

function runPython(args) {
  const output = execFileSync(
    process.env.PYTHON_EXECUTABLE || "python",
    [pythonScript, ...args],
    {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
    },
  );
  return JSON.parse(output);
}

function configuredDatabasePath() {
  const configured =
    process.env.LOCAL_DB_PATH || path.join(".local-data", "local_secretary.db");
  return path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(projectRoot, configured);
}

async function createBackup(backupArgument, rawTempRoot) {
  const sourcePath = fs.realpathSync(configuredDatabasePath());
  const backupPath = requireAbsolute(backupArgument, "Backup destination");
  assertWorkspaceVolume(sourcePath, "Source database");
  assertWorkspaceVolume(path.dirname(backupPath), "Backup destination");
  if (!backupPath.toLowerCase().endsWith(".dpapi")) {
    throw new Error("Backup destination must use the .dpapi extension.");
  }
  if (fs.existsSync(backupPath))
    throw new Error("Backup destination already exists.");

  const keyHex = resolveLocalDatabaseKeyHex(
    sourcePath,
    projectRoot,
    process.env,
  );
  if (!keyHex) {
    throw new Error(
      "Refusing a plaintext database; configure SQLCipher and its protected key first.",
    );
  }

  const { tempRoot, wrapperTempRoot } = resolveTempPaths(rawTempRoot);
  const stageDirectory = createOwnedTempDirectory(tempRoot, "backup");
  const snapshotPath = path.join(stageDirectory, "snapshot.sqlcipher");
  let sourceDatabase;
  let snapshotDatabase;
  try {
    sourceDatabase = openLocalSqliteDatabase(
      sourcePath,
      projectRoot,
      process.env,
    );
    ensureIntegrity(sourceDatabase);
    sourceDatabase.prepare("VACUUM INTO ?").run(snapshotPath);
    sourceDatabase.close();
    sourceDatabase = undefined;

    snapshotDatabase = openLocalSqliteDatabase(
      snapshotPath,
      projectRoot,
      process.env,
      { readonly: true },
    );
    ensureIntegrity(snapshotDatabase);
    snapshotDatabase.close();
    snapshotDatabase = undefined;

    const container = runPython([
      "protect-sqlcipher-snapshot",
      "--source",
      snapshotPath,
      "--destination",
      backupPath,
      "--temp-dir",
      wrapperTempRoot,
    ]);
    process.stdout.write(
      `${JSON.stringify({
        operation: "backup",
        sourceDatabase: sourcePath,
        backupPath,
        encryptedSnapshot: true,
        ...container,
      })}\n`,
    );
  } finally {
    if (snapshotDatabase?.open) snapshotDatabase.close();
    if (sourceDatabase?.open) sourceDatabase.close();
    removeOwnedTempDirectory(stageDirectory, tempRoot, "backup");
  }
}

function restoreBackup(backupArgument, databaseArgument, rawTempRoot) {
  const backupPath = fs.realpathSync(
    requireAbsolute(backupArgument, "Backup path"),
  );
  const databasePath = requireNewDatabasePath(
    requireAbsolute(databaseArgument, "Database destination"),
  );
  assertWorkspaceVolume(backupPath, "Backup file");
  if (!backupPath.toLowerCase().endsWith(".dpapi")) {
    throw new Error("Backup input must use the .dpapi extension.");
  }

  const { tempRoot, wrapperTempRoot } = resolveTempPaths(rawTempRoot);
  const stageDirectory = createOwnedTempDirectory(tempRoot, "restore");
  const snapshotPath = path.join(stageDirectory, "restored.sqlcipher");
  const publishPath = path.join(
    path.dirname(databasePath),
    `.${path.basename(databasePath)}.${UUID}.restore-partial`,
  );
  let snapshotDatabase;
  let publishedDatabase;
  try {
    const container = runPython([
      "unprotect-sqlcipher-snapshot",
      "--backup",
      backupPath,
      "--destination",
      snapshotPath,
      "--temp-dir",
      wrapperTempRoot,
    ]);
    snapshotDatabase = openLocalSqliteDatabase(
      snapshotPath,
      projectRoot,
      process.env,
      { readonly: true },
    );
    ensureIntegrity(snapshotDatabase);
    snapshotDatabase.close();
    snapshotDatabase = undefined;

    fs.copyFileSync(snapshotPath, publishPath, fs.constants.COPYFILE_EXCL);
    publishedDatabase = openLocalSqliteDatabase(
      publishPath,
      projectRoot,
      process.env,
      { readonly: true },
    );
    ensureIntegrity(publishedDatabase);
    publishedDatabase.close();
    publishedDatabase = undefined;
    fs.renameSync(publishPath, databasePath);

    process.stdout.write(
      `${JSON.stringify({
        operation: "restore",
        backupPath,
        databasePath,
        encryptedSnapshot: true,
        ...container,
      })}\n`,
    );
  } finally {
    if (publishedDatabase?.open) publishedDatabase.close();
    if (snapshotDatabase?.open) snapshotDatabase.close();
    if (fs.existsSync(publishPath)) fs.unlinkSync(publishPath);
    removeOwnedTempDirectory(stageDirectory, tempRoot, "restore");
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const tempRoot = args.at(-1)?.startsWith("-")
    ? undefined
    : args.length > (command === "backup" ? 1 : 2)
      ? args.pop()
      : path.join(projectRoot, ".cache", "tmp");

  if (command === "backup" && args.length === 1) {
    await createBackup(args[0], tempRoot);
    return;
  }
  if (command === "restore" && args.length === 2) {
    restoreBackup(args[0], args[1], tempRoot);
    return;
  }
  process.stderr.write(`${usage()}\n`);
  process.exitCode = 2;
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
