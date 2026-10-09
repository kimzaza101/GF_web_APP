import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createGatewayApp } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";
import { FakeSystemPort, FakeModelProvider } from "../src/rev4/index.mjs";

test("Rev4 Gateway Endpoints: POST /internal/rev4/runs streams NDJSON events and handles cancellation", async () => {
  const secret = "test-rev4-secret-token";
  const fakeSystem = new FakeSystemPort();
  const fakeModel = new FakeModelProvider({
    tokens: ["สวัสดีค่ะ ", "วันนี้มีนัดหมาย ", "2 รายการค่ะ"],
  });

  const config = loadConfig({
    GATEWAY_TOKEN: secret,
    PORT: "0",
  });

  const { server } = createGatewayApp(
    config,
    {
      systemPort: fakeSystem,
      modelProvider: fakeModel,
    }
  );

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Missing auth
    const unauthRes = await fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coreInput: {}, grant: {} }),
    });
    assert.equal(unauthRes.status, 401);

    const fixturePath = path.resolve("packages/contracts/schemas/rev4/fixtures/agenda-read-01.json");
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
    const { coreInput, grant } = fixture;
    const runId = coreInput.runId;

    const runRes = await fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ coreInput, grant }),
    });

    assert.equal(runRes.status, 200);
    assert.ok(runRes.headers.get("content-type").includes("application/x-ndjson"));

    const text = await runRes.text();
    const lines = text.trim().split("\n").filter(Boolean);
    const events = lines.map((l) => JSON.parse(l));

    assert.ok(events.length >= 3);
    assert.equal(events[0].type, "run.state");
    assert.equal(events[0].data.state, "accepted");
    assert.equal(events[events.length - 1].type, "run.state");
    assert.equal(events[events.length - 1].data.state, "completed");

    // 3. Cancel endpoint (idempotent when run not active)
    const cancelRes = await fetch(`${baseUrl}/internal/rev4/runs/${runId}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
      },
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.ok, true);
    assert.equal(cancelJson.cancelled, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
