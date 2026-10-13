import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Readable } from "node:stream";

import type BetterSqlite3 from "better-sqlite3-multiple-ciphers";
import {
  EventSchema,
  NoteSchema,
  ProfileSchema,
  TaskSchema,
} from "@secretary/contracts";

export const R2_BUSINESS_EXPORT_FORMAT = "gf-r2-business-data-v1";
export const R2_BUSINESS_TABLES = [
  "profiles",
  "tasks",
  "events",
  "notes",
] as const;

export type R2BusinessTable = (typeof R2_BUSINESS_TABLES)[number];
type BusinessRecord = Record<string, string | number | null>;

const TABLE_FIELDS: Record<R2BusinessTable, readonly string[]> = {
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

const TABLE_SQL: Record<R2BusinessTable, { insert: string; select: string }> = {
  profiles: {
    insert: `INSERT INTO profiles
      (id, display_name, avatar_url, timezone, locale, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    select:
      "SELECT id, display_name, avatar_url, timezone, locale, created_at, updated_at FROM profiles WHERE id = ?",
  },
  tasks: {
    insert: `INSERT INTO tasks
      (id, user_id, title, description, status, priority, due_date, due_at,
       completed_at, version, created_at, updated_at, idempotency_key, idempotency_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    select: `SELECT id, user_id, title, description, status, priority, due_date,
      due_at, completed_at, version, created_at, updated_at, idempotency_key,
      idempotency_hash FROM tasks WHERE id = ?`,
  },
  events: {
    insert: `INSERT INTO events
      (id, user_id, title, description, start_at, end_at, location, version,
       created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    select: `SELECT id, user_id, title, description, start_at, end_at, location,
      version, created_at, updated_at FROM events WHERE id = ?`,
  },
  notes: {
    insert: `INSERT INTO notes
      (id, user_id, title, content, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    select:
      "SELECT id, user_id, title, content, version, created_at, updated_at FROM notes WHERE id = ?",
  },
};

const TIMESTAMP_FIELDS = new Set([
  "created_at",
  "updated_at",
  "completed_at",
  "due_at",
  "start_at",
  "end_at",
]);

const EMPTY_SYSTEM_TABLES = [
  "local_sessions",
  "device_pairings",
  "rev4_device_pairings",
  "rev4_pairing_rate_limits",
  "rev4_device_sessions",
  "rev4_consumed_refresh_tokens",
  "rev4_conversations",
  "rev4_messages",
  "rev4_runs",
  "rev4_run_events",
  "rev4_tool_receipts",
  "reminders",
  "local_files",
  "memory_items",
  "memory_deletion_audit",
  "memory_fts",
] as const;

export interface R2BusinessTableManifest {
  file: string;
  count: number;
  sha256: string;
}

export interface R2BusinessImportManifest {
  format: typeof R2_BUSINESS_EXPORT_FORMAT;
  project_ref: string;
  exported_at: string;
  tables: Record<R2BusinessTable, R2BusinessTableManifest>;
}

export interface R2BusinessImportResult {
  project_ref: string;
  counts: Record<R2BusinessTable, number>;
  hashes: Record<R2BusinessTable, string>;
}

export async function stageR2BusinessCopySql(
  output: Readable,
  stagingDirectory: string,
  projectRef: string,
  exportedAt = new Date().toISOString(),
): Promise<R2BusinessImportManifest> {
  if (!/^[a-z0-9]{20}$/u.test(projectRef)) {
    throw new Error("The R2 source project reference is invalid.");
  }
  if (!isOffsetTimestamp(exportedAt)) {
    throw new Error("The R2 export timestamp is invalid.");
  }
  fs.mkdirSync(stagingDirectory, { recursive: false });

  const counts = Object.fromEntries(
    R2_BUSINESS_TABLES.map((table) => [table, 0]),
  ) as Record<R2BusinessTable, number>;
  const hashes = Object.fromEntries(
    R2_BUSINESS_TABLES.map((table) => [table, crypto.createHash("sha256")]),
  ) as Record<R2BusinessTable, ReturnType<typeof crypto.createHash>>;
  const streams = new Map<R2BusinessTable, fs.WriteStream>();
  for (const table of R2_BUSINESS_TABLES) {
    streams.set(
      table,
      fs.createWriteStream(path.join(stagingDirectory, `${table}.ndjson`), {
        flags: "wx",
        mode: 0o600,
      }),
    );
  }

  const seenTables = new Set<R2BusinessTable>();
  let activeTable: R2BusinessTable | null = null;
  let activeFields: readonly string[] = [];
  let stagedBytes = 0;
  const lines = readline.createInterface({
    input: output,
    crlfDelay: Infinity,
  });
  try {
    for await (const line of lines) {
      stagedBytes += Buffer.byteLength(line, "utf8") + 1;
      if (stagedBytes > 2 * 1024 * 1024 * 1024) {
        throw new Error("The R2 business export exceeds the 2 GiB limit.");
      }

      if (activeTable) {
        if (line === "\\.") {
          activeTable = null;
          activeFields = [];
          continue;
        }
        const row = parseCopyRow(activeTable, activeFields, line);
        const serialized = `${JSON.stringify(row)}\n`;
        const stream = streams.get(activeTable)!;
        if (!stream.write(serialized, "utf8")) {
          await new Promise<void>((resolve, reject) => {
            stream.once("drain", resolve);
            stream.once("error", reject);
          });
        }
        hashes[activeTable].update(serialized, "utf8");
        counts[activeTable] += 1;
        continue;
      }

      if (line.startsWith("COPY ")) {
        const copy = parseCopyHeader(line);
        if (seenTables.has(copy.table)) {
          throw new Error(`The R2 dump repeats ${copy.table} data.`);
        }
        seenTables.add(copy.table);
        activeTable = copy.table;
        activeFields = copy.fields;
        continue;
      }

      if (
        line.trim() === "" ||
        line.startsWith("--") ||
        /^\s*(?:SET\b|RESET\b|SELECT pg_catalog\.set_config\b)/u.test(line)
      ) {
        continue;
      }
      throw new Error("The R2 dump contains an unsupported SQL statement.");
    }
    if (activeTable) throw new Error("The R2 dump ended inside a COPY block.");
    if (seenTables.size !== R2_BUSINESS_TABLES.length) {
      throw new Error("The R2 dump does not contain all four business tables.");
    }
    await Promise.all(
      [...streams.values()].map(
        (stream) =>
          new Promise<void>((resolve, reject) => {
            stream.end(resolve);
            stream.once("error", reject);
          }),
      ),
    );

    const tables = Object.fromEntries(
      R2_BUSINESS_TABLES.map((table) => [
        table,
        {
          file: `${table}.ndjson`,
          count: counts[table],
          sha256: hashes[table].digest("hex"),
        },
      ]),
    ) as Record<R2BusinessTable, R2BusinessTableManifest>;
    const manifest: R2BusinessImportManifest = {
      format: R2_BUSINESS_EXPORT_FORMAT,
      project_ref: projectRef,
      exported_at: exportedAt,
      tables,
    };
    fs.writeFileSync(
      path.join(stagingDirectory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      { encoding: "utf8", flag: "wx", mode: 0o600 },
    );
    return manifest;
  } catch (error) {
    lines.close();
    await Promise.all(
      [...streams.values()].map(
        (stream) =>
          new Promise<void>((resolve) => {
            if (stream.destroyed) {
              resolve();
              return;
            }
            stream.once("close", resolve);
            stream.destroy();
          }),
      ),
    );
    throw error;
  }
}

export async function importR2BusinessSnapshot(
  database: BetterSqlite3.Database,
  stagingDirectory: string,
  expectedProjectRef: string,
  expectedCounts?: Record<R2BusinessTable, number>,
  ownerOnly = false,
): Promise<R2BusinessImportResult> {
  const manifest = readAndValidateManifest(
    stagingDirectory,
    expectedProjectRef,
  );
  const files = new Map<R2BusinessTable, string>();
  for (const table of R2_BUSINESS_TABLES) {
    const entry = manifest.tables[table];
    const filePath = path.resolve(stagingDirectory, entry.file);
    if (path.dirname(filePath) !== path.resolve(stagingDirectory)) {
      throw new Error(`The R2 ${table} staging path is invalid.`);
    }
    const stat = fs.lstatSync(filePath);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > 2 * 1024 * 1024 * 1024
    ) {
      throw new Error(`The R2 ${table} staging file is invalid or too large.`);
    }
    files.set(table, filePath);
  }

  database.exec("BEGIN IMMEDIATE;");
  try {
    assertEmptyBusinessTables(database);
    const counts = Object.fromEntries(
      R2_BUSINESS_TABLES.map((table) => [table, 0]),
    ) as Record<R2BusinessTable, number>;
    const hashes = Object.fromEntries(
      R2_BUSINESS_TABLES.map((table) => [table, crypto.createHash("sha256")]),
    ) as Record<R2BusinessTable, ReturnType<typeof crypto.createHash>>;
    const inserts = new Map(
      R2_BUSINESS_TABLES.map((table) => [
        table,
        database.prepare(TABLE_SQL[table].insert),
      ]),
    );
    const selects = new Map(
      R2_BUSINESS_TABLES.map((table) => [
        table,
        database.prepare(TABLE_SQL[table].select),
      ]),
    );
    const seenIds = new Map(
      R2_BUSINESS_TABLES.map((table) => [table, new Set<string>()]),
    );
    const profileOwners = new Set<string>();
    const taskIdempotency = new Set<string>();

    for (const table of R2_BUSINESS_TABLES) {
      const filePath = files.get(table)!;
      const fileHash = crypto.createHash("sha256");
      const lines = readline.createInterface({
        input: fs.createReadStream(filePath),
        crlfDelay: Infinity,
      });
      for await (const line of lines) {
        const serialized = `${line}\n`;
        fileHash.update(serialized, "utf8");
        let decoded: unknown;
        try {
          decoded = JSON.parse(line) as unknown;
        } catch {
          throw new Error(`The staged ${table} record is not valid JSON.`);
        }
        const row = validateR2BusinessRow(table, decoded);
        const id = requiredString(row, "id");
        if (seenIds.get(table)!.has(id)) {
          throw new Error(`The staged ${table} data contains a duplicate ID.`);
        }
        seenIds.get(table)!.add(id);
        if (table === "profiles") {
          if (ownerOnly && profileOwners.size > 0) {
            throw new Error(
              "An Owner-scoped R2 snapshot must contain exactly one profile.",
            );
          }
          profileOwners.add(id);
        } else if (!profileOwners.has(requiredString(row, "user_id"))) {
          throw new Error(
            `The R2 ${table} row references an owner without a source profile.`,
          );
        }
        if (table === "tasks" && row.idempotency_key !== null) {
          const key = `${row.user_id}\u0000${row.idempotency_key}`;
          if (taskIdempotency.has(key)) {
            throw new Error(
              "The R2 task data contains a duplicate idempotency key.",
            );
          }
          taskIdempotency.add(key);
        }

        inserts
          .get(table)!
          .run(...TABLE_FIELDS[table].map((field) => row[field]));
        const imported = selects.get(table)!.get(id) as
          Record<string, unknown> | undefined;
        if (!imported)
          throw new Error(`The imported ${table} row could not be read back.`);
        const readBack = orderedRecord(table, imported);
        const canonical = `${JSON.stringify(readBack)}\n`;
        if (canonical !== serialized) {
          throw new Error(
            `The imported ${table} row differs from the source record.`,
          );
        }
        hashes[table].update(canonical, "utf8");
        counts[table] += 1;
      }
      if (fileHash.digest("hex") !== manifest.tables[table].sha256) {
        throw new Error(
          `The staged ${table} file hash does not match its manifest.`,
        );
      }
      if (counts[table] !== manifest.tables[table].count) {
        throw new Error(
          `The staged ${table} row count does not match its manifest.`,
        );
      }
      if (expectedCounts && counts[table] !== expectedCounts[table]) {
        throw new Error(
          `The imported ${table} count does not match the protected export summary.`,
        );
      }
      if (hashes[table].digest("hex") !== manifest.tables[table].sha256) {
        throw new Error(
          `The local ${table} reconciliation hash does not match the source.`,
        );
      }
    }

    if (ownerOnly && counts.profiles !== 1) {
      throw new Error(
        "An Owner-scoped R2 snapshot must contain exactly one profile.",
      );
    }

    const noteCount = counts.notes;
    const indexedNoteCount = Number(
      database.prepare("SELECT COUNT(*) AS count FROM notes_fts").get()?.count,
    );
    if (indexedNoteCount !== noteCount) {
      throw new Error(
        "The local Notes FTS5 index does not match imported Notes.",
      );
    }
    database.exec("COMMIT;");
    return {
      project_ref: manifest.project_ref,
      counts,
      hashes: Object.fromEntries(
        R2_BUSINESS_TABLES.map((table) => [
          table,
          manifest.tables[table].sha256,
        ]),
      ) as Record<R2BusinessTable, string>,
    };
  } catch (error) {
    try {
      database.exec("ROLLBACK;");
    } catch {
      // Preserve the import or reconciliation error.
    }
    throw error;
  }
}

export function validateR2BusinessRow(
  table: R2BusinessTable,
  input: unknown,
): BusinessRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(`The R2 ${table} row must be an object.`);
  }
  const row = input as Record<string, unknown>;
  const keys = Object.keys(row);
  if (
    keys.length !== TABLE_FIELDS[table].length ||
    TABLE_FIELDS[table].some((field) => !Object.hasOwn(row, field))
  ) {
    throw new Error(`The R2 ${table} row has missing or unexpected fields.`);
  }

  const schema =
    table === "profiles"
      ? ProfileSchema
      : table === "tasks"
        ? TaskSchema
        : table === "events"
          ? EventSchema
          : NoteSchema;
  const schemaInput = Object.fromEntries(
    TABLE_FIELDS[table]
      .filter(
        (field) => field !== "idempotency_key" && field !== "idempotency_hash",
      )
      .map((field) => [field, row[field]]),
  );
  const schemaResult = schema.safeParse(schemaInput);
  if (!schemaResult.success) {
    const invalidFields = schemaResult.error.issues
      .map((issue) => issue.path.join(".") || "<row>")
      .join(", ");
    throw new Error(
      `The R2 ${table} row does not satisfy the shared API contract (${invalidFields}).`,
    );
  }
  if (table === "profiles") {
    if (
      row.display_name !== null &&
      codePointLength(pgBtrim(requiredString(row, "display_name"))) > 80
    ) {
      throw new Error(
        "An R2 profile display name exceeds its PostgreSQL limit.",
      );
    }
  } else if (table === "tasks") {
    assertPgTextRange(row.title, 1, 200, "task title");
    assertPgTextMax(row.description, 5000, "task description");
    assertPositiveInteger(row.version, "task version");
    const idempotencyKey = nullableString(row, "idempotency_key");
    const idempotencyHash = nullableString(row, "idempotency_hash");
    if ((idempotencyKey === null) !== (idempotencyHash === null)) {
      throw new Error("The R2 task idempotency key/hash pair is incomplete.");
    }
    if (idempotencyKey !== null) {
      assertPgTextRange(idempotencyKey, 1, 255, "task idempotency key");
      if (!/^[0-9a-f]{64}$/u.test(idempotencyHash!)) {
        throw new Error("The R2 task idempotency hash is invalid.");
      }
    }
  } else if (table === "events") {
    assertPgTextRange(row.title, 1, 200, "event title");
    assertPgTextMax(row.description, 5000, "event description");
    assertPgTextMax(row.location, 500, "event location");
    assertPositiveInteger(row.version, "event version");
  } else {
    assertPgTextMax(row.title, 200, "note title", true);
    assertPgTextRange(row.content, 1, 20000, "note content");
    assertPositiveInteger(row.version, "note version");
  }

  const record: BusinessRecord = {};
  for (const field of TABLE_FIELDS[table]) {
    const value = row[field];
    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number"
    ) {
      throw new Error(
        `The R2 ${table}.${field} value has an unsupported type.`,
      );
    }
    if (typeof value === "string" && TIMESTAMP_FIELDS.has(field)) {
      record[field] = normalizePostgresTimestamp(value);
    } else {
      record[field] = value as string | number | null;
    }
  }
  return record;
}

function readAndValidateManifest(
  stagingDirectory: string,
  expectedProjectRef: string,
): R2BusinessImportManifest {
  const manifestPath = path.join(stagingDirectory, "manifest.json");
  const stat = fs.lstatSync(manifestPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) {
    throw new Error("The R2 import manifest is invalid or too large.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
  } catch {
    throw new Error("The R2 import manifest is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The R2 import manifest must be an object.");
  }
  const manifest = parsed as Record<string, unknown>;
  if (
    Object.keys(manifest).sort().join(",") !==
    "exported_at,format,project_ref,tables"
  ) {
    throw new Error("The R2 import manifest has missing or unexpected fields.");
  }
  if (
    manifest.format !== R2_BUSINESS_EXPORT_FORMAT ||
    manifest.project_ref !== expectedProjectRef ||
    !/^[a-z0-9]{20}$/u.test(String(manifest.project_ref)) ||
    typeof manifest.exported_at !== "string" ||
    !isOffsetTimestamp(manifest.exported_at)
  ) {
    throw new Error(
      "The R2 import manifest does not match this source export.",
    );
  }
  if (
    !manifest.tables ||
    typeof manifest.tables !== "object" ||
    Array.isArray(manifest.tables)
  ) {
    throw new Error("The R2 import manifest has no table inventory.");
  }
  const tables = manifest.tables as Record<string, unknown>;
  if (
    Object.keys(tables).sort().join(",") !==
    [...R2_BUSINESS_TABLES].sort().join(",")
  ) {
    throw new Error(
      "The R2 import manifest must name exactly the four business tables.",
    );
  }
  const validatedTables = {} as Record<
    R2BusinessTable,
    R2BusinessTableManifest
  >;
  for (const table of R2_BUSINESS_TABLES) {
    const entry = tables[table];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`The R2 ${table} manifest entry is invalid.`);
    }
    const value = entry as Record<string, unknown>;
    if (
      Object.keys(value).sort().join(",") !== "count,file,sha256" ||
      value.file !== `${table}.ndjson` ||
      !Number.isSafeInteger(value.count) ||
      (value.count as number) < 0 ||
      typeof value.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/u.test(value.sha256)
    ) {
      throw new Error(`The R2 ${table} manifest entry is malformed.`);
    }
    validatedTables[table] = {
      file: value.file,
      count: value.count as number,
      sha256: value.sha256,
    };
  }
  return {
    format: R2_BUSINESS_EXPORT_FORMAT,
    project_ref: manifest.project_ref,
    exported_at: manifest.exported_at,
    tables: validatedTables,
  };
}

function parseCopyHeader(line: string): {
  table: R2BusinessTable;
  fields: readonly string[];
} {
  const match =
    /^COPY (?:"public"\."(profiles|tasks|events|notes)"|public\.(profiles|tasks|events|notes)) \(([^\r\n]+)\) FROM stdin;$/u.exec(
      line,
    );
  if (!match)
    throw new Error("The R2 dump contains an unsupported COPY target.");
  const table = (match[1] ?? match[2]) as R2BusinessTable;
  const fields = match[3]
    .split(",")
    .map((field) => field.trim().replace(/^"|"$/gu, ""));
  if (
    fields.length !== TABLE_FIELDS[table].length ||
    fields.some((field, index) => field !== TABLE_FIELDS[table][index])
  ) {
    throw new Error(
      `The R2 ${table} column mapping does not match the reviewed schema.`,
    );
  }
  return { table, fields: TABLE_FIELDS[table] };
}

function parseCopyRow(
  table: R2BusinessTable,
  fields: readonly string[],
  line: string,
): BusinessRecord {
  const rawValues = splitCopyFields(line);
  if (rawValues.length !== fields.length) {
    throw new Error(`An R2 ${table} row has the wrong number of columns.`);
  }
  const input: Record<string, string | null | number> = {};
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    const raw = rawValues[index];
    if (raw === "\\N") {
      input[field] = null;
      continue;
    }
    const value = decodeCopyText(raw);
    if (field === "version") {
      if (!/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error(`An R2 ${table} version is invalid.`);
      }
      input[field] = Number(value);
    } else if (TIMESTAMP_FIELDS.has(field)) {
      input[field] = normalizePostgresTimestamp(value);
    } else {
      input[field] = value;
    }
  }
  return validateR2BusinessRow(table, input);
}

function splitCopyFields(line: string): string[] {
  const values: string[] = [];
  let start = 0;
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === "\\") {
      index += 1;
      continue;
    }
    if (line[index] === "\t") {
      values.push(line.slice(start, index));
      start = index + 1;
    }
  }
  values.push(line.slice(start));
  return values;
}

function decodeCopyText(value: string): string {
  const bytes: number[] = [];
  for (let index = 0; index < value.length;) {
    const point = value.codePointAt(index)!;
    if (point !== 0x5c) {
      bytes.push(...Buffer.from(String.fromCodePoint(point), "utf8"));
      index += point > 0xffff ? 2 : 1;
      continue;
    }
    index += 1;
    const next = value[index];
    if (next === undefined)
      throw new Error("The R2 COPY row ends in an escape.");
    const simpleEscapes: Record<string, number> = {
      b: 0x08,
      f: 0x0c,
      n: 0x0a,
      r: 0x0d,
      t: 0x09,
      v: 0x0b,
      "\\": 0x5c,
    };
    if (Object.hasOwn(simpleEscapes, next)) {
      bytes.push(simpleEscapes[next]);
      index += 1;
      continue;
    }
    if (/[0-7]/u.test(next)) {
      const octal = value.slice(index).match(/^[0-7]{1,3}/u)![0];
      const byte = Number.parseInt(octal, 8);
      if (byte > 0xff) throw new Error("The R2 COPY octal escape is invalid.");
      bytes.push(byte);
      index += octal.length;
      continue;
    }
    if (next === "x") {
      const hex = value.slice(index + 1).match(/^[0-9a-f]{1,2}/iu)?.[0];
      if (!hex) throw new Error("The R2 COPY hexadecimal escape is invalid.");
      bytes.push(Number.parseInt(hex, 16));
      index += 1 + hex.length;
      continue;
    }
    bytes.push(...Buffer.from(next, "utf8"));
    index += 1;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(bytes),
  );
}

function normalizePostgresTimestamp(value: string): string {
  const match =
    /^([0-9]{4}-[0-9]{2}-[0-9]{2}) ([0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?)(Z|[+-][0-9]{2}(?::?[0-9]{2})?)$/u.exec(
      value,
    );
  if (match) {
    let offset = match[3];
    if (offset !== "Z") {
      const sign = offset[0];
      const digits = offset.slice(1).replace(":", "");
      offset = `${sign}${digits.slice(0, 2)}:${digits.slice(2) || "00"}`;
    }
    return `${match[1]}T${match[2]}${offset}`;
  }
  if (isOffsetTimestamp(value)) return value;
  throw new Error("The R2 dump contains a malformed timestamp.");
}

function isOffsetTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(
    value,
  );
}

function assertEmptyBusinessTables(database: BetterSqlite3.Database): void {
  for (const table of R2_BUSINESS_TABLES) {
    const count = Number(
      database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count,
    );
    if (count !== 0) {
      throw new Error(
        `The new R2 target database already contains ${table} rows.`,
      );
    }
  }
  for (const table of EMPTY_SYSTEM_TABLES) {
    const count = Number(
      database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count,
    );
    if (count !== 0) {
      throw new Error("The R2 target database already contains System state.");
    }
  }
}

function orderedRecord(
  table: R2BusinessTable,
  input: Record<string, unknown>,
): BusinessRecord {
  const output: BusinessRecord = {};
  for (const field of TABLE_FIELDS[table]) {
    const value = input[field];
    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number"
    ) {
      throw new Error(
        `The local ${table}.${field} value has an unsupported type.`,
      );
    }
    output[field] = value as string | number | null;
  }
  return output;
}

function assertPgTextRange(
  value: unknown,
  min: number,
  max: number,
  name: string,
): void {
  const length = codePointLength(pgBtrim(requiredStringValue(value, name)));
  if (length < min || length > max) {
    throw new Error(
      `The R2 ${name} violates its PostgreSQL length constraint.`,
    );
  }
}

function assertPgTextMax(
  value: unknown,
  max: number,
  name: string,
  nullable = true,
): void {
  if (value === null && nullable) return;
  const text = requiredStringValue(value, name);
  const length = codePointLength(text);
  if (length > max) {
    throw new Error(
      `The R2 ${name} violates its PostgreSQL length constraint.`,
    );
  }
}

function assertPositiveInteger(value: unknown, name: string): void {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new Error(`The R2 ${name} must be a positive integer.`);
  }
}

function requiredStringValue(value: unknown, name: string): string {
  if (typeof value !== "string")
    throw new Error(`The R2 ${name} must be text.`);
  return value;
}

function pgBtrim(value: string): string {
  return value.replace(/^ +| +$/gu, "");
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function requiredString(row: Record<string, unknown>, field: string): string {
  const value = row[field];
  if (typeof value !== "string")
    throw new Error(`The R2 ${field} must be text.`);
  return value;
}

function nullableString(
  row: Record<string, unknown>,
  field: string,
): string | null {
  const value = row[field];
  if (value !== null && typeof value !== "string") {
    throw new Error(`The R2 ${field} must be nullable text.`);
  }
  return value as string | null;
}
