import assert from "node:assert/strict";
import test from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";

const { HealthController } =
  await import("../apps/api/dist/health.controller.js");

test("health remains a liveness check and does not probe the database", () => {
  let probes = 0;
  const controller = new HealthController({
    db: {
      prepare() {
        probes += 1;
        throw new Error("database should not be queried by liveness");
      },
    },
  });

  assert.equal(controller.health().status, "ok");
  assert.equal(probes, 0);
});

test("readiness reports the local SQLite probe and fails closed if it fails", () => {
  const healthy = new HealthController({
    db: {
      prepare(sql) {
        assert.equal(sql, "SELECT 1 AS ready");
        return { get: () => ({ ready: 1 }) };
      },
    },
  });
  assert.deepEqual(healthy.ready().checks, { localDatabase: "ok" });

  const unavailable = new HealthController({
    db: {
      prepare() {
        throw new Error("simulated unavailable database");
      },
    },
  });
  assert.throws(
    () => unavailable.ready(),
    (error) =>
      error instanceof ServiceUnavailableException &&
      error.getStatus() === 503 &&
      error.message === "Local database is unavailable.",
  );
});
