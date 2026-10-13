import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

import { ownerSnapshotToCopySql } from "./render-r2-owner-copy.mjs";
import { hasVerifiedR2ExportProvenance } from "./r2-export-provenance.mjs";

const projectRef = "abcdefghijklmnopqrst";
const exportedAt = "2026-10-10T03:00:00.000Z";
const projectRoot = process.cwd();
const ownerId = "10000000-0000-4000-8000-000000000001";
const otherUserId = "10000000-0000-4000-8000-000000000002";
const baseSnapshot = {
  owner_user_matches: 1,
  postgres_major: 17,
  counts: { profiles: 1, tasks: 1, events: 1, notes: 1 },
  rows: {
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
        idempotency_key: "synthetic-import-key-01",
        idempotency_hash: "a".repeat(64),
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
  },
};

async function withStaging(run) {
  const root = path.resolve(projectRoot, ".cache", "test-dbs", "r2-owner-copy");
  fs.mkdirSync(root, { recursive: true });
  const directory = fs.mkdtempSync(path.join(root, "stage-"));
  assert.ok(path.resolve(directory).startsWith(`${root}${path.sep}`));
  try {
    return await run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test("Owner snapshot formatter emits importer-compatible escaped COPY data", async () => {
  const snapshot = structuredClone(baseSnapshot);
  const sql = ownerSnapshotToCopySql(snapshot);
  assert.match(sql, /^SET client_encoding = 'UTF8';/u);
  assert.match(sql, /COPY "public"\."profiles"/u);
  assert.match(sql, /\\t/u);
  assert.match(sql, /\\n/u);

  const { stageR2BusinessCopySql } =
    await import("../apps/api/dist/local-data/r2-business-import.js");
  await withStaging(async (directory) => {
    const manifest = await stageR2BusinessCopySql(
      Readable.from([sql]),
      path.join(directory, "staged"),
      projectRef,
      exportedAt,
    );
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(manifest.tables).map(([table, value]) => [
          table,
          value.count,
        ]),
      ),
      snapshot.counts,
    );
    const stagedTask = JSON.parse(
      fs.readFileSync(path.join(directory, "staged", "tasks.ndjson"), "utf8"),
    );
    assert.equal(stagedTask.description, snapshot.rows.tasks[0].description);
  });
});

test("Owner snapshot formatter rejects ambiguous, multi-profile, and cross-owner data", () => {
  const multipleOwners = structuredClone(baseSnapshot);
  multipleOwners.owner_user_matches = 2;
  assert.throws(
    () => ownerSnapshotToCopySql(multipleOwners),
    /snapshot is invalid/u,
  );

  const multipleProfiles = structuredClone(baseSnapshot);
  multipleProfiles.rows.profiles.push({
    ...multipleProfiles.rows.profiles[0],
    id: otherUserId,
  });
  multipleProfiles.counts.profiles = 2;
  assert.throws(
    () => ownerSnapshotToCopySql(multipleProfiles),
    /exactly one profile/u,
  );

  const crossOwnerTask = structuredClone(baseSnapshot);
  crossOwnerTask.rows.tasks[0].user_id = otherUserId;
  assert.throws(
    () => ownerSnapshotToCopySql(crossOwnerTask),
    /references another profile/u,
  );
});

test("Owner snapshot formatter rejects count, schema, and PostgreSQL version drift", () => {
  const countMismatch = structuredClone(baseSnapshot);
  countMismatch.counts.notes = 0;
  assert.throws(
    () => ownerSnapshotToCopySql(countMismatch),
    /do not match their count/u,
  );

  const unexpectedField = structuredClone(baseSnapshot);
  unexpectedField.rows.profiles[0].email = "must-not-export@example.invalid";
  assert.throws(
    () => ownerSnapshotToCopySql(unexpectedField),
    /unexpected field mapping/u,
  );

  const wrongPostgres = structuredClone(baseSnapshot);
  wrongPostgres.postgres_major = 16;
  assert.throws(
    () => ownerSnapshotToCopySql(wrongPostgres),
    /snapshot is invalid/u,
  );
});

test("R2 manifest provenance accepts Owner-query and legacy pg_dump modes truthfully", () => {
  const fingerprint = "b".repeat(64);
  const ownerManifest = {
    source_mode: "owner-filtered-supabase-cli-query-v1",
    postgres_major: 17,
    pg_dump_version: null,
    format:
      "Owner-filtered Supabase CLI JSON query rendered as PostgreSQL plain SQL COPY, four R2 business tables",
    owner_snapshot_sha256_before: fingerprint,
    owner_snapshot_sha256_after: fingerprint,
  };
  assert.equal(hasVerifiedR2ExportProvenance(ownerManifest), true);

  const legacyManifest = {
    postgres_major: 17,
    pg_dump_version: "pg_dump (PostgreSQL) 17.11",
    format: "PostgreSQL plain SQL COPY, data-only, four R2 business tables",
  };
  assert.equal(hasVerifiedR2ExportProvenance(legacyManifest), true);

  assert.equal(
    hasVerifiedR2ExportProvenance({
      ...ownerManifest,
      pg_dump_version: "pg_dump (PostgreSQL) 17.11",
    }),
    false,
  );
  assert.equal(
    hasVerifiedR2ExportProvenance({
      ...ownerManifest,
      owner_snapshot_sha256_after: "c".repeat(64),
    }),
    false,
  );
  assert.equal(
    hasVerifiedR2ExportProvenance({
      ...ownerManifest,
      source_mode: "unreviewed-query-mode",
    }),
    false,
  );
});
