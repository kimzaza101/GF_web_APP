// Run with `npm run test:rev4:c0:system` so the API consumer is freshly compiled first.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");

import { Rev4RunsService } from "../apps/api/dist/assistant-runtime/rev4-runs.service.js";
import { createGatewayApp } from "../infra/home-ai-gateway/src/app.mjs";
import { loadConfig } from "../infra/home-ai-gateway/src/config.mjs";
import {
  FakeModelProvider,
  FakeSystemPort,
} from "../infra/home-ai-gateway/src/rev4/index.mjs";

const CONVERSATION_ID = "90000000-0000-4000-8000-000000000001";
const OWNER_ID = "90000000-0000-4000-8000-000000000002";
const DEVICE_ID = "90000000-0000-4000-8000-000000000003";

test("Rev4 System rejects voice/audio-object input before contacting Core", async () => {
  const systemRuns = new Rev4RunsService();
  await assert.rejects(
    systemRuns.executeRun(
      {
        conversationId: CONVERSATION_ID,
        input: { text: "ทดสอบ", source: "voice" },
      },
      OWNER_ID,
      DEVICE_ID,
    ),
    /R4-IPC v0.2 accepts text input only\./,
  );
  await assert.rejects(
    systemRuns.executeRun(
      {
        conversationId: CONVERSATION_ID,
        input: { text: "ทดสอบ", audioObjectId: "opaque-audio-id" },
      },
      OWNER_ID,
      DEVICE_ID,
    ),
    /R4-IPC v0.2 accepts text input only\./,
  );
  await assert.rejects(
    systemRuns.executeRun(
      {
        conversationId: CONVERSATION_ID,
        input: { text: "ทดสอบ" },
        enableAudio: true,
      },
      OWNER_ID,
      DEVICE_ID,
    ),
    /Audio output is disabled or missing a paired session\./,
  );
});

test("Rev4 System fails closed when the Gateway bearer token is absent", async () => {
  const oldGatewayToken = process.env["AI_GATEWAY_TOKEN"];
  delete process.env["AI_GATEWAY_TOKEN"];

  try {
    const systemRuns = new Rev4RunsService();
    await assert.rejects(
      systemRuns.executeRun(
        {
          conversationId: CONVERSATION_ID,
          input: { text: "วันนี้มีอะไรบ้าง" },
        },
        OWNER_ID,
        DEVICE_ID,
      ),
      /AI_GATEWAY_TOKEN must be configured with at least 32 bytes\./,
    );
  } finally {
    if (oldGatewayToken === undefined) delete process.env["AI_GATEWAY_TOKEN"];
    else process.env["AI_GATEWAY_TOKEN"] = oldGatewayToken;
  }
});

test("Rev4 C0 System-run service ↔ Node Gateway cross-check uses the read-only agenda slice", async () => {
  const secret = "c0-crosscheck-only-token-32-byte-minimum";
  const fakeSystemPort = new FakeSystemPort();
  const fakeModelProvider = new FakeModelProvider();
  const config = loadConfig({ GATEWAY_TOKEN: secret, PORT: "0" });
  const { server } = createGatewayApp(config, {
    systemPort: fakeSystemPort,
    modelProvider: fakeModelProvider,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const oldGatewayUrl = process.env["AI_GATEWAY_URL"];
  const oldGatewayToken = process.env["AI_GATEWAY_TOKEN"];
  process.env["AI_GATEWAY_URL"] = `http://127.0.0.1:${server.address().port}`;
  process.env["AI_GATEWAY_TOKEN"] = secret;

  try {
    const systemRuns = new Rev4RunsService();
    const observedEvents = [];
    const result = await systemRuns.executeRun(
      {
        conversationId: CONVERSATION_ID,
        input: { text: "วันนี้มีอะไรบ้าง" },
        enableAudio: false,
      },
      OWNER_ID,
      DEVICE_ID,
      (event) => observedEvents.push(event),
    );

    assert.equal(fakeSystemPort.executedToolCount, 1);
    assert.ok(result.events.length >= 4);
    assert.deepEqual(observedEvents, result.events);
    assert.equal(result.events.at(-1).type, "run.state");
    assert.equal(result.events.at(-1).data.state, "completed");
    assert.equal(result.events[0].runId, result.runId);
    assert.equal(result.events[0].contractVersion, "r4-ipc/0.2");
    assert.deepEqual(
      result.events.map((event) => event.seq),
      result.events.map((_event, index) => index + 1),
    );
    const proposal = result.events.find(
      (event) => event.type === "tool.proposal",
    );
    assert.equal(proposal.data.executorKey, "agenda.today.read");
    assert.deepEqual(proposal.data.arguments, {});
    assert.ok(result.events.some((event) => event.type === "text.final"));
    assert.ok(
      !result.events.some((event) =>
        ["audio.chunk", "memory.candidate"].includes(event.type),
      ),
    );
  } finally {
    if (oldGatewayUrl === undefined) delete process.env["AI_GATEWAY_URL"];
    else process.env["AI_GATEWAY_URL"] = oldGatewayUrl;
    if (oldGatewayToken === undefined) delete process.env["AI_GATEWAY_TOKEN"];
    else process.env["AI_GATEWAY_TOKEN"] = oldGatewayToken;
    await new Promise((resolve) => server.close(resolve));
  }
});
