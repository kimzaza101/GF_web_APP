#!/usr/bin/env node
/** Render a verified single-Owner JSON snapshot as data-only PostgreSQL COPY SQL. */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const exportTempRoot = path.join(projectRoot, ".cache", "r2-export-tmp");
const tables = ["profiles", "tasks", "events", "notes"];
const fields = {
  profiles: [
    "id",
    "display_name",
    "avatar_url",
    "timezone",
    "locale",
    "created_at",
    "updated_at",
  ],
  tasks: [
    "id",
    "user_id",
    "title",
    "description",
    "status",
    "priority",
    "due_date",
    "due_at",
    "completed_at",
    "version",
    "created_at",
    "updated_at",
    "idempotency_key",
    "idempotency_hash",
  ],
  events: [
    "id",
    "user_id",
    "title",
    "description",
    "start_at",
    "end_at",
    "location",
    "version",
    "created_at",
    "updated_at",
  ],
  notes: [
    "id",
    "user_id",
    "title",
    "content",
    "version",
    "created_at",
    "updated_at",
  ],
};
const maxSnapshotBytes = 64 * 1024 * 1024;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, expected) {
  return (
    isRecord(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",")
  );
}

function encodeCopyValue(value) {
  if (value === null) return "\\N";
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    (typeof value === "number" && !Number.isFinite(value))
  ) {
    throw new Error("The Owner snapshot contains an unsupported field value.");
  }
  const text = String(value);
  if (text.includes("\u0000")) {
    throw new Error("The Owner snapshot contains an invalid text value.");
  }
  return text
    .replaceAll("\\", "\\\\")
    .replaceAll("\b", "\\b")
    .replaceAll("\f", "\\f")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replaceAll("\v", "\\v");
}

export function ownerSnapshotToCopySql(snapshot) {
  if (
    !hasExactKeys(snapshot, [
      "owner_user_matches",
      "postgres_major",
      "counts",
      "rows",
    ]) ||
    snapshot.owner_user_matches !== 1 ||
    snapshot.postgres_major !== 17 ||
    !hasExactKeys(snapshot.counts, tables) ||
    !hasExactKeys(snapshot.rows, tables)
  ) {
    throw new Error("The Owner-scoped Supabase snapshot is invalid.");
  }

  const normalized = {};
  for (const table of tables) {
    const rows = snapshot.rows[table];
    const count = snapshot.counts[table];
    if (
      !Array.isArray(rows) ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count !== rows.length ||
      rows.length > 100_000
    ) {
      throw new Error(
        `The Owner-scoped ${table} rows do not match their count.`,
      );
    }
    normalized[table] = rows.map((row) => {
      if (!hasExactKeys(row, fields[table])) {
        throw new Error(
          `The Owner-scoped ${table} row has an unexpected field mapping.`,
        );
      }
      for (const value of Object.values(row)) encodeCopyValue(value);
      return row;
    });
  }
  if (normalized.profiles.length !== 1) {
    throw new Error(
      "The Owner-scoped snapshot must contain exactly one profile.",
    );
  }
  const ownerId = normalized.profiles[0].id;
  if (typeof ownerId !== "string" || ownerId.length === 0) {
    throw new Error("The Owner-scoped profile identity is invalid.");
  }
  for (const table of ["tasks", "events", "notes"]) {
    if (normalized[table].some((row) => row.user_id !== ownerId)) {
      throw new Error(
        `The Owner-scoped ${table} row references another profile.`,
      );
    }
  }

  const sections = ["SET client_encoding = 'UTF8';"];
  for (const table of tables) {
    const columns = fields[table];
    sections.push(
      [
        `COPY "public"."${table}" (${columns.map((column) => `"${column}"`).join(", ")}) FROM stdin;`,
        ...normalized[table].map((row) =>
          columns.map((column) => encodeCopyValue(row[column])).join("\t"),
        ),
        "\\.",
      ].join("\n"),
    );
  }
  const sql = `${sections.join("\n")}\n`;
  if (Buffer.byteLength(sql, "utf8") > maxSnapshotBytes) {
    throw new Error("The Owner-scoped COPY representation exceeds 64 MiB.");
  }
  return sql;
}

function assertNoReparsePoints(inputPath) {
  let current = path.resolve(inputPath);
  const root = path.parse(current).root;
  while (current.toLowerCase() !== root.toLowerCase()) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error("R2 export paths may not traverse a reparse point.");
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

async function readStdin() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > maxSnapshotBytes) {
      throw new Error("The Owner-scoped snapshot exceeds 64 MiB.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes).toString("utf8");
}

function outputPathFromArgs(argv) {
  if (argv.length !== 2 || argv[0] !== "--output" || !argv[1]) {
    throw new Error(
      "Usage: node render-r2-owner-copy.mjs --output <D-path-under-r2-export-tmp>",
    );
  }
  const output = path.resolve(argv[1]);
  const relative = path.relative(exportTempRoot, output);
  if (
    !/^D:\\/iu.test(output) ||
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      "The Owner COPY output must remain under the D: R2 temp root.",
    );
  }
  assertNoReparsePoints(output);
  if (
    !fs.statSync(path.dirname(output)).isDirectory() ||
    fs.existsSync(output)
  ) {
    throw new Error(
      "The Owner COPY output parent must exist and the file must be new.",
    );
  }
  return output;
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("R2 Owner export requires Windows protected D: storage.");
  }
  const output = outputPathFromArgs(process.argv.slice(2));
  const sql = ownerSnapshotToCopySql(JSON.parse(await readStdin()));
  const buffer = Buffer.from(sql, "utf8");
  const descriptor = fs.openSync(output, "wx", 0o600);
  try {
    fs.writeFileSync(descriptor, buffer);
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
    buffer.fill(0);
  }
  process.stdout.write(
    `${JSON.stringify({
      format: "owner-filtered-postgresql-copy-v1",
      bytes: fs.statSync(output).size,
      sha256: crypto.createHash("sha256").update(sql, "utf8").digest("hex"),
    })}\n`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    process.stderr.write(`Owner COPY formatting failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
