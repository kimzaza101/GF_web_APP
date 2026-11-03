import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const windows = process.platform === "win32";
const cliScript = windows
  ? path.join(process.env.APPDATA, "npm/node_modules/supabase/dist/supabase.js")
  : undefined;
function command(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 600_000,
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });
}
function cli(args) {
  return windows
    ? command(process.execPath, [cliScript, ...args])
    : command("supabase", args);
}
const wsl = (value) =>
  value
    .replace(/^([a-zA-Z]):/u, (_, drive) => `/mnt/${drive.toLowerCase()}`)
    .replaceAll("\\", "/");
const linuxNode =
  process.env.BACKUP_LINUX_NODE || "/mnt/d/GF_web_APP/.cache/m8-tools/node";
try {
  command("docker", ["info", "--format", "{{.ServerVersion}}"]);
  cli(["--version"]);
  if (windows)
    command("wsl.exe", ["-d", "Ubuntu", "--", linuxNode, "--version"]);
  else
    for (const cmd of ["age", "rclone", "pg_dump", "bash"])
      command(cmd, ["--version"]);
} catch {
  console.log(
    "SKIP: Docker, local Supabase CLI and Linux Node 24/age/rclone/PostgreSQL 17 are required (see runbook).",
  );
  process.exit(0);
}
const cache = path.resolve(
  process.env.BACKUP_TEST_CACHE_DIR ||
    (windows ? "D:/GF_web_APP/.cache" : path.join(repo, ".cache")),
);
fs.mkdirSync(cache, { recursive: true });
const scratch = fs.mkdtempSync(path.join(cache, "m8-integration-"));
if (!scratch.startsWith(cache + path.sep))
  throw new Error("Test path escaped the cache boundary.");
const project = `aria-backup-${randomBytes(6).toString("hex")}`;
const stack = path.join(scratch, "stack");
const configFile = path.join(scratch, "test-env.json");
const toolsEnv = {};
const toolPath = (value) => (windows ? wsl(value) : value);
const backupDir = path.join(repo, "infra/backup");
const localConfig = path.join(scratch, "rclone.conf");
let started = false;
let failure;
function tool(cmd, args) {
  fs.writeFileSync(configFile, JSON.stringify(toolsEnv), { mode: 0o600 });
  if (windows)
    return command(
      "wsl.exe",
      [
        "-d",
        "Ubuntu",
        "--cd",
        wsl(scratch),
        "--",
        linuxNode,
        wsl(path.join(backupDir, "tests/linux-command.mjs")),
        wsl(configFile),
        cmd,
        ...args,
      ],
      { cwd: scratch },
    );
  return command(cmd, args, {
    cwd: scratch,
    env: { ...process.env, ...toolsEnv },
  });
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
function sql(text) {
  return command(
    "docker",
    [
      "exec",
      "--interactive",
      `supabase_db_${project}`,
      "psql",
      "-XqAt",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: text },
  );
}
try {
  const apiPort = await freePort();
  const dbPort = await freePort();
  const shadowPort = await freePort();
  const supabase = path.join(stack, "supabase");
  fs.mkdirSync(path.join(supabase, "migrations"), { recursive: true });
  fs.writeFileSync(
    path.join(supabase, "config.toml"),
    `project_id = "${project}"
[api]
port = ${apiPort}
[db]
port = ${dbPort}
shadow_port = ${shadowPort}
major_version = 17
[db.seed]
enabled = false
[realtime]
enabled = false
[studio]
enabled = false
[local_smtp]
enabled = false
[storage]
enabled = true
[auth]
enabled = true
site_url = "http://127.0.0.1:3000"
[edge_runtime]
enabled = false
[analytics]
enabled = false
`,
  );
  for (const migration of [
    "20261007073259_p02_profiles_auth.sql",
    "20261007084500_p03_tasks.sql",
    "20261007091006_p03_concurrency_idempotency_pagination.sql",
    "20261007114200_p04_calendar_notes.sql",
    "20261102090000_m2_cloud_data_model.sql",
  ]) {
    fs.copyFileSync(
      path.join(repo, "infra/supabase/migrations", migration),
      path.join(supabase, "migrations", migration),
    );
  }
  console.log(
    "Starting an isolated local Supabase project (shared projects are untouched).",
  );
  started = true;
  cli([
    "start",
    "--workdir",
    stack,
    "--exclude",
    "studio,meta,realtime,edge-runtime,analytics,inbucket,imgproxy,vector",
    "--yes",
  ]);
  const status = JSON.parse(
    cli(["status", "--workdir", stack, "--output", "json"]),
  );
  const sourceUrl = status.API_URL || status.api_url;
  const sourceDb = status.DB_URL || status.db_url;
  const secret = status.SERVICE_ROLE_KEY || status.service_role_key;
  assert.ok(
    sourceUrl && sourceDb && secret,
    "Local Supabase status must expose API_URL, DB_URL and SERVICE_ROLE_KEY.",
  );
  const backupPassword = randomBytes(24).toString("hex");
  sql(`CREATE ROLE backup_reader LOGIN PASSWORD '${backupPassword}' BYPASSRLS;
GRANT pg_read_all_data TO backup_reader;
ALTER ROLE backup_reader SET default_transaction_read_only = on;
BEGIN; SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,aud,role,email) VALUES ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','m8-fixture@example.invalid');
INSERT INTO public.notes(id,user_id,title,content) VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','backup fixture','synthetic data');
COMMIT;`);
  const dbUrl = new URL(sourceDb);
  dbUrl.username = "backup_reader";
  dbUrl.password = backupPassword;
  dbUrl.search = "?sslmode=disable";
  fs.writeFileSync(localConfig, "[m8local]\ntype = local\n");
  const identity = path.join(scratch, "throwaway-age-identity");
  Object.assign(toolsEnv, {
    // Only synthetic fixtures enter this child environment, even on a CI runner.
    GITHUB_ACTIONS: "false",
    ALLOW_LOCAL_BACKUP_TEST: "true",
    BACKUP_DATABASE_URL: dbUrl.href,
    SUPABASE_URL: sourceUrl,
    SUPABASE_SECRET_KEY: secret,
    RCLONE_CONFIG: toolPath(localConfig),
    RCLONE_REMOTE: "m8local:",
    BACKUP_ROOT: "remote",
    BACKUP_STATE_DIR: toolPath(path.join(scratch, "state")),
    BACKUP_INDEX_KEY: randomBytes(32).toString("hex"),
    BACKUP_RESULT_FILE: toolPath(path.join(scratch, "result.json")),
  });
  tool("age-keygen", ["-o", toolPath(identity)]);
  toolsEnv.AGE_RECIPIENT = tool("age-keygen", [
    "-y",
    toolPath(identity),
  ]).trim();
  const headers = {
    apikey: secret,
    Authorization: `Bearer ${secret}`,
    "Content-Type": "text/plain",
    "x-upsert": "true",
  };
  const firstName = "10000000-0000-4000-8000-000000000001/one space.txt";
  const secondName = "10000000-0000-4000-8000-000000000001/unchanged.txt";
  async function upload(name, bytes) {
    const url = `${sourceUrl}/storage/v1/object/local-files/${name.split("/").map(encodeURIComponent).join("/")}`;
    const response = await fetch(url, { method: "POST", headers, body: bytes });
    if (!response.ok) {
      fs.writeFileSync(
        path.join(scratch, "storage-upload.error.json"),
        await response.text(),
      );
      throw new Error(`Local Storage upload returned HTTP ${response.status}.`);
    }
    await response.body.cancel();
  }
  await upload(firstName, "first-version");
  await upload(secondName, "never-changed");
  function backupRun() {
    tool("bash", [toolPath(path.join(backupDir, "backup.sh"))]);
    return JSON.parse(fs.readFileSync(path.join(scratch, "result.json")));
  }
  const full = backupRun();
  assert.equal(full.downloaded_objects, 2);
  console.log(
    "PASS: full Postgres/Storage backup, age encryption and verified local-remote upload.",
  );
  const unchanged = backupRun();
  assert.equal(unchanged.downloaded_objects, 0);
  assert.equal(unchanged.downloaded_bytes, 0);
  console.log("PASS: second run downloads zero Storage objects/bytes.");
  await upload(firstName, "second-version");
  const changed = backupRun();
  assert.equal(changed.downloaded_objects, 1);
  console.log(
    "PASS: changing one Storage object downloads exactly one object.",
  );
  // Real new nightly sets exercise GC of superseded object versions, not fake
  // marker files that could hide broken dependencies between incremental sets.
  for (let i = 0; i < 12; i += 1)
    assert.equal(backupRun().downloaded_objects, 0);
  const setsDirectory = path.join(scratch, "remote/sets");
  const completed = fs
    .readdirSync(setsDirectory)
    .filter((name) => name.endsWith(".complete.json"));
  assert.equal(completed.length, 14);
  assert.equal(
    fs.readdirSync(path.join(scratch, "remote/objects")).length,
    3,
    "version one remains referenced by the second retained set",
  );
  backupRun();
  assert.equal(
    fs.readdirSync(path.join(scratch, "remote/objects")).length,
    2,
    "expired object version must be pruned only once no retained set needs it",
  );
  console.log(
    "PASS: retention keeps exactly 14 sets and preserves/collects shared object versions correctly.",
  );
  const beforeFailure = fs.readdirSync(setsDirectory).sort();
  const validRecipient = toolsEnv.AGE_RECIPIENT;
  toolsEnv.AGE_RECIPIENT = "invalid";
  assert.throws(() => backupRun());
  toolsEnv.AGE_RECIPIENT = validRecipient;
  assert.deepEqual(fs.readdirSync(setsDirectory).sort(), beforeFailure);
  console.log(
    "PASS: failed encryption/recipient change cannot prune verified sets.",
  );
  const validIndexKey = toolsEnv.BACKUP_INDEX_KEY;
  toolsEnv.BACKUP_INDEX_KEY = randomBytes(32).toString("hex");
  assert.throws(() => backupRun());
  toolsEnv.BACKUP_INDEX_KEY = validIndexKey;
  assert.deepEqual(fs.readdirSync(setsDirectory).sort(), beforeFailure);
  console.log(
    "PASS: unauthenticated previous index fails closed before deletion.",
  );
  const newestMarker = beforeFailure
    .filter((name) => name.endsWith(".complete.json"))
    .sort()
    .at(-1);
  const newestIndex = path.join(
    setsDirectory,
    newestMarker.replace(/\.complete\.json$/u, ".index.enc"),
  );
  const validIndex = fs.readFileSync(newestIndex);
  fs.appendFileSync(newestIndex, "corrupt");
  assert.throws(() => backupRun());
  fs.writeFileSync(newestIndex, validIndex);
  assert.deepEqual(fs.readdirSync(setsDirectory).sort(), beforeFailure);
  console.log(
    "PASS: corrupted remote index hash fails closed without pruning.",
  );
  assert.throws(() =>
    tool("bash", [toolPath(path.join(backupDir, "archive.sh"))]),
  );
  assert.throws(() =>
    tool("bash", [toolPath(path.join(backupDir, "archive-restore.sh"))]),
  );
  console.log(
    "PASS: manual archive/restore reject missing explicit confirmation.",
  );
  sql("DELETE FROM public.notes;");
  await upload(firstName, "changed-after-backup");
  const dockerExe = windows
    ? command("where.exe", ["docker"])
        .trim()
        .split(/\r?\n/u)
        .find((file) => file.toLowerCase().endsWith(".exe"))
    : "docker";
  Object.assign(toolsEnv, {
    AGE_IDENTITY_FILE: toolPath(identity),
    RESTORE_CONFIRM: "RESTORE-LOCAL",
    RESTORE_DATABASE_URL: `${sourceDb}${sourceDb.includes("?") ? "&" : "?"}sslmode=disable`,
    RESTORE_SUPABASE_URL: sourceUrl,
    RESTORE_SUPABASE_SECRET_KEY: secret,
    RESTORE_DB_CONTAINER: `supabase_db_${project}`,
    DOCKER_COMMAND: windows ? wsl(dockerExe) : dockerExe,
  });
  // Recovery must remain possible using the offline age identity alone.
  delete toolsEnv.BACKUP_INDEX_KEY;
  const result = tool("bash", [
    toolPath(path.join(backupDir, "restore-drill.sh")),
  ]);
  assert.equal(JSON.parse(result.trim()).object_hashes_match, true);
  assert.equal(sql("SELECT count(*) FROM public.notes;").trim(), "1");
  console.log(
    "PASS: local-only restore drill restores table counts and every Storage object hash.",
  );
} catch (error) {
  failure = error;
  // All fixtures are synthetic. Keep diagnostics in the private D: scratch only;
  // the terminal gets no SQL rows, keys, object names or command/environment dump.
  fs.writeFileSync(
    path.join(scratch, "failure.log"),
    String(error.stderr || error.stack || error),
  );
  console.error(
    `FAIL: ${error.message?.split("\n")[0] || "integration check failed"}`,
  );
} finally {
  if (started) {
    try {
      cli(["stop", "--workdir", stack, "--no-backup", "--yes"]);
    } catch {
      failure ||= new Error("Isolated local Supabase cleanup failed.");
    }
  }
  if (!failure) {
    const resolved = fs.realpathSync(scratch);
    if (!resolved.startsWith(fs.realpathSync(cache) + path.sep))
      throw new Error("Cleanup path escaped the test cache.");
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
if (failure) {
  console.error(
    `Private test diagnostics retained under ${scratch}; no cloud resource was used.`,
  );
  process.exitCode = 1;
} else
  console.log(
    "All local integration checks passed; only disposable local resources were used.",
  );
