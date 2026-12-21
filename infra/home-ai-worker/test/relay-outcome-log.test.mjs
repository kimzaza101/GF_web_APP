import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { createRelayOutcomeLogger } from "../src/relay-outcome-log.mjs";

const cacheRoot = path.resolve(process.cwd(), ".cache");

async function makeTestDirectory() {
  await mkdir(cacheRoot, { recursive: true });
  return mkdtemp(path.join(cacheRoot, "relay-outcome-log-test-"));
}

async function removeTestDirectory(directory) {
  const resolved = path.resolve(directory);
  assert.ok(resolved.startsWith(`${cacheRoot}${path.sep}`));
  await rm(resolved, { recursive: true, force: true });
}

test("persists only sanitized relay outcome metadata with a request fingerprint", async () => {
  const directory = await makeTestDirectory();
  try {
    const stdoutEvents = [];
    const requestId = "00000000-0000-4000-8000-000000000004";
    const log = createRelayOutcomeLogger({
      directory,
      consoleWrite: (event) => stdoutEvents.push(event),
      now: () => Date.parse("2026-10-14T03:47:00.000Z"),
    });
    await log({
      event: "relay_job_finished",
      requestId,
      status: "succeeded",
      errorCode: null,
      systemHttpStatus: 200,
      ownerId: "private-owner-id",
      deviceId: "private-device-id",
      message: "private prompt text",
      authorization: "private bearer token",
    });

    const files = await readdir(directory);
    assert.deepEqual(files, ["relay-outcomes-2026-10-14.jsonl"]);
    const [record] = (await readFile(path.join(directory, files[0]), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(record, {
      event: "relay_job_finished",
      at: "2026-10-14T03:47:00.000Z",
      status: "succeeded",
      errorCode: null,
      systemHttpStatus: 200,
      requestFingerprint: createHash("sha256")
        .update(requestId, "utf8")
        .digest("hex"),
    });
    const persisted = JSON.stringify(record);
    for (const privateValue of [
      requestId,
      "private-owner-id",
      "private-device-id",
      "private prompt text",
      "private bearer token",
    ]) {
      assert.equal(persisted.includes(privateValue), false);
    }
    assert.equal(stdoutEvents.length, 1);
  } finally {
    await removeTestDirectory(directory);
  }
});

test("persists only bounded cancellation acknowledgement and a hashed run correlation", async () => {
  const directory = await makeTestDirectory();
  try {
    const log = createRelayOutcomeLogger({
      directory,
      consoleWrite() {},
      now: () => Date.parse("2026-10-14T03:47:00.000Z"),
    });
    const fingerprint = "a".repeat(64);
    for (const value of [true, false]) {
      await log({
        event: "relay_job_finished",
        status: "succeeded",
        systemHttpStatus: 201,
        systemOperation: "run_cancel",
        runFingerprint: fingerprint,
        cancellationAcknowledged: value,
      });
    }
    await log({
      event: "relay_job_finished",
      status: "succeeded",
      systemHttpStatus: 403,
      systemOperation: "run_cancel",
      runFingerprint: "private-run-id",
      cancellationAcknowledged: true,
    });
    const text = await readFile(
      path.join(directory, "relay-outcomes-2026-10-14.jsonl"),
      "utf8",
    );
    const records = text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      records.map((record) => record.cancellationAcknowledged),
      [true, false, null],
    );
    assert.equal(records[0].runFingerprint, fingerprint);
    assert.equal(records[1].runFingerprint, fingerprint);
    assert.equal("runFingerprint" in records[2], false);
    assert.equal(text.includes("private-run-id"), false);
  } finally {
    await removeTestDirectory(directory);
  }
});

test("prunes only relay events older than 30 days and preserves unrelated files", async () => {
  const directory = await makeTestDirectory();
  try {
    const nowMs = Date.parse("2026-10-14T03:47:00.000Z");
    const cutoff = nowMs - 30 * 24 * 60 * 60 * 1000;
    const boundaryPath = path.join(
      directory,
      "relay-outcomes-2026-09-14.jsonl",
    );
    const stalePath = path.join(directory, "relay-outcomes-2026-09-13.jsonl");
    const unrelatedPath = path.join(directory, "keep-this.jsonl");
    await writeFile(
      boundaryPath,
      [
        JSON.stringify({ at: new Date(cutoff - 1).toISOString(), old: true }),
        JSON.stringify({ at: new Date(cutoff + 1).toISOString(), keep: true }),
      ].join("\n") + "\n",
    );
    await writeFile(
      stalePath,
      `${JSON.stringify({ at: "2026-09-13T23:59:59.000Z" })}\n`,
    );
    await writeFile(unrelatedPath, "unrelated\n");

    const log = createRelayOutcomeLogger({
      directory,
      consoleWrite() {},
      now: () => nowMs,
    });
    await log({
      event: "relay_worker_error",
      code: "system_unavailable",
    });

    await assert.rejects(readFile(stalePath, "utf8"), { code: "ENOENT" });
    const retainedBoundary = (await readFile(boundaryPath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(retainedBoundary, [
      { at: new Date(cutoff + 1).toISOString(), keep: true },
    ]);
    assert.equal(await readFile(unrelatedPath, "utf8"), "unrelated\n");
    const currentLog = await readFile(
      path.join(directory, "relay-outcomes-2026-10-14.jsonl"),
      "utf8",
    );
    assert.deepEqual(JSON.parse(currentLog), {
      event: "relay_worker_error",
      at: "2026-10-14T03:47:00.000Z",
      code: "system_unavailable",
    });
  } finally {
    await removeTestDirectory(directory);
  }
});

test("a local log write failure is reported without throwing into the worker", async () => {
  const parent = await makeTestDirectory();
  try {
    const blockedPath = path.join(parent, "not-a-directory");
    await writeFile(blockedPath, "block mkdir");
    const stdoutEvents = [];
    const log = createRelayOutcomeLogger({
      directory: blockedPath,
      consoleWrite: (event) => stdoutEvents.push(event),
      now: () => Date.parse("2026-10-14T03:47:00.000Z"),
    });

    await assert.doesNotReject(
      log({ event: "relay_worker_error", code: "worker_error" }),
    );
    assert.deepEqual(stdoutEvents, [
      { event: "relay_worker_error", code: "worker_error" },
      {
        event: "relay_outcome_log_failed",
        code: "local_log_write_failed",
      },
    ]);
  } finally {
    await removeTestDirectory(parent);
  }
});
