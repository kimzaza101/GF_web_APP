import assert from "node:assert/strict";
import test from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";

const { HealthController } =
  await import("../apps/api/dist/health.controller.js");
const { PostgresDatabase } =
  await import("../apps/api/dist/local-data/postgres-database.js");

function useDatabase(get) {
  PostgresDatabase.setInstance({ get });
  test.after(() => PostgresDatabase.setInstance(null));
}

test("health remains a liveness check and does not probe the database", () => {
  let probes = 0;
  useDatabase(async () => {
    probes += 1;
    throw new Error("database should not be queried by liveness");
  });

  assert.equal(new HealthController().health().status, "ok");
  assert.equal(probes, 0);
});

test("readiness reports the Postgres probe and fails closed if it fails", async () => {
  useDatabase(async (sql) => {
    assert.equal(sql, "SELECT 1 AS ready");
    return { ready: 1 };
  });
  assert.deepEqual((await new HealthController().ready()).checks, {
    localDatabase: "ok",
  });

  useDatabase(async () => {
    throw new Error("simulated unavailable database");
  });
  await assert.rejects(
    () => new HealthController().ready(),
    (error) =>
      error instanceof ServiceUnavailableException &&
      error.getStatus() === 503 &&
      error.message === "Database is unavailable.",
  );
});
