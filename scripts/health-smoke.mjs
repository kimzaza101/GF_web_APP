import assert from "node:assert/strict";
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

// The API needs the System Postgres; CI has none, so the smoke runs locally only.
if (!process.env.DATABASE_URL) {
  process.stdout.write("Health smoke skipped: DATABASE_URL is not set.\n");
  process.exit(0);
}

const port = await getFreePort();
const apiEnvironment = {
  ...process.env,
  NODE_ENV: "test",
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
    "GET /health and /ready returned valid responses; Postgres readiness passed.\n",
  );
} finally {
  api.kill();
}
