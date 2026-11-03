import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

// Packaging smoke only: isolated Postgres, minimal Auth/Storage catalogs, no
// real GoTrue/Storage/Gateway. Never reads DATABASE_URL or local runtime files.
const root = new URL("../", import.meta.url);
const image = process.argv[2] || "aria-system-api:m7";
const databaseImage =
  process.argv[3] || "public.ecr.aws/supabase/postgres:17.11.0.003";
const prefix = `aria-m5-smoke-${randomBytes(6).toString("hex")}`;
const database = `${prefix}-db`;
const api = `${prefix}-api`;
const network = `${prefix}-net`;
const postgresPassword = randomBytes(32).toString("hex");
const maintenanceToken = randomBytes(32).toString("hex");
const gatewayToken = randomBytes(32).toString("hex");
const keys = generateKeyPairSync("ed25519");
const runtime = {
  PORT: "3781", // Override image default, as a host platform would.
  DATABASE_URL: `postgresql://postgres:${postgresPassword}@${database}:5432/postgres`,
  OWNER_USER_ID: randomUUID(),
  SUPABASE_URL: "https://container-smoke.invalid",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_container_smoke",
  ALLOWED_ORIGINS:
    "https://client-smoke.invalid,https://localhost,capacitor://localhost",
  REV4_GRANT_KEY_ID: "container-smoke-key",
  REV4_GRANT_PRIVATE_KEY_PEM_B64: Buffer.from(
    keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64"),
  REV4_GRANT_PUBLIC_KEY_PEM_B64: Buffer.from(
    keys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64"),
  MAINTENANCE_TOKEN: maintenanceToken,
  AI_GATEWAY_TOKEN: gatewayToken,
  GATEWAY_TOKEN: gatewayToken,
  SYSTEM_INTERNAL_TOKEN: randomBytes(32).toString("hex"),
  AI_PROVIDER: "openai_compat",
  AI_API_BASE_URL: "https://provider-smoke.invalid/v1",
  AI_API_KEY: "container-smoke-no-external-requests",
  AI_ROUTER_MODEL: "smoke-router",
  AI_PLANNER_MODEL: "smoke-planner",
  AI_PERSONA_MODEL: "smoke-persona",
  AI_DEEP_MODEL: "smoke-deep",
  AI_EMBEDDING_MODEL: "smoke-embedding",
};
const created = new Set();

function docker(args, { input, env = {}, timeout = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      cwd: root,
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
      else
        reject(
          new Error(`docker ${args[0]} failed (${code}): ${stderr || stdout}`),
        );
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function waitFor(label, probe, checkAlive = async () => {}) {
  const deadline = Date.now() + 90_000;
  let lastError;
  while (Date.now() < deadline) {
    await checkAlive();
    try {
      return await probe();
    } catch (error) {
      lastError = error;
      await delay(500);
    }
  }
  throw new Error(`${label} did not become ready: ${lastError?.message}`);
}

async function startApi(token) {
  await docker(
    [
      "run",
      "--detach",
      "--name",
      api,
      "--init",
      "--network",
      network,
      "--publish",
      "127.0.0.1::3781",
      // Deliberately publish 3002 to prove the loopback listener stays private
      // even if a host accidentally adds a mapping. Production does not map it.
      "--publish",
      "127.0.0.1::3002",
      ...Object.keys(runtime).flatMap((name) => ["--env", name]),
      image,
    ],
    { env: { ...runtime, MAINTENANCE_TOKEN: token } },
  );
  created.add(api);
  const { stdout } = await docker(["port", api, "3781/tcp"]);
  const url = `http://${stdout}`;
  await waitFor(
    "API",
    async () => {
      const response = await fetch(`${url}/ready`, {
        signal: AbortSignal.timeout(2000),
      });
      assert.equal(response.status, 200);
    },
    async () => {
      const state = await docker([
        "inspect",
        "--format",
        "{{.State.Running}}",
        api,
      ]);
      if (state.stdout !== "true") {
        const logs = await docker(["logs", "--tail", "35", api]);
        throw new Error(`API container exited: ${logs.stdout} ${logs.stderr}`);
      }
    },
  );
  return url;
}

async function memorySnapshot(stage) {
  const code = `
    const fs = require('node:fs');
    const processes = [];
    for (const pid of fs.readdirSync('/proc').filter(p => /^\\d+$/.test(p))) {
      if (Number(pid) === process.pid) continue;
      try {
        const args = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\\0');
        const rss = Number(fs.readFileSync('/proc/' + pid + '/status', 'utf8').match(/VmRSS:\\s+(\\d+)/)?.[1] || 0);
        if (!rss) continue;
        const isNode = args[0].split('/').pop() === 'node';
        const role = !isNode ? 'init' : args.includes('apps/api/dist/main.js') ? 'api'
          : args.includes('infra/home-ai-gateway/src/server.mjs') ? 'gateway'
          : args.includes('infra/system-api/start.mjs') ? 'launcher' : 'init';
        const env = fs.readFileSync('/proc/' + pid + '/environ', 'utf8').split('\\0');
        const setting = name => env.find(value => value.startsWith(name + '='))?.slice(name.length + 1);
        processes.push({pid: Number(pid), role, rssMiB: rss / 1024,
          host: setting('HOST'), port: setting('PORT'),
          systemBaseUrl: role === 'gateway' ? setting('SYSTEM_BASE_URL') : undefined,
          hasApiSecrets: role === 'gateway' ? ['DATABASE_URL', 'SUPABASE_SECRET_KEY', 'MAINTENANCE_TOKEN', 'REV4_GRANT_PRIVATE_KEY_PEM_B64'].some(name => setting(name) !== undefined) : undefined,
          hasProviderKey: role === 'api' ? setting('AI_API_KEY') !== undefined : undefined,
          gatewayUrl: role === 'api' ? setting('AI_GATEWAY_URL') : undefined});
      } catch { /* process finished during snapshot */ }
    }
    console.log(JSON.stringify({processes, totalRssMiB: processes.reduce((sum, p) => sum + p.rssMiB, 0)}));
  `;
  const snapshot = JSON.parse(
    (await docker(["exec", api, "node", "-e", code])).stdout,
  );
  for (const role of ["api", "gateway", "launcher"]) {
    assert.equal(snapshot.processes.filter((p) => p.role === role).length, 1);
  }
  const gateway = snapshot.processes.find((p) => p.role === "gateway");
  assert.equal(gateway.host, "127.0.0.1");
  assert.equal(gateway.port, "3002");
  assert.equal(gateway.systemBaseUrl, "http://127.0.0.1:3781");
  assert.equal(gateway.hasApiSecrets, false);
  const system = snapshot.processes.find((p) => p.role === "api");
  assert.equal(system.host, "0.0.0.0");
  assert.equal(system.port, "3781");
  assert.equal(system.gatewayUrl, "http://127.0.0.1:3002");
  assert.equal(system.hasProviderKey, false);
  console.log(`MEMORY ${JSON.stringify({ stage, ...snapshot })}`);
  assert.ok(
    snapshot.totalRssMiB <= 512,
    `RSS exceeds 512 MiB: ${snapshot.totalRssMiB}`,
  );
  return snapshot;
}

try {
  const uid = await docker([
    "run",
    "--rm",
    "--entrypoint",
    "node",
    image,
    "-e",
    "console.log(process.getuid())",
  ]);
  assert.equal(uid.stdout, "1000");
  await docker([
    "run",
    "--rm",
    "--entrypoint",
    "/usr/bin/pdftotext",
    image,
    "-v",
  ]);
  await assert.rejects(
    docker([
      "run",
      "--rm",
      "--entrypoint",
      "node",
      image,
      "apps/api/dist/main.js",
    ]),
    /Set REV4_GRANT_KEY_ID/,
    "Linux production startup must reject absent grant keys",
  );
  console.log(
    "PASS: non-root runtime, pdftotext, missing-key startup rejection",
  );
  await assert.rejects(
    docker(
      [
        "run",
        "--rm",
        ...Object.keys(runtime).flatMap((name) => ["--env", name]),
        image,
      ],
      {
        env: { ...runtime, GATEWAY_TOKEN: "mismatched-" + gatewayToken },
      },
    ),
    /AI_GATEWAY_TOKEN and GATEWAY_TOKEN must match/,
  );

  await docker(["network", "create", network]);
  created.add(network);
  await docker(
    [
      "run",
      "--detach",
      "--name",
      database,
      "--network",
      network,
      "--tmpfs",
      "/var/lib/postgresql/data",
      "--env",
      "POSTGRES_PASSWORD",
      databaseImage,
    ],
    { env: { POSTGRES_PASSWORD: postgresPassword } },
  );
  created.add(database);
  // Initialization first uses a socket-only server which is then restarted.
  // Wait for TCP so migrations cannot race that initialization shutdown.
  await waitFor("Postgres", () =>
    docker([
      "exec",
      database,
      "pg_isready",
      "-h",
      "127.0.0.1",
      "-U",
      "postgres",
    ]),
  );

  // Minimal stand-ins only so the real business/M2 migrations can be applied.
  const bootstrap = `
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','supabase_auth_admin'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', r);
    END IF;
  END LOOP;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}'::jsonb
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY, name text, public boolean, file_size_limit bigint
);
CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY, bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$ SELECT p[1:cardinality(p)-1] FROM (SELECT string_to_array(name, '/') p) s $$;
`;
  const migrations = [
    "20261007073259_p02_profiles_auth.sql",
    "20261007084500_p03_tasks.sql",
    "20261007091006_p03_concurrency_idempotency_pagination.sql",
    "20261007114200_p04_calendar_notes.sql",
    "20261102090000_m2_cloud_data_model.sql",
  ];
  const sql = [bootstrap];
  for (const migration of migrations) {
    sql.push(
      await readFile(
        new URL(`infra/supabase/migrations/${migration}`, root),
        "utf8",
      ),
    );
  }
  // Supabase's postgres login is deliberately not a superuser. The fixture's
  // admin owns the mocked Auth/Storage catalogs and grants runtime DB access.
  sql.push("GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres;");
  await docker(
    [
      "exec",
      "--interactive",
      database,
      "psql",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sql.join("\n") },
  );

  const url = await startApi(maintenanceToken);
  await memorySnapshot("after-startup");
  const request = (route, options = {}) =>
    fetch(`${url}${route}`, { ...options, signal: AbortSignal.timeout(5000) });
  const health = await request("/health", {
    headers: { Origin: "https://client-smoke.invalid" },
  });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ok");
  // Authenticated pure-router no-op; no external AI request or billable call.
  await docker([
    "exec",
    api,
    "node",
    "-e",
    `
    fetch('http://127.0.0.1:3002/v1/router/intent', {
      method: 'POST', headers: {'Content-Type':'application/json', Authorization: 'Bearer ' + process.env.GATEWAY_TOKEN},
      body: JSON.stringify({message: ''}), signal: AbortSignal.timeout(3000)
    }).then(async r => {if (r.status !== 200) throw new Error('Gateway no-op failed: ' + r.status); await r.json();}).catch(e => {console.error(e.message); process.exit(1)});
  `,
  ]);
  const measured = await memorySnapshot("after-health-and-authenticated-no-op");
  assert.equal(
    health.headers.get("access-control-allow-origin"),
    "https://client-smoke.invalid",
  );
  const disallowed = await request("/health", {
    headers: { Origin: "https://disallowed.invalid" },
  });
  assert.equal(disallowed.headers.get("access-control-allow-origin"), null);
  assert.equal((await request("/conversations")).status, 401);
  assert.equal(
    (await request("/tasks")).status,
    404,
    "legacy Supabase routes stay off in local mode",
  );
  const gatewayMapping = (await docker(["port", api, "3002/tcp"])).stdout;
  await assert.rejects(
    fetch(`http://${gatewayMapping}/health`, {
      signal: AbortSignal.timeout(2000),
    }),
  );
  await docker([
    "run",
    "--rm",
    "--network",
    network,
    "--entrypoint",
    "node",
    image,
    "-e",
    `
    fetch('http://${api}:3002/health', {signal: AbortSignal.timeout(2000)}).then(() => process.exit(1)).catch(() => process.exit(0));
  `,
  ]);
  console.log(
    "PASS: Gateway unreachable through host port mapping and from a peer container",
  );

  const post = (token) =>
    request("/internal/maintenance", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  assert.equal((await post()).status, 401);
  assert.equal((await post("wrong-token")).status, 401);
  const cleanup = await post(maintenanceToken);
  assert.equal(cleanup.status, 200);
  const counts = await cleanup.json();
  assert.equal(typeof counts.memory.purgedProjectFacts, "number");
  assert.equal(typeof counts.runArtifacts.runEvents, "number");
  assert.equal(typeof counts.fileUploads, "number");

  const config = JSON.parse(
    (
      await docker([
        "inspect",
        "--format",
        "{{json .Config.Healthcheck.Test}}",
        api,
      ])
    ).stdout,
  );
  assert.equal(config[0], "CMD");
  await docker(["exec", api, ...config.slice(1)]);
  console.log(
    "PASS: overridden PORT, liveness, Postgres readiness, CORS, owner auth boundary, maintenance token and counts, Docker health command",
  );

  const gatewayPid = measured.processes.find((p) => p.role === "gateway").pid;
  await docker([
    "exec",
    api,
    "node",
    "-e",
    `process.kill(${gatewayPid}, 'SIGTERM')`,
  ]);
  assert.equal(
    (await docker(["wait", api])).stdout,
    "1",
    "Gateway exit must stop the container with failure",
  );
  await docker(["rm", api]);
  created.delete(api);
  const disabledUrl = await startApi("too-short");
  const disabled = await fetch(`${disabledUrl}/internal/maintenance`, {
    method: "POST",
    headers: { Authorization: "Bearer too-short" },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(disabled.status, 404);
  console.log("PASS: short maintenance token hides endpoint with 404");
  await docker(["stop", "--time", "15", api]);
  assert.equal(
    (await docker(["wait", api])).stdout,
    "0",
    "SIGTERM must shut down both children cleanly",
  );
  await docker(["rm", api]);
  created.delete(api);
  await startApi(maintenanceToken);
  const finalSnapshot = await memorySnapshot("before-api-exit-check");
  const apiPid = finalSnapshot.processes.find((p) => p.role === "api").pid;
  await docker([
    "exec",
    api,
    "node",
    "-e",
    `process.kill(${apiPid}, 'SIGTERM')`,
  ]);
  assert.equal(
    (await docker(["wait", api])).stdout,
    "1",
    "API exit must stop the container with failure",
  );
  console.log(
    "PASS: either child exit stops the container; platform SIGTERM forwards to both children",
  );
} finally {
  const cleanupErrors = [];
  for (const name of [api, database]) {
    if (created.has(name)) {
      await docker(["rm", "--force", "--volumes", name]).catch((error) =>
        cleanupErrors.push(error.message),
      );
    }
  }
  if (created.has(network)) {
    await docker(["network", "rm", network]).catch((error) =>
      cleanupErrors.push(error.message),
    );
  }
  if (cleanupErrors.length)
    throw new Error(`Smoke cleanup failed: ${cleanupErrors.join("; ")}`);
}
