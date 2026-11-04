import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import {
  TABLES,
  names,
  columns,
  keys,
  quote,
  sha256,
  canonical,
  rowKey,
  contentHash,
  uuid,
  fail,
  assertExportPath,
  parseArgs,
  isMain,
  safeError,
  transaction,
} from "./m9-common.mjs";

pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) =>
  new Date(value).toISOString(),
);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const booleanColumns = new Set(["search_enabled", "automatic_capture_enabled"]);
const integerColumns = new Set([
  "version",
  "epoch",
  "seq",
  "event_bytes",
  "size_bytes",
  "chunk_index",
  "start_offset",
  "end_offset",
]);
const textIds = new Set(["device_id", "target_id", "operation_id"]);
export function ownerMapFromArgs(values = []) {
  const map = new Map();
  for (const entry of values) {
    const separator = entry.indexOf("=");
    if (separator < 1) fail("M9_INVALID_OWNER_MAP");
    const old = entry.slice(0, separator);
    if (map.has(old)) fail("M9_DUPLICATE_OWNER_MAP");
    map.set(old, uuid(entry.slice(separator + 1)));
  }
  if (new Set(map.values()).size !== map.size) fail("M9_MANY_TO_ONE_OWNER_MAP");
  return map;
}
function normalize(table, row, ownerMap) {
  const result = {};
  const ownerColumn = TABLES[table][1];
  for (const column of columns(table)) {
    if (column === "storage_path") continue;
    let value = row[column];
    if (value === undefined) fail("M9_COLUMN_MISSING");
    if (column === ownerColumn && ownerMap) {
      if (!ownerMap.has(value)) fail("M9_OWNER_MAP_INCOMPLETE");
      value = ownerMap.get(value);
    }
    if (value !== null) {
      if (booleanColumns.has(column)) {
        if (![true, false, 0, 1].includes(value)) fail("M9_INVALID_BOOLEAN");
        value = value === true || value === 1;
      } else if (integerColumns.has(column)) {
        if (
          !Number.isSafeInteger(value) ||
          value < -2147483648 ||
          value > 2147483647
        )
          fail("M9_INVALID_INTEGER");
      } else if (column === "confidence") {
        if (typeof value !== "number" || !Number.isFinite(value))
          fail("M9_INVALID_NUMBER");
      } else if (
        (column === "id" || column.endsWith("_id")) &&
        !textIds.has(column) &&
        !(table === "rev4_tool_receipts" && column === "run_id")
      ) {
        value = uuid(value);
      } else if (
        column.endsWith("_at") ||
        ["valid_from", "valid_until"].includes(column)
      ) {
        if (value instanceof Date) value = value.toISOString();
        if (
          typeof value !== "string" ||
          !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d(?::?\d\d)?)$/u.test(
            value,
          ) ||
          !Number.isFinite(Date.parse(value))
        )
          fail("M9_INVALID_TIMESTAMP");
        value = new Date(value).toISOString();
      } else if (column === "due_date") {
        if (
          typeof value !== "string" ||
          !/^\d{4}-\d\d-\d\d$/u.test(value) ||
          new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
        )
          fail("M9_INVALID_DATE");
      }
      if (typeof value === "string" && value.includes("\0"))
        fail("M9_TEXT_CONTAINS_NUL");
    }
    result[column] = value;
  }
  if (table === "local_files")
    result.storage_path = `${result.owner_id}/${result.id}`;
  return result;
}
export function loadExport(directory, ownerMap) {
  const root = assertExportPath(directory);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
  );
  if (
    manifest.format !== "m9-export-v1" ||
    manifest.schema_version !== 7 ||
    !Array.isArray(manifest.owner_ids) ||
    !/^[0-9a-f]{64}$/u.test(manifest.source_db_sha256)
  )
    fail("M9_INVALID_MANIFEST");
  if (Object.keys(manifest.tables).sort().join() !== [...names].sort().join())
    fail("M9_MANIFEST_TABLE_SET");
  for (const owner of manifest.owner_ids)
    if (!ownerMap.has(owner)) fail("M9_OWNER_MAP_INCOMPLETE");
  if ([...ownerMap.keys()].some((owner) => !manifest.owner_ids.includes(owner)))
    fail("M9_OWNER_MAP_EXTRA");
  const data = {};
  const foundOwners = new Set();
  const blobs = new Map();
  for (const table of names) {
    const info = manifest.tables[table];
    if (info.file !== `${table}.jsonl`) fail("M9_INVALID_MANIFEST_PATH");
    const file = assertExportPath(path.join(root, info.file));
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) !== info.sha256) fail("M9_TABLE_HASH_MISMATCH");
    const lines = bytes.length
      ? bytes.toString("utf8").trimEnd().split("\n")
      : [];
    if (lines.length !== info.row_count) fail("M9_TABLE_COUNT_MISMATCH");
    const seen = new Set();
    data[table] = lines.map((line) => {
      const raw = JSON.parse(line);
      if (TABLES[table][1]) foundOwners.add(raw[TABLES[table][1]]);
      const row = normalize(table, raw, ownerMap);
      const id = rowKey(table, row);
      if (seen.has(id)) fail("M9_DUPLICATE_PRIMARY_KEY");
      seen.add(id);
      return row;
    });
  }
  if (
    canonical([...foundOwners].sort()) !==
    canonical([...manifest.owner_ids].sort())
  )
    fail("M9_MANIFEST_OWNER_MISMATCH");
  for (const row of data.local_files) {
    const info = manifest.blobs[row.id];
    if (!info || info.file !== `files/${row.id}.bin`)
      fail("M9_BLOB_MANIFEST_MISSING");
    const bytes = fs.readFileSync(assertExportPath(path.join(root, info.file)));
    if (
      bytes.length !== row.size_bytes ||
      bytes.length !== info.size_bytes ||
      sha256(bytes) !== info.sha256
    )
      fail("M9_BLOB_HASH_MISMATCH");
    blobs.set(row.id, bytes);
  }
  if (blobs.size !== Object.keys(manifest.blobs).length) fail("M9_EXTRA_BLOB");
  // FKs must resolve inside the export, with matching ownership. No implicit
  // fallback to unrelated target rows, even during resume.
  const relations = [
    ["rev4_messages", "conversation_id", "rev4_conversations"],
    ["rev4_runs", "conversation_id", "rev4_conversations"],
    ["rev4_run_events", "run_id", "rev4_runs"],
    ["local_document_chunks", "file_id", "local_files"],
    ["memory_items", "supersedes_id", "memory_items"],
  ];
  for (const [child, column, parent] of relations) {
    const parents = new Map(data[parent].map((row) => [row.id, row]));
    for (const row of data[child]) {
      if (row[column] === null) continue;
      const related = parents.get(row[column]);
      if (!related || (row.owner_id && related.owner_id !== row.owner_id))
        fail("M9_SOURCE_FK_MISMATCH");
    }
  }
  // Self references can appear in any source order; insert ancestors first.
  const pending = new Map(data.memory_items.map((row) => [row.id, row]));
  const ordered = [];
  while (pending.size) {
    const ready = [...pending.values()].filter(
      (row) => row.supersedes_id === null || !pending.has(row.supersedes_id),
    );
    if (!ready.length) fail("M9_MEMORY_REFERENCE_CYCLE");
    for (const row of ready) {
      ordered.push(row);
      pending.delete(row.id);
    }
  }
  data.memory_items = ordered;
  for (const row of data.rev4_run_events)
    if (Buffer.byteLength(row.event_json) !== row.event_bytes)
      fail("M9_EVENT_BYTE_COUNT");
  return { manifest, data, blobs };
}

export function makeStorage(url, secretKey) {
  if (!url || !secretKey) fail("M9_STORAGE_CONFIG_REQUIRED");
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" &&
    !(
      parsed.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(parsed.hostname)
    )
  )
    fail("M9_STORAGE_HTTPS_REQUIRED");
  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(60000),
        }),
    },
  }).storage.from("local-files");
}
async function readTarget(client, table, owners, source) {
  const owner = TABLES[table][1];
  let predicate;
  if (owner) predicate = `${quote(owner)} = ANY($1::uuid[])`;
  else if (table === "rev4_run_events")
    predicate =
      "run_id IN (SELECT id FROM public.rev4_runs WHERE owner_id = ANY($1::uuid[]))";
  else if (table === "rev4_tool_receipts") {
    const ids = source.map((row) => row.jti);
    return (
      await client.query(
        `SELECT * FROM public.${quote(table)} WHERE run_id IN (SELECT id::text FROM public.rev4_runs WHERE owner_id = ANY($1::uuid[])) OR jti = ANY($2::text[])`,
        [owners, ids],
      )
    ).rows.map((row) => normalize(table, row));
  } else {
    // The deletion audit is deliberately global in v7/M2. Preserve unrelated
    // audit entries and compare only the exact imported operation ids.
    return (
      await client.query(
        "SELECT * FROM public.memory_deletion_audit WHERE operation_id = ANY($1::text[])",
        [source.map((row) => row.operation_id)],
      )
    ).rows.map((row) => normalize(table, row));
  }
  return (
    await client.query(
      `SELECT * FROM public.${quote(table)} WHERE ${predicate}`,
      [owners],
    )
  ).rows.map((row) => normalize(table, row));
}
async function validateTarget(client, data, owners) {
  const users = (
    await client.query("SELECT id FROM auth.users WHERE id = ANY($1::uuid[])", [
      owners,
    ])
  ).rows;
  if (users.length !== owners.length) fail("M9_TARGET_AUTH_USER_MISSING");
  const uniqueGroups = {
    tasks: [["user_id", "idempotency_key"]],
    rev4_messages: [["run_id", "role"]],
    rev4_runs: [
      ["request_id"],
      ["user_message_id"],
      ["owner_id", "conversation_id", "idempotency_key"],
    ],
    local_files: [["storage_path"]],
    local_document_chunks: [["file_id", "chunk_index"]],
  };
  for (const [table, groups] of Object.entries(uniqueGroups)) {
    for (const group of groups) {
      const seen = new Set();
      for (const row of data[table]) {
        if (group.some((column) => row[column] === null)) continue;
        const key = canonical(group.map((column) => row[column]));
        if (seen.has(key)) fail("M9_SOURCE_UNIQUE_COLLISION");
        seen.add(key);
      }
    }
  }
  for (const column of ["request_id", "user_message_id"]) {
    const collision = await client.query(
      `SELECT 1 FROM public.rev4_runs WHERE ${quote(column)}=ANY($1::uuid[]) AND NOT (owner_id=ANY($2::uuid[])) LIMIT 1`,
      [data.rev4_runs.map((row) => row[column]), owners],
    );
    if (collision.rows.length) fail("M9_OTHER_OWNER_ID_COLLISION");
  }
  // Evaluate the target's actual CHECKs and casts with read-only SELECTs.
  // This catches stricter p02-p04 constraints during dry-run as well.
  for (const table of names) {
    const constraints = (
      await client.query(
        "SELECT pg_get_expr(conbin, conrelid) AS expression FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'c'",
        [`public.${table}`],
      )
    ).rows;
    const required = (
      await client.query(
        "SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attnotnull",
        [`public.${table}`],
      )
    ).rows;
    for (const row of data[table]) {
      if (
        required.some(
          ({ attname }) => row[attname] === null || row[attname] === undefined,
        )
      )
        fail("M9_NULL_REQUIRED_COLUMN");
      const expressions = constraints.map(
        ({ expression }) => `(${expression}) IS NOT FALSE`,
      );
      const result = await client.query(
        `SELECT ${expressions.length ? expressions.join(" AND ") : "true"} AS valid FROM json_populate_record(NULL::public.${quote(table)}, $1::json)`,
        [JSON.stringify(row)],
      );
      if (!result.rows[0].valid) fail("M9_TARGET_CHECK_FAILED");
    }
    // A PK belonging to another owner must never be overwritten.
    const ownerColumn = TABLES[table][1];
    if (ownerColumn && table !== "profiles") {
      const primary = keys(table)[0];
      const collision = await client.query(
        `SELECT 1 FROM public.${quote(table)} WHERE ${quote(primary)} = ANY($1::uuid[]) AND NOT (${quote(ownerColumn)} = ANY($2::uuid[])) LIMIT 1`,
        [data[table].map((row) => row[primary]), owners],
      );
      if (collision.rows.length) fail("M9_OTHER_OWNER_ID_COLLISION");
    }
  }
}
async function assertNoCrossOwnerChildren(client, owner) {
  for (const [child, column, parent] of [
    ["rev4_messages", "conversation_id", "rev4_conversations"],
    ["rev4_runs", "conversation_id", "rev4_conversations"],
    ["local_document_chunks", "file_id", "local_files"],
    ["local_file_uploads", "result_file_id", "local_files"],
    ["local_file_upload_chunks", "upload_id", "local_file_uploads"],
    ["memory_items", "supersedes_id", "memory_items"],
  ]) {
    const parentKey = parent === "local_file_uploads" ? "upload_id" : "id";
    const found = await client.query(
      `SELECT 1 FROM public.${quote(child)} c JOIN public.${quote(parent)} p ON c.${quote(column)}=p.${quote(parentKey)} WHERE p.owner_id=$1 AND c.owner_id<>$1 LIMIT 1`,
      [owner],
    );
    if (found.rows.length) fail("M9_CROSS_OWNER_REFERENCE");
  }
}
async function deleteOwner(client, owner, report, dryRun) {
  report.push(
    { table: "profiles", delete_count: 0 },
    { table: "memory_deletion_audit", delete_count: 0 },
  );
  const order = [
    "memory_embeddings",
    "local_file_upload_chunks",
    "local_file_uploads",
    ...[...names]
      .reverse()
      .filter(
        (table) => !["profiles", "memory_deletion_audit"].includes(table),
      ),
  ];
  for (const table of order) {
    let predicate;
    if (table === "memory_embeddings")
      predicate =
        "item_id IN (SELECT id FROM public.memory_items WHERE owner_id=$1)";
    else if (table === "rev4_run_events")
      predicate =
        "run_id IN (SELECT id FROM public.rev4_runs WHERE owner_id=$1)";
    else if (table === "rev4_tool_receipts")
      predicate =
        "run_id IN (SELECT id::text FROM public.rev4_runs WHERE owner_id=$1)";
    else predicate = `${quote(TABLES[table]?.[1] ?? "owner_id")}=$1`;
    const { rows } = await client.query(
      `SELECT count(*)::int AS count FROM public.${quote(table)} WHERE ${predicate}`,
      [owner],
    );
    report.push({ table, delete_count: rows[0].count });
    if (!dryRun)
      await transaction(client, () =>
        client.query(`DELETE FROM public.${quote(table)} WHERE ${predicate}`, [
          owner,
        ]),
      );
  }
}
async function insertTable(client, table, source, existing, resume) {
  const previous = new Map(existing.map((row) => [rowKey(table, row), row]));
  await transaction(client, async () => {
    // User triggers reset historical versions/timestamps on INSERT and profile
    // upsert. Only disable these four tables' USER triggers, transactionally;
    // FK/constraint triggers remain enabled. Rollback restores trigger state.
    const historical = ["profiles", "tasks", "events", "notes"].includes(table);
    if (historical)
      await client.query(
        `ALTER TABLE public.${quote(table)} DISABLE TRIGGER USER`,
      );
    for (const row of source) {
      const old = previous.get(rowKey(table, row));
      if (old && table !== "profiles") {
        if (
          (resume ||
            table === "memory_deletion_audit" ||
            table === "rev4_tool_receipts") &&
          canonical(old) === canonical(row)
        )
          continue;
        fail("M9_RESUME_ROW_MISMATCH");
      }
      const fields = columns(table);
      const upsert =
        table === "profiles"
          ? ` ON CONFLICT (id) DO UPDATE SET ${fields
              .filter((key) => key !== "id")
              .map((key) => `${quote(key)}=EXCLUDED.${quote(key)}`)
              .join(",")}`
          : "";
      await client.query(
        `INSERT INTO public.${quote(table)} (${fields.map(quote).join(",")}) VALUES (${fields.map((_, index) => `$${index + 1}`).join(",")})${upsert}`,
        fields.map((key) => row[key]),
      );
    }
    if (historical)
      await client.query(
        `ALTER TABLE public.${quote(table)} ENABLE TRIGGER USER`,
      );
  });
}

export async function importPostgres({
  directory,
  ownerMap,
  databaseUrl = process.env.DATABASE_URL,
  storage,
  dryRun = false,
  resume = false,
  replaceOwner,
  log = (entry) => console.log(JSON.stringify(entry)),
}) {
  // Every hash, blob, owner, UUID and source FK is checked before connecting.
  const { data, blobs } = loadExport(directory, ownerMap);
  const owners = [...ownerMap.values()];
  if (!owners.length || !databaseUrl) fail("M9_IMPORT_CONFIG_REQUIRED");
  if (replaceOwner) {
    replaceOwner = uuid(replaceOwner);
    if (resume || owners.length !== 1 || owners[0] !== replaceOwner)
      fail("M9_REPLACE_REQUIRES_SINGLE_MAPPED_OWNER");
  }
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  const deletions = [];
  const reports = [];
  try {
    // Hold one migration lock throughout preflight, deletes, uploads and verify.
    await client.query(
      "SELECT pg_advisory_lock(hashtext('m9-data-migration'))",
    );
    await validateTarget(client, data, owners);
    const existing = {};
    for (const table of names) {
      existing[table] = await readTarget(client, table, owners, data[table]);
      if (
        !replaceOwner &&
        !resume &&
        table !== "profiles" &&
        existing[table].length
      )
        fail("M9_TARGET_NOT_EMPTY");
      const sourceKeys = new Set(data[table].map((row) => rowKey(table, row)));
      if (
        resume &&
        existing[table].some((row) => !sourceKeys.has(rowKey(table, row)))
      )
        fail("M9_RESUME_HAS_EXTRA_ROWS");
      for (const row of existing[table]) {
        const incoming = data[table].find(
          (value) => rowKey(table, value) === rowKey(table, row),
        );
        if (
          table !== "profiles" &&
          incoming &&
          canonical(incoming) !== canonical(row) &&
          (resume ||
            ["memory_deletion_audit", "rev4_tool_receipts"].includes(table))
        )
          fail("M9_RESUME_ROW_MISMATCH");
      }
    }
    if (replaceOwner) {
      await assertNoCrossOwnerChildren(client, replaceOwner);
      // Receipts without a run owner and the global audit are immutable merge
      // ledgers. Never guess their owner or bulk-delete them.
      await deleteOwner(client, replaceOwner, deletions, true);
    }
    if (dryRun) {
      for (const entry of deletions) log(entry);
      for (const table of names)
        log({
          table,
          source_count: data[table].length,
          target_count: existing[table].length,
          source_sha256: contentHash(table, data[table]),
        });
      return { dryRun: true, deletions };
    }
    storage ??= makeStorage(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY,
    );
    if (replaceOwner) await deleteOwner(client, replaceOwner, [], false);
    for (const table of names) {
      if (table === "local_files") {
        for (const row of data.local_files) {
          const bytes = blobs.get(row.id);
          const uploaded = await storage.upload(row.storage_path, bytes, {
            upsert: true,
            contentType: "application/octet-stream",
          });
          if (uploaded.error) fail("M9_STORAGE_UPLOAD_FAILED");
          const downloaded = await storage.download(row.storage_path);
          if (
            downloaded.error ||
            sha256(Buffer.from(await downloaded.data.arrayBuffer())) !==
              sha256(bytes)
          )
            fail("M9_STORAGE_VERIFY_FAILED");
        }
      }
      const current = await readTarget(client, table, owners, data[table]);
      await insertTable(client, table, data[table], current, resume);
    }
    for (const table of names) {
      const target = await readTarget(client, table, owners, data[table]);
      const report = {
        table,
        source_count: data[table].length,
        target_count: target.length,
        source_sha256: contentHash(table, data[table]),
        target_sha256: contentHash(table, target),
      };
      reports.push(report);
      log(report);
    }
    if (
      reports.some(
        (row) =>
          row.source_count !== row.target_count ||
          row.source_sha256 !== row.target_sha256,
      )
    )
      fail("M9_VERIFICATION_MISMATCH");
    return { reports, deletions };
  } finally {
    await client.end();
  }
}

if (isMain(import.meta.url)) {
  try {
    const args = parseArgs(
      process.argv.slice(2),
      ["--export-dir", "--owner-map", "--replace-owner-rows"],
      ["--resume", "--dry-run"],
    );
    await importPostgres({
      directory: args["--export-dir"],
      ownerMap: ownerMapFromArgs(args["--owner-map"]),
      replaceOwner: args["--replace-owner-rows"],
      resume: args["--resume"],
      dryRun: args["--dry-run"],
    });
  } catch (error) {
    safeError(error);
  }
}
