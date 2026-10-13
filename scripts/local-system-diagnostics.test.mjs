import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  collectGpuResources,
  parseGpuQueryOutput,
} from "./resource-diagnostics.mjs";

const testDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
const databasePath = path.join(
  testDirectory,
  `system-diagnostics-${process.pid}-${crypto.randomUUID()}.db`,
);
const backupDirectory = path.join(
  testDirectory,
  `system-backups-${process.pid}-${crypto.randomUUID()}`,
);
const backupPath = path.join(backupDirectory, "synthetic.dpapi");
const diagnosticsPath = path.resolve(
  process.cwd(),
  "scripts",
  "local-system-diagnostics.mjs",
);

fs.mkdirSync(testDirectory, { recursive: true });
fs.mkdirSync(backupDirectory, { recursive: true });
fs.writeFileSync(databasePath, Buffer.alloc(128));
fs.writeFileSync(`${databasePath}-wal`, Buffer.alloc(64));
fs.writeFileSync(`${databasePath}-shm`, Buffer.alloc(32));

function runDiagnostics(
  configuredPath,
  minimumFreeBytes = "0",
  configuredBackupDirectory = backupDirectory,
  maxBackupAgeHours = "24",
) {
  return spawnSync(process.execPath, [diagnosticsPath], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      LOCAL_DB_PATH: configuredPath,
      LOCAL_MIN_FREE_BYTES: minimumFreeBytes,
      LOCAL_BACKUP_DIR: configuredBackupDirectory ?? "",
      LOCAL_BACKUP_MAX_AGE_HOURS: maxBackupAgeHours ?? "",
    },
    timeout: 10_000,
  });
}

test.after(() => {
  for (const filePath of [
    databasePath,
    `${databasePath}-wal`,
    `${databasePath}-shm`,
  ]) {
    fs.rmSync(filePath, { force: true });
  }
  fs.rmSync(backupDirectory, { recursive: true, force: true });
});

test("local diagnostics reports SQLite sizes and fresh backup metadata without paths", () => {
  fs.writeFileSync(backupPath, Buffer.alloc(48));
  const now = new Date();
  fs.utimesSync(backupPath, now, now);
  const result = runDiagnostics(databasePath);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "ok");
  assert.deepEqual(report.checks, { storage: "ok", backups: "fresh" });
  assert.ok(report.resources.cpu.logicalProcessors > 0);
  assert.ok(
    report.resources.cpu.utilizationPercent === null ||
      (Number.isFinite(report.resources.cpu.utilizationPercent) &&
        report.resources.cpu.utilizationPercent >= 0 &&
        report.resources.cpu.utilizationPercent <= 100),
  );
  assert.ok(report.resources.memory.totalBytes > 0);
  assert.ok(
    report.resources.memory.availableBytes <=
      report.resources.memory.totalBytes,
  );
  assert.ok(report.resources.memory.processRssBytes > 0);
  assert.ok(report.resources.memory.processHeapUsedBytes > 0);
  assert.ok(["available", "unavailable"].includes(report.resources.gpu.status));
  assert.ok(Array.isArray(report.resources.gpu.devices));
  if (report.resources.gpu.status === "available") {
    assert.ok(report.resources.gpu.devices.length > 0);
    assert.ok(report.resources.gpu.devices[0].memoryTotalMiB > 0);
  }
  assert.deepEqual(
    {
      databaseBytes: report.storage.databaseBytes,
      walBytes: report.storage.walBytes,
      sharedMemoryBytes: report.storage.sharedMemoryBytes,
      trackedBytes: report.storage.trackedBytes,
    },
    {
      databaseBytes: 128,
      walBytes: 64,
      sharedMemoryBytes: 32,
      trackedBytes: 224,
    },
  );
  assert.ok(report.storage.freeBytes > 0);
  assert.equal(result.stdout.includes(databasePath), false);
  assert.deepEqual(
    {
      status: report.backups.status,
      backupCount: report.backups.backupCount,
      backupBytes: report.backups.backupBytes,
      newestAgeSeconds: report.backups.newestAgeSeconds,
      maxAgeSeconds: report.backups.maxAgeSeconds,
    },
    {
      status: "fresh",
      backupCount: 1,
      backupBytes: 48,
      newestAgeSeconds: 0,
      maxAgeSeconds: 86400,
    },
  );
  assert.equal(result.stdout.includes(backupDirectory), false);
});

test("GPU resource parser validates and sanitizes nvidia-smi readings", () => {
  assert.deepEqual(
    parseGpuQueryOutput("NVIDIA GeForce RTX 5060 Ti, 16311, 2309, 13742, 0\n"),
    {
      status: "available",
      devices: [
        {
          name: "NVIDIA GeForce RTX 5060 Ti",
          memoryTotalMiB: 16311,
          memoryUsedMiB: 2309,
          memoryFreeMiB: 13742,
          utilizationPercent: 0,
        },
      ],
    },
  );
  assert.deepEqual(parseGpuQueryOutput(""), {
    status: "unavailable",
    reason: "no-devices",
    devices: [],
  });
  assert.equal(
    parseGpuQueryOutput("NVIDIA GPU, unknown, 20, 10, 101").status,
    "unavailable",
  );
  assert.equal(
    parseGpuQueryOutput("NVIDIA GPU, 10, 11, 5, 25").status,
    "unavailable",
  );
});

test("GPU collector uses one bounded read-only query and fails soft", async () => {
  let observed = null;
  const result = await collectGpuResources({
    platform: "win32",
    execFileImpl: async (...args) => {
      observed = args;
      return {
        stdout: "NVIDIA GeForce RTX 5060 Ti, 16311, 2309, 13742, 0",
      };
    },
  });
  assert.equal(result.status, "available");
  assert.equal(observed[0], "nvidia-smi.exe");
  assert.deepEqual(observed[1], [
    "--query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu",
    "--format=csv,noheader,nounits",
  ]);
  assert.equal(observed[2].windowsHide, true);
  assert.ok(observed[2].timeout <= 1500);

  assert.deepEqual(
    await collectGpuResources({
      execFileImpl: async () => {
        throw new Error("not installed");
      },
    }),
    { status: "unavailable", reason: "probe-failed", devices: [] },
  );
});

test("local diagnostics detects stale, missing, and unconfigured backup states", () => {
  fs.writeFileSync(backupPath, Buffer.alloc(16));
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  fs.utimesSync(backupPath, old, old);
  const stale = runDiagnostics(databasePath);
  assert.equal(stale.status, 1);
  assert.equal(JSON.parse(stale.stdout).status, "backup-stale");

  fs.rmSync(backupPath, { force: true });
  const missing = runDiagnostics(databasePath);
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).status, "backup-missing");

  const unconfigured = runDiagnostics(databasePath, "0", null, null);
  assert.equal(unconfigured.status, 1);
  assert.equal(JSON.parse(unconfigured.stdout).status, "backup-unconfigured");
});

test("local diagnostics emits low-space, missing-database, and invalid-configuration states", () => {
  const lowSpace = runDiagnostics(databasePath, "9007199254740991");
  assert.equal(lowSpace.status, 1);
  assert.equal(JSON.parse(lowSpace.stdout).status, "low-space");

  const missing = runDiagnostics(`${databasePath}.missing`);
  assert.equal(missing.status, 2);
  assert.equal(JSON.parse(missing.stdout).status, "missing-db");

  const invalidAge = runDiagnostics(databasePath, "0", backupDirectory, "0");
  assert.equal(invalidAge.status, 1);
  assert.match(invalidAge.stderr, /LOCAL_BACKUP_MAX_AGE_HOURS/);

  const externalBackup = runDiagnostics(
    databasePath,
    "0",
    "C:\\codex-test-path-must-not-be-inspected",
    "24",
  );
  assert.equal(externalBackup.status, 1);
  assert.match(
    externalBackup.stderr,
    /LOCAL_BACKUP_DIR must resolve to a directory on D:/,
  );
  assert.equal(
    externalBackup.stderr.includes("codex-test-path-must-not-be-inspected"),
    false,
  );

  const externalDatabase = runDiagnostics(
    "C:\\codex-test-path-must-not-be-inspected.db",
  );
  assert.equal(externalDatabase.status, 1);
  assert.match(
    externalDatabase.stderr,
    /LOCAL_DB_PATH must resolve to a database on D:/,
  );
  assert.equal(
    externalDatabase.stderr.includes("codex-test-path-must-not-be-inspected"),
    false,
  );
});
