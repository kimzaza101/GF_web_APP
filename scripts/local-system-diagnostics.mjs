import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectGpuResources } from "./resource-diagnostics.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const configuredPath =
  process.env.LOCAL_DB_PATH || path.join(".local-data", "local_secretary.db");
const dbPath = path.isAbsolute(configuredPath)
  ? configuredPath
  : path.resolve(projectRoot, configuredPath);
const configuredThreshold = process.env.LOCAL_MIN_FREE_BYTES || "5368709120";
const minimumFreeBytes = Number(configuredThreshold);
const configuredBackupDirectory = process.env.LOCAL_BACKUP_DIR;
const configuredBackupMaxAgeHours = process.env.LOCAL_BACKUP_MAX_AGE_HOURS;
const CPU_SAMPLE_MS = 100;

class DiagnosticsError extends Error {}

function sizeIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return 0;
  const size = fs.statSync(filePath, { bigint: true }).size;
  const value = Number(size);
  if (!Number.isSafeInteger(value)) {
    throw new DiagnosticsError(
      "A local storage size exceeded the supported integer range.",
    );
  }
  return value;
}

function cpuTotals(cpus) {
  return cpus.reduce(
    (total, cpu) => {
      const times = cpu.times;
      return {
        total:
          total.total +
          times.user +
          times.nice +
          times.sys +
          times.irq +
          times.idle,
        idle: total.idle + times.idle,
      };
    },
    { total: 0, idle: 0 },
  );
}

async function sampleCpuUtilization() {
  const first = cpuTotals(os.cpus());
  await new Promise((resolve) => setTimeout(resolve, CPU_SAMPLE_MS));
  const second = cpuTotals(os.cpus());
  const totalDelta = second.total - first.total;
  if (totalDelta <= 0) return null;
  const idleDelta = Math.max(0, second.idle - first.idle);
  return Math.round(((totalDelta - idleDelta) / totalDelta) * 1000) / 10;
}

function inspectBackups(now = Date.now()) {
  if (!configuredBackupDirectory || !configuredBackupMaxAgeHours) {
    return { status: "unconfigured" };
  }

  const backupDirectory = path.resolve(configuredBackupDirectory);
  if (path.parse(backupDirectory).root.toUpperCase() !== "D:\\") {
    throw new DiagnosticsError(
      "LOCAL_BACKUP_DIR must resolve to a directory on D:.",
    );
  }

  const maxAgeHours = Number(configuredBackupMaxAgeHours);
  if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0 || maxAgeHours > 8760) {
    throw new DiagnosticsError(
      "LOCAL_BACKUP_MAX_AGE_HOURS must be greater than 0 and at most 8760.",
    );
  }

  if (!fs.existsSync(backupDirectory)) {
    return {
      status: "missing-directory",
      backupCount: 0,
      backupBytes: 0,
      newestAgeSeconds: null,
      maxAgeSeconds: Math.floor(maxAgeHours * 3600),
    };
  }

  const resolvedBackupDirectory = fs.realpathSync(backupDirectory);
  if (path.parse(resolvedBackupDirectory).root.toUpperCase() !== "D:\\") {
    throw new DiagnosticsError(
      "LOCAL_BACKUP_DIR must resolve to a directory on D:.",
    );
  }
  const directoryStat = fs.statSync(resolvedBackupDirectory);
  if (!directoryStat.isDirectory()) {
    throw new DiagnosticsError(
      "LOCAL_BACKUP_DIR must name an existing directory.",
    );
  }

  let backupCount = 0;
  let backupBytes = 0;
  let newestMtimeMs = null;
  for (const entry of fs.readdirSync(resolvedBackupDirectory, {
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".dpapi"))
      continue;
    const backupStat = fs.statSync(
      path.join(resolvedBackupDirectory, entry.name),
    );
    backupCount += 1;
    backupBytes += backupStat.size;
    newestMtimeMs = Math.max(
      newestMtimeMs ?? Number.NEGATIVE_INFINITY,
      backupStat.mtimeMs,
    );
  }

  if (!Number.isSafeInteger(backupBytes)) {
    throw new DiagnosticsError(
      "Local backup size exceeded the supported integer range.",
    );
  }

  const maxAgeSeconds = Math.floor(maxAgeHours * 3600);
  if (newestMtimeMs === null) {
    return {
      status: "missing",
      backupCount,
      backupBytes,
      newestAgeSeconds: null,
      maxAgeSeconds,
    };
  }

  const ageMilliseconds = now - newestMtimeMs;
  if (ageMilliseconds < -5 * 60 * 1000) {
    return {
      status: "invalid-timestamp",
      backupCount,
      backupBytes,
      newestAgeSeconds: null,
      maxAgeSeconds,
    };
  }

  const newestAgeSeconds = Math.max(0, Math.floor(ageMilliseconds / 1000));
  return {
    status: newestAgeSeconds <= maxAgeSeconds ? "fresh" : "stale",
    backupCount,
    backupBytes,
    newestAgeSeconds,
    maxAgeSeconds,
  };
}

try {
  if (!Number.isSafeInteger(minimumFreeBytes) || minimumFreeBytes < 0) {
    throw new DiagnosticsError(
      "LOCAL_MIN_FREE_BYTES must be a non-negative safe integer.",
    );
  }

  if (path.parse(dbPath).root.toUpperCase() !== "D:\\") {
    throw new DiagnosticsError(
      "LOCAL_DB_PATH must resolve to a database on D:.",
    );
  }

  if (!fs.existsSync(dbPath)) {
    process.stdout.write(
      `${JSON.stringify({ status: "missing-db", checkedAt: new Date().toISOString() })}\n`,
    );
    process.exitCode = 2;
  } else {
    const resolvedDbPath = fs.realpathSync(dbPath);
    if (path.parse(resolvedDbPath).root.toUpperCase() !== "D:\\") {
      throw new DiagnosticsError(
        "LOCAL_DB_PATH must resolve to a database on D:.",
      );
    }
    const volume = fs.statfsSync(path.dirname(resolvedDbPath), {
      bigint: true,
    });
    const freeBytes = Number(volume.bavail * volume.bsize);
    if (!Number.isSafeInteger(freeBytes)) {
      throw new DiagnosticsError(
        "Available storage exceeded the supported integer range.",
      );
    }
    const databaseBytes = sizeIfPresent(resolvedDbPath);
    const walBytes = sizeIfPresent(`${resolvedDbPath}-wal`);
    const sharedMemoryBytes = sizeIfPresent(`${resolvedDbPath}-shm`);
    const backups = inspectBackups();
    const storageStatus = freeBytes < minimumFreeBytes ? "low-space" : "ok";
    const status =
      storageStatus !== "ok"
        ? storageStatus
        : backups.status === "fresh"
          ? "ok"
          : `backup-${backups.status}`;
    const cpus = os.cpus();
    const resources = {
      cpu: {
        logicalProcessors: cpus.length,
        utilizationPercent: await sampleCpuUtilization(),
      },
      memory: {
        totalBytes: os.totalmem(),
        availableBytes: os.freemem(),
        processRssBytes: process.memoryUsage().rss,
        processHeapUsedBytes: process.memoryUsage().heapUsed,
      },
      gpu: await collectGpuResources(),
    };
    process.stdout.write(
      `${JSON.stringify({
        status,
        checkedAt: new Date().toISOString(),
        checks: { storage: storageStatus, backups: backups.status },
        resources,
        storage: {
          databaseBytes,
          walBytes,
          sharedMemoryBytes,
          trackedBytes: databaseBytes + walBytes + sharedMemoryBytes,
          freeBytes,
          minimumFreeBytes,
        },
        backups,
      })}\n`,
    );
    if (status !== "ok") process.exitCode = 1;
  }
} catch (error) {
  if (error instanceof DiagnosticsError) {
    process.stderr.write(`${error.message}\n`);
  } else {
    const code =
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string"
        ? ` (${error.code})`
        : "";
    process.stderr.write(
      `Local diagnostics could not inspect storage metadata${code}.\n`,
    );
  }
  process.exitCode = 1;
}
