import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const { ApiHealthResponseSchema } =
  await import("../packages/contracts/dist/index.js");

async function getFreePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}

const port = await getFreePort();
const testDatabaseDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDatabaseDirectory, { recursive: true });
const testDatabasePath = path.join(
  testDatabaseDirectory,
  `health-ready-smoke-${process.pid}-${crypto.randomUUID()}.db`,
);
const apiEnvironment = {
  ...process.env,
  NODE_ENV: "test",
  LOCAL_DB_PATH: testDatabasePath,
  PORT: String(port),
  ALLOWED_ORIGINS: "http://127.0.0.1:4200",
};
delete apiEnvironment.HOST;
const api = spawn(process.execPath, ["apps/api/dist/main.js"], {
  cwd: process.cwd(),
  env: apiEnvironment,
  stdio: ["ignore", "pipe", "pipe"],
});
let childOutput = "";
for (const stream of [api.stdout, api.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    childOutput = `${childOutput}${chunk}`.slice(-4000);
  });
}

try {
  let response;
  let lastError;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (api.exitCode !== null) {
      throw new Error(
        `API exited before health check (code ${api.exitCode}). ${childOutput}`,
      );
    }
    try {
      response = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(500),
      });
      break;
    } catch (error) {
      lastError = error;
      await delay(200);
    }
  }
  if (!response) {
    const cause = lastError?.cause ?? lastError;
    throw new Error(
      `API health endpoint on port ${port} did not start: ${String(cause)}. ${childOutput}`,
    );
  }
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(ApiHealthResponseSchema.safeParse(payload).success, true);

  const readiness = await fetch(`http://127.0.0.1:${port}/ready`, {
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(readiness.status, 200);
  const readinessPayload = await readiness.json();
  const { ApiReadinessResponseSchema } =
    await import("../packages/contracts/dist/index.js");
  assert.equal(
    ApiReadinessResponseSchema.safeParse(readinessPayload).success,
    true,
  );
  process.stdout.write(
    "GET /health and /ready returned valid responses; local SQLite readiness passed.\n",
  );
} finally {
  api.kill();
}
