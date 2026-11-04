import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  EXPORT_ROOT,
  TABLES,
  SKIPPED,
  names,
  columns,
  keys,
  quote,
  sha256,
  uuid,
  fail,
  privateDirectory,
  privateWrite,
  parseArgs,
  isMain,
  safeError,
} from "./m9-common.mjs";

export async function exportSqlcipher({
  dbPath,
  rev4Root,
  synthetic = false,
  outputDirectory,
}) {
  if (!dbPath || !rev4Root) fail("M9_EXPORT_INPUTS_REQUIRED");
  const source = path.resolve(dbPath);
  // This naming interlock makes accidentally handing us the live DB difficult.
  if (
    !/\.copy\.(?:sqlite|db)$/iu.test(source) ||
    fs.lstatSync(source).isSymbolicLink()
  )
    fail("M9_COPY_REQUIRED");
  for (const suffix of ["-wal", "-journal"]) {
    if (fs.existsSync(source + suffix) && fs.statSync(source + suffix).size > 0)
      fail("M9_COPY_HAS_PENDING_JOURNAL");
  }
  const before = sha256(fs.readFileSync(source));
  const directory = privateDirectory(
    outputDirectory ??
      path.join(EXPORT_ROOT, new Date().toISOString().replace(/[:.]/gu, "-")),
  );
  if (fs.readdirSync(directory).length) fail("M9_EXPORT_DIRECTORY_NOT_EMPTY");
  privateDirectory(path.join(directory, "files"));
  let db;
  if (synthetic) {
    // Synthetic fixtures must live in the restricted M9 directory too.
    const relative = path.relative(path.resolve(EXPORT_ROOT), source);
    if (relative.startsWith("..") || path.isAbsolute(relative))
      fail("M9_SYNTHETIC_PATH_REQUIRED");
    db = new DatabaseSync(source, { readOnly: true });
  } else {
    const reader = await import(
      pathToFileURL(
        path.join(rev4Root, "apps/api/src/local-data/database-key.ts"),
      ).href
    );
    db = reader.openLocalSqliteDatabase(
      source,
      path.resolve(rev4Root),
      process.env,
      { readonly: true },
    );
  }
  try {
    db.exec("BEGIN");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version !== 7) fail("M9_SCHEMA_VERSION_7_REQUIRED");
    const sourceTables = db
      .prepare(
        "SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all();
    const available = new Set(sourceTables.map((row) => row.name));
    if (names.some((table) => !available.has(table)))
      fail("M9_REQUIRED_TABLE_MISSING");
    const excludedRuns = new Set(
      db
        .prepare(
          "SELECT id FROM rev4_runs WHERE state IN ('accepted','running')",
        )
        .all()
        .map((row) => row.id),
    );
    const manifest = {
      format: "m9-export-v1",
      schema_version: version,
      synthetic,
      source_db_sha256: before,
      tables: {},
      blobs: {},
      owner_ids: [],
      skipped_tables: {},
      nonterminal_policy:
        "skip_runs_and_their_events_keep_messages_and_receipts",
      skipped_nonterminal_runs: excludedRuns.size,
    };
    const owners = new Set();
    for (const table of names) {
      const selected = columns(table).filter(
        (column) => column !== "storage_path",
      );
      if (table === "local_files") selected.push("content");
      const rows = db
        .prepare(
          `SELECT ${selected.map(quote).join(",")} FROM ${quote(table)} ORDER BY ${keys(table).map(quote).join(",")}`,
        )
        .all();
      let serialized = "";
      let count = 0;
      for (const row of rows) {
        if (
          (table === "rev4_runs" && excludedRuns.has(row.id)) ||
          (table === "rev4_run_events" && excludedRuns.has(row.run_id))
        )
          continue;
        const ownerColumn = TABLES[table][1];
        if (ownerColumn) owners.add(row[ownerColumn]);
        if (table === "local_files") {
          const id = uuid(row.id);
          const bytes = Buffer.from(row.content);
          if (bytes.length !== row.size_bytes) fail("M9_BLOB_LENGTH_MISMATCH");
          privateWrite(path.join(directory, "files", `${id}.bin`), bytes);
          manifest.blobs[id] = {
            file: `files/${id}.bin`,
            size_bytes: bytes.length,
            sha256: sha256(bytes),
          };
          delete row.content;
        }
        serialized += `${JSON.stringify(row)}\n`;
        count++;
      }
      privateWrite(path.join(directory, `${table}.jsonl`), serialized);
      manifest.tables[table] = {
        file: `${table}.jsonl`,
        source_count: rows.length,
        row_count: count,
        sha256: sha256(serialized),
      };
    }
    // Includes all FTS virtual tables and their shadow tables, counts only.
    const skipped = new Set(SKIPPED);
    for (const row of sourceTables)
      if (/\bfts[345]\b/iu.test(row.sql ?? "") || /_fts(?:_|$)/u.test(row.name))
        skipped.add(row.name);
    for (const table of skipped) {
      manifest.skipped_tables[table] = available.has(table)
        ? db.prepare(`SELECT count(*) AS n FROM ${quote(table)}`).get().n
        : 0;
    }
    const unknown = sourceTables.filter(
      (row) => !names.includes(row.name) && !skipped.has(row.name),
    );
    if (unknown.length) fail("M9_UNREVIEWED_SOURCE_TABLE");
    manifest.owner_ids = [...owners].sort();
    db.exec("COMMIT");
    if (sha256(fs.readFileSync(source)) !== before) fail("M9_SOURCE_CHANGED");
    privateWrite(
      path.join(directory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    return { directory, manifest };
  } finally {
    db.close();
  }
}

if (isMain(import.meta.url)) {
  try {
    const args = parseArgs(
      process.argv.slice(2),
      ["--db", "--rev4-root"],
      ["--synthetic"],
    );
    const { manifest } = await exportSqlcipher({
      dbPath: args["--db"],
      rev4Root: args["--rev4-root"],
      synthetic: args["--synthetic"],
    });
    console.log(
      JSON.stringify({
        tables: Object.fromEntries(
          Object.entries(manifest.tables).map(([table, info]) => [
            table,
            { count: info.row_count, sha256: info.sha256 },
          ]),
        ),
        source_db_sha256: manifest.source_db_sha256,
        owner_ids: manifest.owner_ids,
      }),
    );
  } catch (error) {
    safeError(error);
  }
}
