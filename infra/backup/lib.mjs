import { execFileSync, spawn } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

export const setPattern = /^backup-\d{8}T\d{9}Z-[a-f0-9-]{36}$/u;
export const blobPattern = /^objects\/[a-f0-9-]{36}\.age$/u;
export const schemas = [
  "public",
  "app_private",
  "ai_worker_private",
  "auth",
  "storage",
];
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function json(bytes, label = "JSON document") {
  try {
    return JSON.parse(bytes);
  } catch {
    throw new Error(`Invalid ${label}; content withheld.`);
  }
}
export function fileSha(file) {
  const hash = createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let count;
    while ((count = fs.readSync(fd, buffer)) > 0)
      hash.update(buffer.subarray(0, count));
    return hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}
export function required(name, env = process.env) {
  if (!env[name]) throw new Error(`Set ${name}.`);
  return env[name];
}
export function mask(value) {
  if (process.env.GITHUB_ACTIONS === "true" && value) {
    console.log(
      `::add-mask::${String(value).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`,
    );
  }
}
export function run(cmd, args, options = {}) {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      ...options,
    });
  } catch (error) {
    // Child errors can contain SQL rows, Storage names, URLs or credentials.
    if (
      process.env.ALLOW_LOCAL_BACKUP_TEST === "true" &&
      process.env.BACKUP_TEST_DIAGNOSTICS
    ) {
      fs.appendFileSync(
        process.env.BACKUP_TEST_DIAGNOSTICS,
        `${path.basename(cmd)}\n${error.stderr || ""}\n`,
      );
    }
    throw new Error(
      `${path.basename(cmd)} failed; sensitive command output withheld.`,
    );
  }
}
export function dbEnvironment(url, { local = false } = {}) {
  const parsed = new URL(url);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.username ||
    !parsed.password ||
    !parsed.pathname.slice(1)
  ) {
    throw new Error("Use a Postgres URI with user, password and database.");
  }
  const sslmode = parsed.searchParams.get("sslmode") || "require";
  if (
    !local &&
    (!parsed.hostname.endsWith(".pooler.supabase.com") ||
      (parsed.port || "5432") !== "5432" ||
      !["require", "verify-full", "verify-ca"].includes(sslmode))
  ) {
    throw new Error(
      "Backup requires the Supabase Session pooler on port 5432 with TLS.",
    );
  }
  if (local && !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
    throw new Error("Local database URLs must use loopback.");
  }
  for (const key of parsed.searchParams.keys()) {
    if (!["sslmode", "sslrootcert", "connect_timeout"].includes(key))
      throw new Error("Unsupported database URL option.");
  }
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (
      name.startsWith("PG") ||
      ["DATABASE_URL", "BACKUP_DATABASE_URL", "RESTORE_DATABASE_URL"].includes(
        name,
      )
    )
      delete env[name];
  Object.assign(env, {
    PGHOST: parsed.hostname.replace(/^\[|\]$/gu, ""),
    PGPORT: parsed.port || "5432",
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
    PGSSLMODE: sslmode,
    PGCONNECT_TIMEOUT: parsed.searchParams.get("connect_timeout") || "15",
    PGAPPNAME: "aria-backup",
  });
  if (parsed.searchParams.has("sslrootcert"))
    env.PGSSLROOTCERT = parsed.searchParams.get("sslrootcert");
  for (const name of ["PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE"]) {
    if (/[\r\n\0]/u.test(env[name]))
      throw new Error("Invalid database URL field.");
    mask(env[name]);
  }
  return env;
}
export function query(env, sql, snapshot) {
  if (snapshot && !/^[a-fA-F0-9-]+$/u.test(snapshot))
    throw new Error("Invalid snapshot ID.");
  return run("psql", ["-XqAt", "--no-password", "-v", "ON_ERROR_STOP=1"], {
    env,
    input: `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n${snapshot ? `SET TRANSACTION SNAPSHOT '${snapshot}';\n` : ""}${sql}\nROLLBACK;\n`,
  }).trim();
}
export async function exportSnapshot(env) {
  const child = spawn(
    "psql",
    ["-XqAt", "--no-password", "-v", "ON_ERROR_STOP=1"],
    { env, stdio: ["pipe", "pipe", "pipe"] },
  );
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const exited = new Promise((resolve) => child.once("close", resolve));
  const snapshot = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Snapshot connection timed out."));
    }, 20_000);
    createInterface({ input: child.stdout }).once("line", (line) => {
      clearTimeout(timer);
      if (!/^[a-fA-F0-9-]+$/u.test(line)) {
        child.kill();
        reject(new Error("Snapshot export failed."));
      } else resolve(line);
    });
    child.once("error", () => {
      clearTimeout(timer);
      reject(new Error("Could not start snapshot connection."));
    });
    child.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("Snapshot connection closed."));
    });
    child.stdin.write(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();\n",
    );
  });
  return {
    snapshot,
    close: async () => {
      child.stdin.end("ROLLBACK;\n\\q\n");
      await exited;
    },
  };
}
export function tableCounts(env, snapshot) {
  const allow = schemas.map((s) => `'${s}'`).join(",");
  const parts = query(
    env,
    `SELECT format('SELECT %L AS name,count(*)::bigint AS count FROM %I.%I', schemaname||'.'||tablename,schemaname,tablename) FROM pg_tables WHERE schemaname IN (${allow}) ORDER BY schemaname,tablename;`,
    snapshot,
  );
  if (!parts) return {};
  return JSON.parse(
    query(
      env,
      `SELECT jsonb_object_agg(name,count) FROM (${parts.split("\n").join(" UNION ALL ")}) c;`,
      snapshot,
    ),
  );
}
export function indexKey(value) {
  // Pasted secrets often carry a trailing newline (clip.exe, editors).
  const hex = (value || "").trim();
  if (!/^[a-fA-F0-9]{64}$/u.test(hex))
    throw new Error(
      "BACKUP_INDEX_KEY must be 32 random bytes encoded as 64 hex characters.",
    );
  return Buffer.from(hex, "hex");
}
export function encryptIndex(doc, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", indexKey(value), iv);
  cipher.setAAD(Buffer.from("aria-backup-index-v2"));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(doc)),
    cipher.final(),
  ]);
  return Buffer.concat([
    Buffer.from("ARIAIDX2"),
    iv,
    cipher.getAuthTag(),
    encrypted,
  ]);
}
export function decryptIndex(bytes, value) {
  try {
    if (bytes.subarray(0, 8).toString() !== "ARIAIDX2") throw new Error();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      indexKey(value),
      bytes.subarray(8, 20),
    );
    decipher.setAAD(Buffer.from("aria-backup-index-v2"));
    decipher.setAuthTag(bytes.subarray(20, 36));
    const doc = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(36)), decipher.final()]),
    );
    validateManifest(doc);
    return doc;
  } catch {
    throw new Error(
      "Incremental index authentication failed; no pruning performed.",
    );
  }
}
export function validateManifest(doc) {
  if (
    doc?.format !== "aria-backup-v2" ||
    !Array.isArray(doc.objects) ||
    !setPattern.test(doc.id)
  )
    throw new Error("Invalid backup manifest.");
  const seen = new Set();
  for (const o of doc.objects) {
    if (
      !/^[a-f0-9-]{36}$/u.test(o.id) ||
      typeof o.name !== "string" ||
      seen.has(o.id) ||
      !blobPattern.test(o.blob) ||
      !/^[a-f0-9]{64}$/u.test(o.sha256) ||
      !/^[a-f0-9]{64}$/u.test(o.encrypted_sha256) ||
      !Number.isSafeInteger(o.size) ||
      o.size < 0
    )
      throw new Error("Invalid object manifest.");
    objectUrl("https://validation.invalid", o.name);
    seen.add(o.id);
  }
}
export function objectUrl(base, name, upload = false) {
  if (
    typeof name !== "string" ||
    !name ||
    name.includes("\0") ||
    name.split("/").some((part) => [".", "..", ""].includes(part))
  )
    throw new Error("Unsafe Storage object name.");
  return `${base}/storage/v1/object/${upload ? "" : "authenticated/"}local-files/${name.split("/").map(encodeURIComponent).join("/")}`;
}
export function fingerprint(o) {
  return sha(
    JSON.stringify([
      o.id,
      o.name,
      o.version ?? null,
      o.etag ?? null,
      o.updated_at ?? null,
      o.size,
    ]),
  );
}
export function bangkokDay(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  return ["year", "month", "day"]
    .map((name) => parts.find((p) => p.type === name).value)
    .join("-");
}
export function context({ db = false, storage = false, remote = true } = {}) {
  process.umask(0o077);
  const local = process.env.ALLOW_LOCAL_BACKUP_TEST === "true";
  if (
    process.env.GITHUB_ACTIONS === "true" &&
    (local || process.env.AGE_IDENTITY_FILE)
  )
    throw new Error("CI cannot use local-test mode or an age private key.");
  const state = path.resolve(
    process.env.BACKUP_STATE_DIR ||
      path.join(process.env.RUNNER_TEMP || process.cwd(), ".cache/aria-backup"),
  );
  fs.mkdirSync(state, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(state).isSymbolicLink())
    throw new Error("State directory cannot be a symlink.");
  const work = fs.mkdtempSync(path.join(state, "work-"));
  const ctx = {
    work,
    local,
    cleanup: () => fs.rmSync(work, { recursive: true, force: true }),
  };
  try {
    if (db) {
      ctx.db = dbEnvironment(required("BACKUP_DATABASE_URL"), { local });
      if (
        !/\s17\./u.test(run("pg_dump", ["--version"])) ||
        !/\s17\./u.test(run("psql", ["--version"]))
      )
        throw new Error("PostgreSQL client 17 is required.");
    }
    if (storage) {
      ctx.url = required("SUPABASE_URL").replace(/\/$/u, "");
      const parsed = new URL(ctx.url);
      if (
        parsed.username ||
        parsed.password ||
        parsed.pathname !== "/" ||
        (parsed.protocol !== "https:" &&
          !(
            local &&
            parsed.protocol === "http:" &&
            ["127.0.0.1", "localhost"].includes(parsed.hostname)
          ))
      )
        throw new Error("Storage needs HTTPS; test HTTP is loopback-only.");
      const key = required("SUPABASE_SECRET_KEY");
      if (/[\r\n]/u.test(key)) throw new Error("Invalid Storage credential.");
      mask(key);
      ctx.headers = path.join(work, "storage.headers");
      fs.writeFileSync(
        ctx.headers,
        `apikey: ${key}\n${key.startsWith("eyJ") ? `Authorization: Bearer ${key}\n` : ""}`,
      );
    }
    if (remote) {
      const name = required("RCLONE_REMOTE");
      const root = process.env.BACKUP_ROOT || "aria-backups-v2";
      if (!/^[a-zA-Z0-9_-]+:$/u.test(name) || !/^[a-zA-Z0-9_-]+$/u.test(root))
        throw new Error(
          "Use a named rclone remote and a single backup folder name.",
        );
      if (process.env.RCLONE_CONFIG_CONTENT) {
        mask(process.env.RCLONE_CONFIG_CONTENT);
        ctx.config = path.join(work, "rclone.conf");
        fs.writeFileSync(ctx.config, process.env.RCLONE_CONFIG_CONTENT);
      } else ctx.config = process.env.RCLONE_CONFIG || "";
      ctx.rclone = (args) =>
        run("rclone", [
          ...args,
          ...(ctx.config ? ["--config", ctx.config] : []),
          "--retries",
          "3",
          "--low-level-retries",
          "3",
        ]);
      const config = json(
        ctx.rclone(["config", "dump"]),
        "rclone configuration",
      )[name.slice(0, -1)];
      if (!(
        local &&
        name === "m8local:" &&
        (config?.type === "local" ||
          process.env.RCLONE_CONFIG_M8LOCAL_TYPE === "local")
      )) {
        if (
          config?.type !== "drive" ||
          config.scope !== "drive.file" ||
          !config.client_id ||
          !config.client_secret ||
          (process.env.RCLONE_DRIVE_SCOPE &&
            process.env.RCLONE_DRIVE_SCOPE !== "drive.file")
        )
          throw new Error(
            "Use your own Drive OAuth client with scope drive.file.",
          );
        mask(config.client_secret);
        mask(config.token);
        try {
          for (const token of Object.values(JSON.parse(config.token)))
            mask(token);
        } catch {
          /* token was already masked */
        }
      }
      ctx.root = `${name}${root}`;
      ctx.source = sha((process.env.SUPABASE_URL || "").replace(/\/$/u, ""));
    }
    return ctx;
  } catch (error) {
    ctx.cleanup();
    throw error;
  }
}
export function putVerified(ctx, file, remote) {
  const digest = fileSha(file);
  ctx.rclone(["copyto", file, remote]);
  getVerified(ctx, remote, path.join(ctx.work, "roundtrip"), digest);
  fs.rmSync(path.join(ctx.work, "roundtrip"));
  return digest;
}
export function getVerified(ctx, remote, file, expected) {
  if (ctx.downloadCache?.has(remote))
    fs.copyFileSync(ctx.downloadCache.get(remote), file);
  else ctx.rclone(["copyto", remote, file, "--ignore-times"]);
  if (
    expected &&
    (!/^[a-f0-9]{64}$/u.test(expected) || fileSha(file) !== expected)
  )
    throw new Error("Remote roundtrip SHA256 mismatch; no pruning performed.");
  return file;
}
export function listSets(ctx) {
  return ctx
    .rclone(["lsf", `${ctx.root}/sets`, "--files-only"])
    .split(/\r?\n/u)
    .filter(
      (name) =>
        name.endsWith(".complete.json") && setPattern.test(name.slice(0, -14)),
    )
    .map((name) => name.slice(0, -14))
    .sort()
    .reverse();
}
export function readSet(ctx, id, { index = true, backup = false } = {}) {
  if (!setPattern.test(id)) throw new Error("Invalid backup set name.");
  const receipt = json(
    fs.readFileSync(
      getVerified(
        ctx,
        `${ctx.root}/sets/${id}.complete.json`,
        path.join(ctx.work, "receipt.json"),
      ),
      "utf8",
    ),
  );
  if (
    receipt.format !== "aria-backup-v2" ||
    receipt.id !== id ||
    !Number.isFinite(Date.parse(receipt.created_at)) ||
    !/^[a-f0-9]{64}$/u.test(receipt.backup_sha256) ||
    !/^[a-f0-9]{64}$/u.test(receipt.index_sha256)
  )
    throw new Error("Invalid completion receipt.");
  let manifest;
  if (index) {
    const encrypted = getVerified(
      ctx,
      `${ctx.root}/sets/${id}.index.enc`,
      path.join(ctx.work, "index.enc"),
      receipt.index_sha256,
    );
    manifest = decryptIndex(
      fs.readFileSync(encrypted),
      required("BACKUP_INDEX_KEY"),
    );
    if (manifest.id !== id || manifest.source !== ctx.source)
      throw new Error("Backup root/index belongs to another source.");
  }
  if (backup)
    getVerified(
      ctx,
      `${ctx.root}/sets/${id}.tar.gz.age`,
      path.join(ctx.work, "backup.tar.gz.age"),
      receipt.backup_sha256,
    );
  return { receipt, manifest };
}
export function report(metrics) {
  console.log(JSON.stringify(metrics));
  if (process.env.BACKUP_RESULT_FILE)
    fs.writeFileSync(process.env.BACKUP_RESULT_FILE, JSON.stringify(metrics));
  const dbLimit = Number(process.env.DB_QUOTA_BYTES || 500_000_000);
  const storageLimit = Number(process.env.STORAGE_QUOTA_BYTES || 1_000_000_000);
  const egressLimit = 5_000_000_000;
  const dbPercent = (metrics.database_bytes / dbLimit) * 100;
  const storagePercent = (metrics.storage_bytes / storageLimit) * 100;
  for (const [label, percent] of [
    ["Database", dbPercent],
    ["Storage", storagePercent],
  ]) {
    if (percent >= 80)
      console.log(
        `::warning title=${label} capacity::${label} is ${percent.toFixed(2)}% of the configured free-tier quota; review manual archive policy.`,
      );
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Verified encrypted backup\n\n| Measure | Value |\n|---|---:|\n| DB bytes / quota | ${metrics.database_bytes} / ${dbLimit} (${dbPercent.toFixed(2)}%) |\n| Storage bytes / quota | ${metrics.storage_bytes} / ${storageLimit} (${storagePercent.toFixed(2)}%) |\n| Storage objects downloaded | ${metrics.downloaded_objects} |\n| Storage bytes downloaded this run | ${metrics.downloaded_bytes} |\n| Month-to-date backup Storage downloads | ${metrics.month_storage_bytes} |\n| Projected monthly Storage downloads / 5 GB | ${metrics.projected_storage_bytes} / ${egressLimit} (${((metrics.projected_storage_bytes / egressLimit) * 100).toFixed(2)}%) |\n| Uncompressed DB export bytes this run (wire proxy) | ${metrics.database_dump_bytes} |\n| Projected monthly Storage + DB export proxy | ${metrics.projected_total_bytes} |\n| Retained nightly sets | ${metrics.retained_sets} |\n\nProjections use observed backup traffic so far this UTC month. DB dump file size is a proxy, not measured network egress; Auth/API/restore/other app traffic is additional. Check Supabase's actual egress meter.\n`,
    );
  }
}
