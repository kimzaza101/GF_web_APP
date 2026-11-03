import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  bangkokDay,
  dbEnvironment,
  decryptIndex,
  encryptIndex,
  fingerprint,
  objectUrl,
  report,
} from "../lib.mjs";
import { maintenance, onlyCounts } from "../maintenance.mjs";

test("public-key-only CI can authenticate its separately encrypted incremental index", () => {
  const key = randomBytes(32).toString("hex");
  const doc = {
    format: "aria-backup-v2",
    id: "backup-20261103T010203004Z-00000000-0000-4000-8000-000000000001",
    objects: [
      {
        id: "00000000-0000-4000-8000-000000000002",
        name: "owner/private notes.txt",
        size: 3,
        sha256: "a".repeat(64),
        encrypted_sha256: "b".repeat(64),
        blob: "objects/00000000-0000-4000-8000-000000000003.age",
      },
    ],
  };
  const encrypted = encryptIndex(doc, key);
  assert.equal(encrypted.includes(Buffer.from("private notes")), false);
  assert.deepEqual(decryptIndex(encrypted, key), doc);
  assert.throws(
    () => decryptIndex(encrypted, randomBytes(32).toString("hex")),
    /authentication failed/u,
  );
  encrypted[encrypted.length - 1] ^= 1;
  assert.throws(() => decryptIndex(encrypted, key), /authentication failed/u);
});
test("database guard enforces session pooling/TLS, decodes credentials, and confines local tests", () => {
  const env = dbEnvironment(
    "postgresql://backup.p:fake%40p%3Aa@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require",
  );
  assert.equal(env.PGPASSWORD, "fake@p:a");
  assert.equal(env.PGSSLMODE, "require");
  assert.throws(
    () =>
      dbEnvironment(
        "postgresql://p:p@db.example.supabase.co:5432/postgres?sslmode=require",
      ),
    /Session pooler/u,
  );
  assert.throws(
    () =>
      dbEnvironment(
        "postgresql://p:p@aws-0-region.pooler.supabase.com:6543/postgres?sslmode=require",
      ),
    /Session pooler/u,
  );
  assert.throws(
    () =>
      dbEnvironment(
        "postgresql://p:p@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=disable",
      ),
    /TLS/u,
  );
  assert.throws(
    () =>
      dbEnvironment("postgresql://p:p@remote.invalid/postgres", {
        local: true,
      }),
    /loopback/u,
  );
  assert.equal(
    dbEnvironment("postgresql://p:p@[::1]:25432/postgres?sslmode=disable", {
      local: true,
    }).PGHOST,
    "::1",
  );
});
test("object names are escaped as segments; fingerprints detect versions and sizes", () => {
  assert.equal(
    objectUrl("https://storage.invalid", "owner/a space\nไทย.txt"),
    "https://storage.invalid/storage/v1/object/authenticated/local-files/owner/a%20space%0A%E0%B9%84%E0%B8%97%E0%B8%A2.txt",
  );
  assert.throws(
    () => objectUrl("https://storage.invalid", "owner/../escape"),
    /Unsafe/u,
  );
  const value = {
    id: "one",
    name: "owner/file",
    version: "v1",
    etag: "etag",
    size: 3,
  };
  assert.equal(fingerprint(value), fingerprint({ ...value }));
  assert.notEqual(fingerprint(value), fingerprint({ ...value, version: "v2" }));
  assert.notEqual(fingerprint(value), fingerprint({ ...value, size: 4 }));
});
test("archive same-day boundary uses Bangkok rather than UTC", () => {
  assert.equal(bangkokDay("2026-11-02T20:45:00Z"), "2026-11-03");
});
test("capacity warnings begin at exactly 80 percent for DB and Storage", () => {
  const original = console.log;
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const dbQuota = process.env.DB_QUOTA_BYTES;
  const storageQuota = process.env.STORAGE_QUOTA_BYTES;
  process.env.DB_QUOTA_BYTES = "500000000";
  process.env.STORAGE_QUOTA_BYTES = "1000000000";
  const messages = [];
  delete process.env.GITHUB_STEP_SUMMARY;
  const metrics = {
    database_bytes: 400_000_000,
    storage_bytes: 800_000_000,
    downloaded_objects: 0,
    downloaded_bytes: 0,
    month_storage_bytes: 0,
    projected_storage_bytes: 0,
    database_dump_bytes: 0,
    projected_total_bytes: 0,
    retained_sets: 14,
  };
  try {
    console.log = (value) => messages.push(value);
    report(metrics);
    assert.equal(
      messages.filter((value) => value.startsWith("::warning")).length,
      2,
    );
    messages.length = 0;
    report({
      ...metrics,
      database_bytes: 399_999_999,
      storage_bytes: 799_999_999,
    });
    assert.equal(
      messages.filter((value) => value.startsWith("::warning")).length,
      0,
    );
  } finally {
    console.log = original;
    if (summary === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = summary;
    if (dbQuota === undefined) delete process.env.DB_QUOTA_BYTES;
    else process.env.DB_QUOTA_BYTES = dbQuota;
    if (storageQuota === undefined) delete process.env.STORAGE_QUOTA_BYTES;
    else process.env.STORAGE_QUOTA_BYTES = storageQuota;
  }
});
test("maintenance wakes every five seconds, then posts exactly once and exposes counts only", async () => {
  process.env.API_BASE_URL = "https://system.invalid";
  process.env.MAINTENANCE_TOKEN = "synthetic-".repeat(5);
  let time = 0;
  let health = 0;
  let posts = 0;
  const expected = {
    memory: { purgedProjectFacts: 2 },
    runArtifacts: { runEvents: 3, toolReceipts: 1 },
    fileUploads: 0,
  };
  const result = await maintenance({
    now: () => time,
    sleep: async (ms) => {
      assert.equal(ms, 5000);
      time += ms;
    },
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, "error");
      if (url.endsWith("/health"))
        return new Response("", { status: ++health < 3 ? 503 : 200 });
      posts += 1;
      assert.equal(options.method, "POST");
      assert.equal(
        options.headers.Authorization,
        `Bearer ${process.env.MAINTENANCE_TOKEN}`,
      );
      return Response.json({ ...expected, ignored: "must not print data" });
    },
  });
  assert.deepEqual(result, expected);
  assert.equal(health, 3);
  assert.equal(posts, 1);
});
test("maintenance fails closed on wake timeout, failed POST, and non-count JSON", async () => {
  process.env.API_BASE_URL = "https://system.invalid";
  process.env.MAINTENANCE_TOKEN = "synthetic-".repeat(5);
  let time = 0;
  await assert.rejects(
    maintenance({
      windowMs: 10_000,
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      },
      fetchImpl: async () => new Response("", { status: 503 }),
    }),
    /three minutes/u,
  );
  await assert.rejects(
    maintenance({
      fetchImpl: async (url) =>
        new Response("", { status: url.endsWith("/health") ? 200 : 401 }),
    }),
    /HTTP 200/u,
  );
  assert.throws(
    () =>
      onlyCounts({
        memory: { secret: "data" },
        runArtifacts: { runEvents: 0 },
        fileUploads: 0,
      }),
    /count/u,
  );
});
