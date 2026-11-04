import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  context,
  dbEnvironment,
  fileSha,
  getVerified,
  listSets,
  json,
  objectUrl,
  readSet,
  required,
  run,
  schemas,
  tableCounts,
  validateManifest,
} from "./lib.mjs";

export async function restoreDrill() {
  if (process.env.GITHUB_ACTIONS === "true")
    throw new Error(
      "Restore is local-only; age private keys are forbidden in CI.",
    );
  if (process.env.RESTORE_CONFIRM !== "RESTORE-LOCAL")
    throw new Error(
      "Set RESTORE_CONFIRM=RESTORE-LOCAL for this destructive local drill.",
    );
  const identity = required("AGE_IDENTITY_FILE");
  const storageKey = required("RESTORE_SUPABASE_SECRET_KEY");
  if (/[\r\n]/u.test(storageKey))
    throw new Error("Invalid local Storage credential.");
  const databaseUrl =
    process.env.RESTORE_DATABASE_URL ||
    "postgresql://postgres:postgres@127.0.0.1:25432/postgres?sslmode=disable";
  const targetEnv = dbEnvironment(databaseUrl, { local: true });
  const targetUrl =
    process.env.RESTORE_SUPABASE_URL || "http://127.0.0.1:25431";
  const api = new URL(targetUrl);
  if (
    api.protocol !== "http:" ||
    api.hostname !== "127.0.0.1" ||
    api.pathname !== "/" ||
    api.username ||
    api.password
  )
    throw new Error("Restore Storage must be local 127.0.0.1 HTTP.");
  const container = required("RESTORE_DB_CONTAINER");
  if (!/^supabase_db_[a-zA-Z0-9_-]+$/u.test(container))
    throw new Error(
      "Expected an explicitly named local Supabase DB container.",
    );
  const docker = process.env.DOCKER_COMMAND || "docker";
  const mapping = run(docker, ["port", container, "5432/tcp"]);
  if (
    !mapping
      .split(/\r?\n/u)
      .some((line) => line.endsWith(`:${targetEnv.PGPORT}`))
  )
    throw new Error(
      "Restore URL does not match the local container's published port.",
    );
  const project = container.slice("supabase_db_".length);
  const apiMapping = run(docker, [
    "port",
    `supabase_kong_${project}`,
    "8000/tcp",
  ]);
  if (
    !apiMapping
      .split(/\r?\n/u)
      .some((line) => line.endsWith(`:${api.port || "80"}`))
  ) {
    throw new Error(
      "Restore Storage URL does not match the selected local project's gateway.",
    );
  }
  const ctx = context();
  try {
    const latest = listSets(ctx)[0];
    if (!latest) throw new Error("No completed backup sets.");
    readSet(ctx, latest, { index: false, backup: true });
    const archive = path.join(ctx.work, "backup.tar.gz");
    run("age", [
      "--decrypt",
      "--identity",
      identity,
      "--output",
      archive,
      path.join(ctx.work, "backup.tar.gz.age"),
    ]);
    const allowed = [
      "database.dump",
      "manifest.json",
      "objects.jsonl",
      "table-counts.json",
      "SHA256SUMS",
    ];
    const names = run("tar", ["-tzf", archive]).trim().split("\n");
    const listing = run("tar", ["-tvzf", archive]).trim().split("\n");
    if (
      names.length !== allowed.length ||
      new Set(names).size !== allowed.length ||
      names.some((name) => !allowed.includes(name)) ||
      listing.some((line) => !line.startsWith("-"))
    )
      throw new Error("Unsafe backup archive entries.");
    const payload = path.join(ctx.work, "payload");
    fs.mkdirSync(payload);
    run("tar", [
      "-xzf",
      archive,
      "--no-same-owner",
      "--no-same-permissions",
      "-C",
      payload,
    ]);
    const sums = fs
      .readFileSync(path.join(payload, "SHA256SUMS"), "utf8")
      .trim()
      .split("\n");
    const checked = new Set();
    for (const line of sums) {
      const match = /^([a-f0-9]{64})  ([a-zA-Z.-]+)$/u.exec(line);
      if (
        !match ||
        !allowed.includes(match[2]) ||
        match[2] === "SHA256SUMS" ||
        checked.has(match[2]) ||
        fileSha(path.join(payload, match[2])) !== match[1]
      )
        throw new Error("Backup payload hash mismatch.");
      checked.add(match[2]);
    }
    if (checked.size !== 4) throw new Error("Incomplete payload checksums.");
    const manifest = json(fs.readFileSync(path.join(payload, "manifest.json")));
    validateManifest(manifest);
    if (manifest.id !== latest)
      throw new Error("Manifest does not match the selected set.");
    const expectedCounts = json(
      fs.readFileSync(path.join(payload, "table-counts.json")),
    );
    // Fetch/decrypt/verify every object before touching the local target DB.
    const objectDirectory = path.join(ctx.work, "objects");
    fs.mkdirSync(objectDirectory);
    for (const object of manifest.objects) {
      const encrypted = getVerified(
        ctx,
        `${ctx.root}/${object.blob}`,
        path.join(ctx.work, "object.age"),
        object.encrypted_sha256,
      );
      const file = path.join(objectDirectory, object.id);
      run("age", [
        "--decrypt",
        "--identity",
        identity,
        "--output",
        file,
        encrypted,
      ]);
      if (
        fileSha(file) !== object.sha256 ||
        fs.statSync(file).size !== object.size
      )
        throw new Error("Decrypted object hash/size mismatch.");
    }
    if (!/\s17\./u.test(run("pg_restore", ["--version"])))
      throw new Error("pg_restore 17 is required.");
    const data = path.join(ctx.work, "data.sql");
    run("pg_restore", [
      "--data-only",
      "--no-owner",
      "--no-privileges",
      "--disable-triggers",
      ...schemas.flatMap((schema) => ["--schema", schema]),
      "--file",
      data,
      path.join(payload, "database.dump"),
    ]);
    const sql = `BEGIN; SET LOCAL lock_timeout='15s';
DO $$ DECLARE targets text; BEGIN
 SELECT string_agg(format('%I.%I',schemaname,tablename),',') INTO targets
 FROM pg_tables WHERE schemaname IN (${schemas.map((s) => `'${s}'`).join(",")});
 IF targets IS NOT NULL THEN EXECUTE 'TRUNCATE TABLE '||targets||' RESTART IDENTITY CASCADE'; END IF;
END $$;\n${fs.readFileSync(data, "utf8")}\nCOMMIT;\n`;
    run(
      docker,
      [
        "exec",
        "--interactive",
        container,
        "psql",
        "-Xq",
        "-U",
        "supabase_admin",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input: sql },
    );
    // These credentials belong to the explicitly selected local target only.
    const headers = path.join(ctx.work, "restore.headers");
    fs.writeFileSync(
      headers,
      `apikey: ${storageKey}\n${storageKey.startsWith("eyJ") ? `Authorization: Bearer ${storageKey}\n` : ""}`,
    );
    for (const object of manifest.objects) {
      const file = path.join(objectDirectory, object.id);
      const mime =
        object.mimetype && !/[\r\n]/u.test(object.mimetype)
          ? object.mimetype
          : "application/octet-stream";
      run("curl", [
        "--fail",
        "--silent",
        "--show-error",
        "--path-as-is",
        "--connect-timeout",
        "15",
        "--max-time",
        "300",
        "--header",
        `@${headers}`,
        "--header",
        "x-upsert: true",
        "--header",
        `Content-Type: ${mime}`,
        "--request",
        "POST",
        "--data-binary",
        `@${file}`,
        objectUrl(targetUrl, object.name, true),
      ]);
      const check = path.join(ctx.work, "restored-object");
      run("curl", [
        "--fail",
        "--silent",
        "--show-error",
        "--path-as-is",
        "--connect-timeout",
        "15",
        "--max-time",
        "300",
        "--header",
        `@${headers}`,
        objectUrl(targetUrl, object.name),
        "--output",
        check,
      ]);
      if (fileSha(check) !== object.sha256)
        throw new Error("Restored Storage object hash mismatch.");
    }
    const actualCounts = tableCounts(targetEnv);
    // A newer local Supabase image may add tables the source lacks; they must
    // stay empty. Every snapshot table must match exactly.
    if (
      Object.entries(expectedCounts).some(
        ([table, count]) => actualCounts[table] !== count,
      ) ||
      Object.entries(actualCounts).some(
        ([table, count]) => !(table in expectedCounts) && count !== 0,
      )
    )
      throw new Error("Restored table counts differ from the backup snapshot.");
    const result = {
      restored_tables: Object.keys(actualCounts).length,
      restored_objects: manifest.objects.length,
      table_counts_match: true,
      object_hashes_match: true,
    };
    console.log(JSON.stringify(result));
    return result;
  } finally {
    ctx.cleanup();
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await restoreDrill();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
