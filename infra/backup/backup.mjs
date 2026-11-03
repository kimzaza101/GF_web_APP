import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  blobPattern,
  context,
  encryptIndex,
  exportSnapshot,
  fileSha,
  fingerprint,
  indexKey,
  listSets,
  objectUrl,
  putVerified,
  query,
  readSet,
  report,
  required,
  run,
  tableCounts,
  validateManifest,
  bangkokDay,
} from "./lib.mjs";

function inventory(ctx, snapshot) {
  const valid = query(
    ctx.db,
    "SELECT count(*) FROM storage.buckets WHERE id='local-files' AND NOT public;",
    snapshot,
  );
  if (valid !== "1")
    throw new Error("A private local-files bucket is required.");
  const rows = query(
    ctx.db,
    `SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'version',version,'etag',coalesce(metadata->>'eTag',metadata->>'etag'),
    'updated_at',updated_at,'size',coalesce((metadata->>'size')::bigint,0),
    'mimetype',metadata->>'mimetype') ORDER BY id),'[]'::jsonb)
    FROM storage.objects WHERE bucket_id='local-files';`,
    snapshot,
  );
  return JSON.parse(rows);
}
function storageDownload(ctx, object, destination) {
  run("curl", [
    "--fail",
    "--silent",
    "--show-error",
    "--path-as-is",
    "--connect-timeout",
    "15",
    "--max-time",
    "300",
    "--retry",
    "2",
    "--header",
    `@${ctx.headers}`,
    objectUrl(ctx.url, object.name),
    "--output",
    destination,
  ]);
  const size = fs.statSync(destination).size;
  if (size !== object.size)
    throw new Error("Storage object size changed during download.");
  return size;
}
export function prune(ctx) {
  const sets = listSets(ctx);
  const keep = sets.slice(0, 14);
  const live = new Set();
  // Batch small encrypted indexes/receipts into one transfer instead of two
  // rclone processes per retained set. Payload blobs are not downloaded here.
  const cache = path.join(ctx.work, "retained-indexes");
  fs.mkdirSync(cache, { recursive: true });
  const names = keep.flatMap((id) => [
    `${id}.index.enc`,
    `${id}.complete.json`,
  ]);
  const list = path.join(ctx.work, "retained-files.txt");
  fs.writeFileSync(list, names.join("\n") + "\n");
  if (names.length)
    ctx.rclone([
      "copy",
      `${ctx.root}/sets`,
      cache,
      "--files-from",
      list,
      "--ignore-times",
    ]);
  ctx.downloadCache = new Map(
    names.map((name) => [`${ctx.root}/sets/${name}`, path.join(cache, name)]),
  );
  // Authenticate every retained manifest BEFORE deleting anything. Blobs are
  // shared across nightlies; age is never asked to decrypt in CI.
  for (const id of keep) {
    const { manifest } = readSet(ctx, id);
    for (const object of manifest.objects) live.add(object.blob);
  }
  const blobs = ctx
    .rclone(["lsf", `${ctx.root}/objects`, "--files-only"])
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((name) => `objects/${name}`);
  const present = new Set(blobs);
  for (const blob of live)
    if (!present.has(blob))
      throw new Error(
        "A retained set references a missing object; pruning aborted.",
      );
  for (const id of sets.slice(14)) {
    // Unpublish the old set first, so an interrupted delete never leaves a
    // completion marker pointing at a partly removed payload.
    for (const suffix of [".complete.json", ".tar.gz.age", ".index.enc"]) {
      ctx.rclone([
        "deletefile",
        `${ctx.root}/sets/${id}${suffix}`,
        "--drive-use-trash=false",
      ]);
    }
  }
  for (const blob of blobs) {
    if (blobPattern.test(blob) && !live.has(blob))
      ctx.rclone([
        "deletefile",
        `${ctx.root}/${blob}`,
        "--drive-use-trash=false",
      ]);
  }
  return keep.length;
}
export async function backup() {
  if (!/^age1[a-z0-9]{58}$/u.test(required("AGE_RECIPIENT"))) {
    throw new Error(
      "AGE_RECIPIENT must be an age public recipient, never a private identity.",
    );
  }
  indexKey(required("BACKUP_INDEX_KEY"));
  const ctx = context({ db: true, storage: true });
  let held;
  try {
    for (const folder of ["sets", "objects", "archives"])
      ctx.rclone(["mkdir", `${ctx.root}/${folder}`]);
    const existing = listSets(ctx);
    const previous = existing.length
      ? readSet(ctx, existing[0]).manifest
      : undefined;
    if (previous && previous.age_recipient !== process.env.AGE_RECIPIENT)
      throw new Error(
        "Recipient changed; rotate into a new BACKUP_ROOT or retain the previous keypair.",
      );
    const presentBlobs = new Set(
      ctx
        .rclone(["lsf", `${ctx.root}/objects`, "--files-only"])
        .split(/\r?\n/u)
        .filter(Boolean)
        .map((name) => `objects/${name}`),
    );
    const prior = new Map(previous?.objects.map((o) => [o.id, o]) || []);
    held = await exportSnapshot(ctx.db);
    const before = inventory(ctx, held.snapshot);
    const dbBytes = Number(
      query(
        ctx.db,
        "SELECT pg_database_size(current_database());",
        held.snapshot,
      ),
    );
    const counts = tableCounts(ctx.db, held.snapshot);
    const dump = path.join(ctx.work, "database.dump");
    run(
      "pg_dump",
      [
        "--format=custom",
        "--compress=0",
        "--no-owner",
        "--no-privileges",
        "--snapshot",
        held.snapshot,
        "--file",
        dump,
        "--no-password",
      ],
      { env: ctx.db },
    );
    await held.close();
    held = undefined;
    const now = new Date();
    const id = `backup-${now.toISOString().replace(/[-:.]/gu, "")}-${randomUUID()}`;
    const objects = [];
    let downloadedBytes = 0;
    let downloadedObjects = 0;
    for (const current of before) {
      const old = prior.get(current.id);
      if (
        old &&
        fingerprint(current) === old.fingerprint &&
        presentBlobs.has(old.blob)
      ) {
        objects.push({
          ...current,
          sha256: old.sha256,
          blob: old.blob,
          encrypted_sha256: old.encrypted_sha256,
          fingerprint: old.fingerprint,
        });
        continue;
      }
      const file = path.join(ctx.work, "object.bytes");
      downloadedBytes += storageDownload(ctx, current, file);
      downloadedObjects += 1;
      const blob = `objects/${randomUUID()}.age`;
      const encrypted = path.join(ctx.work, "object.age");
      run("age", [
        "--recipient",
        process.env.AGE_RECIPIENT,
        "--output",
        encrypted,
        file,
      ]);
      const encryptedSha = putVerified(ctx, encrypted, `${ctx.root}/${blob}`);
      objects.push({
        ...current,
        sha256: fileSha(file),
        blob,
        encrypted_sha256: encryptedSha,
        fingerprint: fingerprint(current),
      });
      fs.rmSync(file);
      fs.rmSync(encrypted);
    }
    if (JSON.stringify(before) !== JSON.stringify(inventory(ctx)))
      throw new Error(
        "Storage changed during backup; retry during a quiet window. No retention performed.",
      );
    const month = now.toISOString().slice(0, 7);
    const monthly =
      previous?.usage?.month === month
        ? previous.usage
        : { month, storage_bytes: 0, db_export_bytes: 0, runs: 0 };
    const dumpBytes = fs.statSync(dump).size;
    const usage = {
      month,
      storage_bytes: monthly.storage_bytes + downloadedBytes,
      db_export_bytes: monthly.db_export_bytes + dumpBytes,
      runs: monthly.runs + 1,
    };
    const manifest = {
      format: "aria-backup-v2",
      id,
      created_at: now.toISOString(),
      source: ctx.source,
      age_recipient: process.env.AGE_RECIPIENT,
      objects,
      usage,
    };
    validateManifest(manifest);
    fs.writeFileSync(
      path.join(ctx.work, "manifest.json"),
      JSON.stringify(manifest),
    );
    fs.writeFileSync(
      path.join(ctx.work, "objects.jsonl"),
      objects.map((o) => JSON.stringify(o)).join("\n") +
        (objects.length ? "\n" : ""),
    );
    fs.writeFileSync(
      path.join(ctx.work, "table-counts.json"),
      JSON.stringify(counts),
    );
    const files = [
      "database.dump",
      "manifest.json",
      "objects.jsonl",
      "table-counts.json",
    ];
    fs.writeFileSync(
      path.join(ctx.work, "SHA256SUMS"),
      files
        .map((name) => `${fileSha(path.join(ctx.work, name))}  ${name}`)
        .join("\n") + "\n",
    );
    const archive = path.join(ctx.work, "backup.tar.gz");
    run("tar", ["-czf", archive, "-C", ctx.work, ...files, "SHA256SUMS"]);
    const encrypted = path.join(ctx.work, "backup.tar.gz.age");
    run("age", [
      "--recipient",
      process.env.AGE_RECIPIENT,
      "--output",
      encrypted,
      archive,
    ]);
    const backupSha = putVerified(
      ctx,
      encrypted,
      `${ctx.root}/sets/${id}.tar.gz.age`,
    );
    const indexFile = path.join(ctx.work, "new.index.enc");
    fs.writeFileSync(
      indexFile,
      encryptIndex(manifest, process.env.BACKUP_INDEX_KEY),
    );
    const indexSha = putVerified(
      ctx,
      indexFile,
      `${ctx.root}/sets/${id}.index.enc`,
    );
    const receipt = {
      format: "aria-backup-v2",
      id,
      created_at: now.toISOString(),
      backup_sha256: backupSha,
      index_sha256: indexSha,
    };
    const receiptFile = path.join(ctx.work, "complete.json");
    fs.writeFileSync(receiptFile, JSON.stringify(receipt));
    // The completion marker is last; failed uploads cannot evict a good set.
    putVerified(ctx, receiptFile, `${ctx.root}/sets/${id}.complete.json`);
    const retained = prune(ctx);
    const days = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const multiplier = days / now.getUTCDate();
    const metrics = {
      set: id,
      downloaded_objects: downloadedObjects,
      downloaded_bytes: downloadedBytes,
      database_bytes: dbBytes,
      storage_bytes: before.reduce((sum, o) => sum + o.size, 0),
      database_dump_bytes: dumpBytes,
      month_storage_bytes: usage.storage_bytes,
      projected_storage_bytes: Math.ceil(usage.storage_bytes * multiplier),
      projected_total_bytes: Math.ceil(
        (usage.storage_bytes + usage.db_export_bytes) * multiplier,
      ),
      retained_sets: retained,
    };
    report(metrics);
    return metrics;
  } finally {
    if (held) await held.close();
    ctx.cleanup();
  }
}
export function verifyToday() {
  const ctx = context();
  try {
    const latest = listSets(ctx)[0];
    if (!latest) throw new Error("Run a verified backup first.");
    const { receipt } = readSet(ctx, latest, { backup: true });
    if (bangkokDay(receipt.created_at) !== bangkokDay())
      throw new Error(
        "Archive requires a verified backup from the same Bangkok calendar day.",
      );
    console.log("Verified same-day encrypted backup prerequisite passed.");
  } finally {
    ctx.cleanup();
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const command = process.argv[2] || "backup";
  try {
    if (command === "backup") await backup();
    else if (command === "verify-today") verifyToday();
    else if (command === "prune") {
      const ctx = context();
      try {
        console.log(JSON.stringify({ retained_sets: prune(ctx) }));
      } finally {
        ctx.cleanup();
      }
    } else throw new Error("Unknown backup command.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
