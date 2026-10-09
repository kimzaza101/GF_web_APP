import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  Rev4CoreEventSchema,
  Rev4ExecuteToolRequestSchema,
  Rev4RunGrantSchema,
  Rev4ToolReceiptSchema,
  Rev4ToolProposalSchema,
} from "@secretary/contracts";

const SCHEMA_PATH = path.resolve(
  process.cwd(),
  "packages/contracts/schemas/rev4/r4-ipc-0.1.schema.json",
);
const FIXTURE_DIRECTORY = path.resolve(
  process.cwd(),
  "packages/contracts/schemas/rev4/fixtures",
);
const CONTRACT_VERSION = "r4-ipc/0.1";
const RUN_ID = "90000000-0000-4000-8000-000000000001";
const OTHER_ID = "90000000-0000-4000-8000-000000000002";
const KNOWN_EVENT_TYPES = new Set([
  "run.state",
  "text.delta",
  "text.final",
  "tool.proposal",
  "behavior.intent",
  "audio.chunk",
  "memory.candidate",
  "run.error",
]);

const contractSchema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(contractSchema);
const validateDraftCoreEvent = ajv.getSchema(
  `${contractSchema.$id}#/$defs/CoreEvent`,
);
assert.ok(
  validateDraftCoreEvent,
  "Draft 2020-12 CoreEvent schema is available",
);
const validateDraftToolProposal = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ToolProposal`,
);
const validateDraftRunGrant = ajv.getSchema(
  `${contractSchema.$id}#/$defs/RunGrant`,
);
const validateDraftToolReceipt = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ToolReceipt`,
);
const validateDraftExecuteToolRequest = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ExecuteToolRequest`,
);
assert.ok(validateDraftToolProposal, "Draft ToolProposal schema is available");
assert.ok(validateDraftRunGrant, "Draft RunGrant schema is available");
assert.ok(validateDraftToolReceipt, "Draft ToolReceipt schema is available");
assert.ok(
  validateDraftExecuteToolRequest,
  "Draft ExecuteToolRequest schema is available",
);

function envelope(type, data, seq = 1) {
  return {
    contractVersion: CONTRACT_VERSION,
    runId: RUN_ID,
    epoch: 1,
    seq,
    type,
    data,
  };
}

function collectFixtureEvents(value, events = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectFixtureEvents(item, events);
    return events;
  }
  if (!value || typeof value !== "object") return events;

  if (
    value.contractVersion === CONTRACT_VERSION &&
    KNOWN_EVENT_TYPES.has(value.type)
  ) {
    events.push(value);
  }
  for (const child of Object.values(value)) {
    collectFixtureEvents(child, events);
  }
  return events;
}

function fixtureEvents() {
  return fs
    .readdirSync(FIXTURE_DIRECTORY)
    .filter((filename) => filename.endsWith(".json"))
    .flatMap((filename) =>
      collectFixtureEvents(
        JSON.parse(
          fs.readFileSync(path.join(FIXTURE_DIRECTORY, filename), "utf8"),
        ),
      ),
    );
}

function representativeEvents() {
  const emotionWeights = Object.fromEntries(
    [
      "neutral",
      "happy",
      "excited",
      "thinking",
      "worried",
      "annoyed",
      "shy",
      "sad",
      "sleepy",
      "surprised",
    ].map((emotion) => [emotion, emotion === "thinking" ? 1 : 0]),
  );

  return [
    envelope("run.state", { state: "accepted" }),
    envelope("text.delta", { text: "สวัสดี" }),
    envelope("text.final", { text: "" }),
    envelope("tool.proposal", {
      runId: RUN_ID,
      epoch: 1,
      stepId: OTHER_ID,
      executorKey: "agenda.today.read",
      schemaVersion: "1",
      arguments: {},
    }),
    envelope("behavior.intent", {
      intent: {
        state: "thinking",
        primaryEmotion: "thinking",
        emotionWeights,
        intensity: 0.5,
        speaking: false,
        target: {},
        transitionMs: 100,
        priority: 1,
      },
    }),
    envelope("audio.chunk", {
      audioObjectId: OTHER_ID,
      chunkIndex: 0,
      mime: "audio/wav",
      sampleRate: 24000,
      durationMs: 250,
    }),
    envelope("memory.candidate", {
      candidateId: OTHER_ID,
      value: "ฉันชอบกาแฟ",
      kind: "preference",
      sourceMessageIds: [RUN_ID],
      validFrom: "2026-10-10T02:00:00Z",
    }),
    envelope("run.error", { code: "MODEL_UNAVAILABLE", retryable: true }),
  ];
}

function invalidCases() {
  const base = representativeEvents();
  return [
    {
      name: "invalid event sequence number",
      value: { ...base[0], seq: 0 },
    },
    {
      name: "unknown envelope property",
      value: { ...base[0], debug: true },
    },
    {
      name: "empty text delta",
      value: { ...base[1], data: { text: "" } },
    },
    {
      name: "unsupported tool proposal",
      value: {
        ...base[3],
        data: { ...base[3].data, executorKey: "tasks.create" },
      },
    },
    {
      name: "invalid behavior emotion",
      value: {
        ...base[4],
        data: {
          intent: { ...base[4].data.intent, primaryEmotion: "surreal" },
        },
      },
    },
    {
      name: "audio sample rate below minimum",
      value: { ...base[5], data: { ...base[5].data, sampleRate: 1000 } },
    },
    {
      name: "duplicate memory source message IDs",
      value: {
        ...base[6],
        data: { ...base[6].data, sourceMessageIds: [RUN_ID, RUN_ID] },
      },
    },
    {
      name: "non-canonical error code",
      value: {
        ...base[7],
        data: { ...base[7].data, code: "SERVICE_UNAVAILABLE" },
      },
    },
  ];
}

function systemPortFixtures() {
  const proposal = {
    runId: RUN_ID,
    epoch: 1,
    stepId: OTHER_ID,
    executorKey: "agenda.today.read",
    schemaVersion: "1",
    arguments: {},
  };
  const grant = {
    issuer: "rev4-system",
    audience: "rev4-ai-core",
    runId: RUN_ID,
    requestId: OTHER_ID,
    ownerId: RUN_ID,
    deviceId: OTHER_ID,
    epoch: 1,
    tools: ["agenda.today.read"],
    serviceScopes: ["agenda.today.read"],
    issuedAt: "2026-10-10T02:00:00Z",
    expiresAt: "2026-10-10T02:10:00Z",
    jti: "90000000-0000-4000-8000-000000000003",
    keyId: "draft-key-1",
    signature: `ed25519:${"A".repeat(86)}`,
  };
  return { grant, proposal, request: { grant, proposal } };
}

test("R4-IPC Draft 2020-12 and runtime Zod CoreEvent schemas agree", () => {
  const fixtures = fixtureEvents();
  const representatives = representativeEvents();
  const invalid = invalidCases();
  const allValid = [...fixtures, ...representatives];
  const typeCoverage = new Set(allValid.map((event) => event.type));

  assert.deepEqual(
    [...typeCoverage].sort(),
    [...KNOWN_EVENT_TYPES].sort(),
    "fixture and representative events cover every discriminated event type",
  );

  for (const [index, event] of allValid.entries()) {
    assert.equal(
      validateDraftCoreEvent(event),
      true,
      `Draft 2020-12 rejects valid event ${index} (${event.type}): ${JSON.stringify(validateDraftCoreEvent.errors)}`,
    );
    assert.equal(
      Rev4CoreEventSchema.safeParse(event).success,
      true,
      `runtime Zod rejects valid event ${index} (${event.type})`,
    );
  }

  for (const { name, value } of invalid) {
    const draftAccepts = validateDraftCoreEvent(value);
    const runtimeAccepts = Rev4CoreEventSchema.safeParse(value).success;
    assert.equal(draftAccepts, false, `Draft 2020-12 accepts ${name}`);
    assert.equal(runtimeAccepts, false, `runtime Zod accepts ${name}`);
  }
});

test("R4-IPC Draft and runtime Zod schemas agree for SystemPort grants and proposals", () => {
  const { grant, proposal, request } = systemPortFixtures();

  assert.equal(validateDraftRunGrant(grant), true);
  assert.equal(Rev4RunGrantSchema.safeParse(grant).success, true);
  assert.equal(validateDraftToolProposal(proposal), true);
  assert.equal(Rev4ToolProposalSchema.safeParse(proposal).success, true);
  assert.equal(validateDraftExecuteToolRequest(request), true);
  assert.equal(Rev4ExecuteToolRequestSchema.safeParse(request).success, true);

  const grantWithoutSignature = { ...grant };
  delete grantWithoutSignature.signature;
  assert.equal(validateDraftRunGrant(grantWithoutSignature), false);
  assert.equal(
    Rev4RunGrantSchema.safeParse(grantWithoutSignature).success,
    false,
  );
  const grantWithInvalidSignature = { ...grant, signature: "not-signed" };
  assert.equal(validateDraftRunGrant(grantWithInvalidSignature), false);
  assert.equal(
    Rev4RunGrantSchema.safeParse(grantWithInvalidSignature).success,
    false,
  );

  const proposalWithExtraKey = { ...proposal, debug: true };
  assert.equal(validateDraftToolProposal(proposalWithExtraKey), false);
  assert.equal(
    Rev4ToolProposalSchema.safeParse(proposalWithExtraKey).success,
    false,
  );

  const agendaFixture = JSON.parse(
    fs.readFileSync(
      path.join(FIXTURE_DIRECTORY, "agenda-read-01.json"),
      "utf8",
    ),
  );
  assert.equal(validateDraftToolReceipt(agendaFixture.toolReceipt), true);
  assert.equal(
    Rev4ToolReceiptSchema.safeParse(agendaFixture.toolReceipt).success,
    true,
  );

  const receiptWithLeakedId = structuredClone(agendaFixture.toolReceipt);
  receiptWithLeakedId.data.tasks[0].id = OTHER_ID;
  assert.equal(validateDraftToolReceipt(receiptWithLeakedId), false);
  assert.equal(
    Rev4ToolReceiptSchema.safeParse(receiptWithLeakedId).success,
    false,
  );
});
