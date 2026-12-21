import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const DAILY_FILE_PATTERN = /^relay-outcomes-(\d{4}-\d{2}-\d{2})\.jsonl$/u;
const SAFE_ERROR_CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;

export function createRelayOutcomeLogger({
  directory,
  consoleWrite = (event) => process.stdout.write(`${JSON.stringify(event)}\n`),
  now = Date.now,
} = {}) {
  if (typeof directory !== "string" || !path.isAbsolute(directory)) {
    throw new TypeError(
      "Relay outcome log directory must be an absolute path.",
    );
  }
  if (typeof consoleWrite !== "function" || typeof now !== "function") {
    throw new TypeError("Relay outcome log dependencies are invalid.");
  }

  let prunedUtcDay = null;

  return async function logRelayOutcome(event) {
    try {
      consoleWrite(event);
    } catch {
      // Console output is best-effort and must not interrupt a completed relay.
    }

    const record = sanitizedOutcomeRecord(event, now());
    if (!record) return;

    try {
      await mkdir(directory, { recursive: true });
      const currentDay = record.at.slice(0, 10);
      if (prunedUtcDay !== currentDay) {
        await pruneExpiredRelayOutcomes(directory, Date.parse(record.at));
        prunedUtcDay = currentDay;
      }
      const filePath = path.join(
        directory,
        `relay-outcomes-${currentDay}.jsonl`,
      );
      await appendFile(filePath, `${JSON.stringify(record)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
    } catch {
      try {
        consoleWrite({
          event: "relay_outcome_log_failed",
          code: "local_log_write_failed",
        });
      } catch {
        // Logging failure must not change the already-published relay result.
      }
    }
  };
}

function sanitizedOutcomeRecord(event, timestamp) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return null;
  const at = new Date(timestamp).toISOString();
  if (event.event === "relay_job_finished") {
    const status =
      event.status === "succeeded" || event.status === "failed"
        ? event.status
        : "unknown";
    const record = {
      event: "relay_job_finished",
      at,
      status,
      errorCode: safeErrorCode(event.errorCode),
      systemHttpStatus:
        Number.isInteger(event.systemHttpStatus) &&
        event.systemHttpStatus >= 100 &&
        event.systemHttpStatus <= 599
          ? event.systemHttpStatus
          : null,
    };
    if (event.systemOperation === "run_cancel") {
      record.systemOperation = "run_cancel";
      record.cancellationAcknowledged =
        status === "succeeded" &&
        record.systemHttpStatus >= 200 &&
        record.systemHttpStatus < 300 &&
        typeof event.cancellationAcknowledged === "boolean"
          ? event.cancellationAcknowledged
          : null;
      if (
        typeof event.runFingerprint === "string" &&
        /^[a-f0-9]{64}$/u.test(event.runFingerprint)
      ) {
        record.runFingerprint = event.runFingerprint;
      }
    }
    if (typeof event.requestId === "string") {
      record.requestFingerprint = createHash("sha256")
        .update(event.requestId, "utf8")
        .digest("hex");
    }
    return record;
  }
  if (event.event === "relay_worker_error") {
    return {
      event: "relay_worker_error",
      at,
      code: safeErrorCode(event.code) ?? "worker_error",
    };
  }
  return null;
}

function safeErrorCode(value) {
  return typeof value === "string" && SAFE_ERROR_CODE_PATTERN.test(value)
    ? value
    : null;
}

async function pruneExpiredRelayOutcomes(directory, nowMs) {
  const cutoff = nowMs - RETENTION_MS;
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = DAILY_FILE_PATTERN.exec(entry.name);
    if (!match) continue;

    const filePath = path.join(directory, entry.name);
    const fileDayStart = Date.parse(`${match[1]}T00:00:00.000Z`);
    if (!Number.isFinite(fileDayStart)) continue;
    if (fileDayStart + 24 * 60 * 60 * 1000 <= cutoff) {
      await unlink(filePath);
      continue;
    }
    if (fileDayStart > cutoff) continue;

    const source = await readFile(filePath, "utf8");
    let changed = false;
    const retainedLines = [];
    for (const line of source.split(/\r?\n/u)) {
      if (!line) continue;
      let expired = false;
      try {
        const record = JSON.parse(line);
        const recordTime = Date.parse(record?.at);
        expired = Number.isFinite(recordTime) && recordTime < cutoff;
      } catch {
        // Keep malformed lines for inspection rather than discarding evidence.
      }
      if (expired) changed = true;
      else retainedLines.push(line);
    }
    if (!changed) continue;
    if (retainedLines.length === 0) {
      await unlink(filePath);
      continue;
    }

    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${retainedLines.join("\n")}\n`, {
      encoding: "utf8",
      flag: "w",
      mode: 0o600,
    });
    await rename(temporaryPath, filePath);
  }
}
