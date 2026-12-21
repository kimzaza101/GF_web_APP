import assert from "node:assert/strict";
import test from "node:test";
import { LocalDatabase } from "../apps/api/dist/local-data/database.js";
import { EventsRepository } from "../apps/api/dist/local-data/events.repository.js";
import {
  EventCreateSchema,
  EventPatchSchema,
} from "../packages/contracts/dist/index.js";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";
const dbPath = useIsolatedRev4Database("calendar-category");
const owner = "11111111-1111-4111-8111-111111111111";
test("category migrates old events, persists across reopen and survives native-style edits with version protection", () => {
  let db = new LocalDatabase(dbPath);
  let repo = new EventsRepository(db);
  const data = {
    title: "Isolated category fixture",
    start_at: "2026-11-29T02:00:00.000Z",
    end_at: "2026-11-29T03:00:00.000Z",
  };
  const original = repo.create(owner, data);
  db.db.exec(
    "ALTER TABLE events DROP COLUMN category; PRAGMA user_version = 8",
  );
  db.db.close();
  db = new LocalDatabase(dbPath);
  repo = new EventsRepository(db);
  assert.equal(repo.getById(owner, original.id).category, "appointment");
  const changed = repo.patch(owner, original.id, { category: "important" }, 1);
  assert.equal(changed.category, "important");
  assert.throws(
    () => repo.patch(owner, original.id, { category: "work" }, 1),
    /VERSION_CONFLICT/,
  );
  repo.patch(owner, original.id, { title: "Native edit" }, 2);
  db.db.close();
  db = new LocalDatabase(dbPath);
  repo = new EventsRepository(db);
  assert.equal(repo.getById(owner, original.id).category, "important");
  assert.equal(
    repo.list(owner, data.start_at, data.end_at)[0].category,
    "important",
  );
  assert.equal(
    repo.getById("22222222-2222-4222-8222-222222222222", original.id),
    null,
  );
  assert.equal(
    EventCreateSchema.safeParse({ ...data, category: "invalid" }).success,
    false,
  );
  assert.equal(
    EventPatchSchema.safeParse({ category: "holiday", expected_version: 3 })
      .success,
    true,
  );
  db.db.close();
});
