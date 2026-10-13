import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

const projectRoot = process.cwd();
const testRoot = path.resolve(projectRoot, ".cache", "test-dbs");
const projectRef = "abcdefghijklmnopqrst";
const exportedAt = "2026-10-10T03:00:00.000Z";

const columns = {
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

const ownerId = "10000000-0000-4000-8000-000000000001";
const idempotencyKey = "synthetic-import-key-01";
const fixture = {
  profiles: [
    {
      id: ownerId,
      display_name: "ทดสอบ\tบัญชี\nตัวอย่าง",
      avatar_url: null,
      timezone: "Asia/Bangkok",
      locale: "th-TH",
      created_at: "2026-10-10 01:00:00+00",
      updated_at: "2026-10-10 01:05:00+00",
    },
  ],
  tasks: [
    {
      id: "20000000-0000-4000-8000-000000000001",
      user_id: ownerId,
      title: "ส่งงาน\tทดสอบ",
      description: "บรรทัดหนึ่ง\nบรรทัดสอง \\ ไฟล์",
      status: "todo",
      priority: "high",
      due_date: null,
      due_at: "2026-10-11 10:30:00+00",
      completed_at: null,
      version: 2,
      created_at: "2026-10-10 01:10:00+00",
      updated_at: "2026-10-10 01:11:00+00",
      idempotency_key: idempotencyKey,
      idempotency_hash: crypto
        .createHash("sha256")
        .update(idempotencyKey)
        .digest("hex"),
    },
  ],
  events: [
    {
      id: "30000000-0000-4000-8000-000000000001",
      user_id: ownerId,
      title: "นัดหมายทดสอบ",
      description: null,
      start_at: "2026-10-12 09:00:00+00",
      end_at: "2026-10-12 10:00:00+00",
      location: "ห้อง A\tชั้น 2",
      version: 1,
      created_at: "2026-10-10 02:00:00+00",
      updated_at: "2026-10-10 02:00:00+00",
    },
  ],
  notes: [
    {
      id: "40000000-0000-4000-8000-000000000001",
      user_id: ownerId,
      title: "บันทึกภาษาไทย",
      content: "ค้นหาทดลอง\tภาษาไทย\nอีกบรรทัด \\ D:\\docs",
      version: 3,
      created_at: "2026-10-10 02:30:00+00",
      updated_at: "2026-10-10 02:31:00+00",
    },
  ],
};

const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
const { importR2BusinessSnapshot, stageR2BusinessCopySql } =
  await import("../apps/api/dist/local-data/r2-business-import.js");

function copyEscape(value) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\b", "\\b")
    .replaceAll("\f", "\\f")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replaceAll("\v", "\\v");
}

function pgValue(value) {
  if (value === null) return "\\N";
  return copyEscape(String(value));
}

function restoreOutput({
  duplicateTask = false,
  withoutProfile = false,
  secondProfile = false,
} = {}) {
  const tables = structuredClone(fixture);
  if (withoutProfile) tables.profiles = [];
  if (secondProfile) {
    tables.profiles.push({
      ...tables.profiles[0],
      id: "10000000-0000-4000-8000-000000000002",
      display_name: "อีกบัญชีทดสอบ",
    });
  }
  if (duplicateTask) {
    tables.tasks.push({
      ...tables.tasks[0],
      id: "20000000-0000-4000-8000-000000000002",
    });
  }
  return (
    [
      "SET client_encoding = 'UTF8';",
      ...Object.keys(columns).map((table) => {
        const fields = columns[table];
        const lines = tables[table].map((row) =>
          fields.map((field) => pgValue(row[field])).join("\t"),
        );
        return [
          `COPY "public"."${table}" (${fields.map((field) => `"${field}"`).join(", ")}) FROM stdin;`,
          ...lines,
          "\\.",
        ].join("\n");
      }),
    ].join("\n") + "\n"
  );
}

function countRows(database, table) {
  return Number(
    database.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count,
  );
}

async function withTarget(run) {
  fs.mkdirSync(testRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(testRoot, "rev4-r2-business-"));
  const safeRoot = `${testRoot}${path.sep}`;
  const resolvedDirectory = path.resolve(directory);
  assert.ok(resolvedDirectory.startsWith(safeRoot));
  assert.equal(fs.lstatSync(resolvedDirectory).isSymbolicLink(), false);
  const databasePath = path.join(resolvedDirectory, "target.db");
  const environment = new Map(
    [
      "LOCAL_DB_KEY_HEX",
      "LOCAL_DB_KEY_PATH",
      "LOCAL_DB_ENCRYPTION_REQUIRED",
      "LOCAL_DB_PATH",
      "NODE_ENV",
    ].map((name) => [name, process.env[name]]),
  );
  let localDatabase;
  try {
    process.env.LOCAL_DB_KEY_HEX = crypto.randomBytes(32).toString("hex");
    process.env.LOCAL_DB_KEY_PATH = path.join(resolvedDirectory, "test.dpapi");
    process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
    process.env.NODE_ENV = "test";
    localDatabase = new LocalDatabase(databasePath);
    return await run(localDatabase, resolvedDirectory);
  } finally {
    if (localDatabase?.db.open) localDatabase.db.close();
    for (const [name, value] of environment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (
      path.resolve(directory).startsWith(safeRoot) &&
      fs.existsSync(directory) &&
      !fs.lstatSync(directory).isSymbolicLink()
    ) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
}

async function stage(directory, options) {
  const stagingDirectory = path.join(directory, "snapshot");
  const manifest = await stageR2BusinessCopySql(
    Readable.from([restoreOutput(options)]),
    stagingDirectory,
    projectRef,
    exportedAt,
  );
  return { manifest, stagingDirectory };
}

test("R2 business importer stages, imports, and hash-reconciles COPY rows", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { manifest, stagingDirectory } = await stage(directory);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(manifest.tables).map(([table, value]) => [
          table,
          value.count,
        ]),
      ),
      { profiles: 1, tasks: 1, events: 1, notes: 1 },
    );

    const result = await importR2BusinessSnapshot(
      localDatabase.db,
      stagingDirectory,
      projectRef,
      undefined,
      true,
    );
    assert.deepEqual(result.counts, {
      profiles: 1,
      tasks: 1,
      events: 1,
      notes: 1,
    });
    assert.deepEqual(
      result.hashes,
      Object.fromEntries(
        Object.entries(manifest.tables).map(([table, entry]) => [
          table,
          entry.sha256,
        ]),
      ),
    );
    assert.equal(
      localDatabase.db
        .prepare("SELECT display_name FROM profiles WHERE id = ?")
        .get(ownerId).display_name,
      fixture.profiles[0].display_name,
    );
    assert.equal(
      localDatabase.db
        .prepare("SELECT description FROM tasks WHERE id = ?")
        .get(fixture.tasks[0].id).description,
      fixture.tasks[0].description,
    );
    assert.equal(
      localDatabase.db
        .prepare("SELECT location FROM events WHERE id = ?")
        .get(fixture.events[0].id).location,
      fixture.events[0].location,
    );
    assert.equal(
      localDatabase.db
        .prepare("SELECT content FROM notes WHERE id = ?")
        .get(fixture.notes[0].id).content,
      fixture.notes[0].content,
    );
    assert.equal(
      Number(
        localDatabase.db
          .prepare("SELECT COUNT(*) AS count FROM notes_fts")
          .get().count,
      ),
      1,
    );
    assert.equal(
      Number(
        localDatabase.db
          .prepare(
            "SELECT COUNT(*) AS count FROM notes_fts WHERE notes_fts MATCH ?",
          )
          .get("ทดลอง").count,
      ),
      1,
    );
  });
});

test("Owner-scoped R2 import rejects a second profile and rolls back", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory, {
      secondProfile: true,
    });

    await assert.rejects(
      importR2BusinessSnapshot(
        localDatabase.db,
        stagingDirectory,
        projectRef,
        undefined,
        true,
      ),
      /exactly one profile/u,
    );
    for (const table of Object.keys(columns)) {
      assert.equal(countRows(localDatabase, table), 0, `${table} rolled back`);
    }
  });
});

test("R2 business staging rejects SQL outside the reviewed COPY export", async () => {
  await withTarget(async (_localDatabase, directory) => {
    await assert.rejects(
      stageR2BusinessCopySql(
        Readable.from([`DELETE FROM public.notes;\n${restoreOutput()}`]),
        path.join(directory, "untrusted-snapshot"),
        projectRef,
        exportedAt,
      ),
      /unsupported SQL statement/u,
    );
  });
});

test("R2 business importer rejects a manifest for another source project", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory);
    const manifestPath = path.join(stagingDirectory, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.project_ref = "zyxwvutsrqponmlkjihg";
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef),
      /does not match this source export/u,
    );
    assert.equal(countRows(localDatabase, "profiles"), 0);
  });
});

test("R2 business importer rolls back counts that differ from the export summary", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory);

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef, {
        profiles: 1,
        tasks: 0,
        events: 1,
        notes: 1,
      }),
      /does not match the protected export summary/u,
    );
    for (const table of Object.keys(columns)) {
      assert.equal(countRows(localDatabase, table), 0, `${table} rolled back`);
    }
  });
});

test("R2 business importer rolls back every row when staged content is corrupt", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory);
    fs.appendFileSync(path.join(stagingDirectory, "notes.ndjson"), "{bad}\n");

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef),
      /does not satisfy|staged notes record/u,
    );
    for (const table of Object.keys(columns)) {
      assert.equal(countRows(localDatabase, table), 0, `${table} rolled back`);
    }
  });
});

test("R2 business importer rolls back duplicate task idempotency keys", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory, {
      duplicateTask: true,
    });

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef),
      /duplicate idempotency key/u,
    );
    for (const table of Object.keys(columns)) {
      assert.equal(countRows(localDatabase, table), 0, `${table} rolled back`);
    }
  });
});

test("R2 business importer rejects orphaned source owners and rolls back", async () => {
  await withTarget(async (localDatabase, directory) => {
    const { stagingDirectory } = await stage(directory, {
      withoutProfile: true,
    });

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef),
      /owner without a source profile/u,
    );
    for (const table of Object.keys(columns)) {
      assert.equal(countRows(localDatabase, table), 0, `${table} rolled back`);
    }
  });
});

test("R2 importer refuses a target containing any pre-existing System state", async () => {
  await withTarget(async (localDatabase, directory) => {
    localDatabase.db
      .prepare(
        "INSERT INTO rev4_pairing_rate_limits (source_hash, window_started_at, attempts) VALUES (?, ?, ?)",
      )
      .run("synthetic-source", "2026-10-10T00:00:00Z", 1);
    const { stagingDirectory } = await stage(directory);

    await assert.rejects(
      importR2BusinessSnapshot(localDatabase.db, stagingDirectory, projectRef),
      /already contains System state/u,
    );
    assert.equal(countRows(localDatabase, "profiles"), 0);
  });
});
