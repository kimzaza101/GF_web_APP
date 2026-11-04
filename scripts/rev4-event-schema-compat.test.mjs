import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  Rev4CoreInputSchema,
  Rev4CoreEventSchema,
  Rev4ExecuteToolRequestSchema,
  Rev4RunGrantSchema,
  Rev4ToolDefinitionSchema,
  Rev4ToolReceiptSchema,
  Rev4ToolProposalSchema,
  PersonalMemoryAutoCandidateSchema,
  REV4_READONLY_CONNECTOR_TOOLS,
} from "@secretary/contracts";
import {
  validateCoreInput,
  validateCoreEvent,
  validateRunGrant,
  validateToolProposal,
  validateToolReceipt,
} from "../infra/home-ai-gateway/src/rev4/contracts.mjs";

const SCHEMA_PATH = path.resolve(
  process.cwd(),
  "packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json",
);
const FIXTURE_DIRECTORY = path.resolve(
  process.cwd(),
  "packages/contracts/schemas/rev4/fixtures",
);
const CONTRACT_VERSION = "r4-ipc/0.2";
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
  "response.completed",
  "run.error",
]);

const contractSchema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addSchema(contractSchema);
const validateDraftCoreEvent = ajv.getSchema(
  `${contractSchema.$id}#/$defs/CoreEvent`,
);
const validateDraftCoreInput = ajv.getSchema(
  `${contractSchema.$id}#/$defs/CoreInput`,
);
const validateDraftClientInput = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ClientInput`,
);
assert.ok(
  validateDraftCoreEvent,
  "Draft 2020-12 CoreEvent schema is available",
);
assert.ok(
  validateDraftCoreInput,
  "Draft 2020-12 CoreInput schema is available",
);
assert.ok(
  validateDraftClientInput,
  "Draft 2020-12 ClientInput schema is available",
);
const validateDraftToolProposal = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ToolProposal`,
);
const validateDraftToolDefinition = ajv.getSchema(
  `${contractSchema.$id}#/$defs/ToolDefinition`,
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
const validateDraftAutoMemoryCandidate = ajv.getSchema(
  `${contractSchema.$id}#/$defs/PersonalMemoryAutoCandidate`,
);
assert.ok(validateDraftToolProposal, "Draft ToolProposal schema is available");
assert.ok(
  validateDraftToolDefinition,
  "Draft ToolDefinition schema is available",
);
assert.ok(validateDraftRunGrant, "Draft RunGrant schema is available");
assert.ok(validateDraftToolReceipt, "Draft ToolReceipt schema is available");
assert.ok(
  validateDraftExecuteToolRequest,
  "Draft ExecuteToolRequest schema is available",
);
assert.ok(
  validateDraftAutoMemoryCandidate,
  "Draft automatic Memory candidate schema is available",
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
      utteranceId: RUN_ID,
      chunkId: OTHER_ID,
      chunkIndex: 0,
      mime: "audio/wav",
      sampleRate: 24000,
      durationMs: 250,
    }),
    envelope("memory.candidate", {
      candidateId: OTHER_ID,
      kind: "preference",
      sourceMessageIds: [RUN_ID],
      validFrom: "2026-10-10T02:00:00Z",
      action: "stored",
      reason: "accepted",
      memoryId: OTHER_ID,
    }),
    envelope("response.completed", { messageId: OTHER_ID }),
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
        ...base[8],
        data: { ...base[8].data, code: "SERVICE_UNAVAILABLE" },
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
    contractVersion: "r4-ipc/0.2",
    issuer: "rev4-system",
    audience: "rev4-ai-core",
    runId: RUN_ID,
    requestId: OTHER_ID,
    ownerId: RUN_ID,
    deviceId: OTHER_ID,
    epoch: 1,
    tools: ["agenda.today.read"],
    serviceScopes: ["agenda.today.read"],
    toolBudget: 3,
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
    assert.equal(
      validateCoreEvent(event),
      true,
      `Gateway runtime rejects valid event ${index} (${event.type})`,
    );
  }

  for (const { name, value } of invalid) {
    const draftAccepts = validateDraftCoreEvent(value);
    const runtimeAccepts = Rev4CoreEventSchema.safeParse(value).success;
    assert.equal(draftAccepts, false, `Draft 2020-12 accepts ${name}`);
    assert.equal(runtimeAccepts, false, `runtime Zod accepts ${name}`);
    assert.throws(
      () => validateCoreEvent(value),
      { code: "CONTRACT_MISMATCH" },
      `Gateway runtime accepts ${name}`,
    );
  }
});

test("R4-IPC automatic Memory schema agrees for supported kinds and quote bounds", () => {
  const candidates = [
    {
      kind: "preference",
      key: "preference:กาแฟดำ",
      value: "ผมชอบกาแฟดำ",
      evidence: "ผมชอบกาแฟดำ",
      confidence: 0.99,
      source_conversation_id: RUN_ID,
      source_message_id: OTHER_ID,
      source_run_id: RUN_ID,
      valid_from: "2026-10-10T03:00:00.000Z",
    },
    {
      kind: "project",
      key: "project:alpha",
      value: "โปรเจกต์ของฉัน Alpha ใช้ Angular",
      evidence: "โปรเจกต์ของฉัน Alpha ใช้ Angular",
      confidence: 0.99,
      source_conversation_id: RUN_ID,
      source_message_id: OTHER_ID,
      source_run_id: RUN_ID,
      valid_from: "2026-10-10T03:00:00.000Z",
    },
  ];
  const invalidCandidates = [
    { ...candidates[0], kind: "profile_fact", key: "profile.occupation" },
    { ...candidates[0], kind: "temporary_state" },
    { ...candidates[0], value: "x".repeat(201), evidence: "x".repeat(201) },
    { ...candidates[0], key: undefined },
  ];

  for (const candidate of candidates) {
    assert.equal(validateDraftAutoMemoryCandidate(candidate), true);
    assert.equal(
      PersonalMemoryAutoCandidateSchema.safeParse(candidate).success,
      true,
    );
  }
  for (const candidate of invalidCandidates) {
    assert.equal(validateDraftAutoMemoryCandidate(candidate), false);
    assert.equal(
      PersonalMemoryAutoCandidateSchema.safeParse(candidate).success,
      false,
    );
  }
});

test("R4-IPC Draft, shared Zod and Gateway validators agree on strict CoreInput", () => {
  const agendaFixture = JSON.parse(
    fs.readFileSync(
      path.join(FIXTURE_DIRECTORY, "agenda-read-01.json"),
      "utf8",
    ),
  );
  const coreInput = agendaFixture.coreInput;

  assert.equal(validateDraftCoreInput(coreInput), true);
  assert.equal(Rev4CoreInputSchema.safeParse(coreInput).success, true);
  assert.equal(validateCoreInput(coreInput), true);
  assert.equal(validateDraftClientInput({ text: "สวัสดี" }), true);
  assert.equal(
    validateDraftClientInput({ text: "สวัสดี", source: "text" }),
    false,
  );

  const voiceCoreInput = {
    ...coreInput,
    input: { text: "ตรวจเสียง", source: "voice", audioObjectId: OTHER_ID },
  };
  assert.equal(validateDraftCoreInput(voiceCoreInput), false);
  assert.equal(Rev4CoreInputSchema.safeParse(voiceCoreInput).success, false);
  assert.throws(
    () => validateCoreInput(voiceCoreInput),
    { code: "INVALID_ARGUMENTS" },
    "Gateway runtime rejects voice input",
  );

  const textWithAudioObject = {
    ...coreInput,
    input: { ...coreInput.input, audioObjectId: OTHER_ID },
  };
  assert.equal(validateDraftCoreInput(textWithAudioObject), false);
  assert.equal(
    Rev4CoreInputSchema.safeParse(textWithAudioObject).success,
    false,
  );
  assert.throws(() => validateCoreInput(textWithAudioObject), {
    code: "CONTRACT_MISMATCH",
  });

  const multiToolCoreInput = {
    ...coreInput,
    allowedTools: [
      {
        ...coreInput.allowedTools[0],
        publicName: "get_today_tasks",
        executorKey: "tasks.today.read",
      },
      {
        ...coreInput.allowedTools[0],
        publicName: "get_today_events",
        executorKey: "events.today.read",
      },
    ],
  };
  assert.equal(validateDraftCoreInput(multiToolCoreInput), true);
  assert.equal(Rev4CoreInputSchema.safeParse(multiToolCoreInput).success, true);
  assert.equal(validateCoreInput(multiToolCoreInput), true);

  const invalidInputs = [
    {
      name: "unknown top-level field",
      value: { ...coreInput, debug: true },
    },
    {
      name: "unknown principal field",
      value: {
        ...coreInput,
        principal: { ...coreInput.principal, tenantId: OTHER_ID },
      },
    },
    {
      name: "unknown input payload field",
      value: { ...coreInput, input: { ...coreInput.input, debug: true } },
    },
    {
      name: "unknown history field",
      value: {
        ...coreInput,
        history: [{ id: OTHER_ID, role: "assistant", text: "ok", debug: true }],
      },
    },
    {
      name: "unknown tool argument schema field",
      value: {
        ...coreInput,
        allowedTools: [
          {
            ...coreInput.allowedTools[0],
            argumentsSchema: {
              ...coreInput.allowedTools[0].argumentsSchema,
              debug: true,
            },
          },
        ],
      },
    },
    {
      name: "tool argument schema with required properties",
      value: {
        ...coreInput,
        allowedTools: [
          {
            ...coreInput.allowedTools[0],
            argumentsSchema: {
              ...coreInput.allowedTools[0].argumentsSchema,
              required: ["taskId"],
            },
          },
        ],
      },
    },
    {
      name: "invalid ISO calendar date in timestamp",
      value: {
        ...coreInput,
        referenceNow: "2026-02-30T02:00:00Z",
        deadlineAt: "2026-03-03T02:10:00Z",
      },
    },
  ];

  for (const { name, value } of invalidInputs) {
    assert.equal(validateDraftCoreInput(value), false, `Draft accepts ${name}`);
    assert.equal(
      Rev4CoreInputSchema.safeParse(value).success,
      false,
      `shared Zod accepts ${name}`,
    );
    assert.throws(
      () => validateCoreInput(value),
      { code: "CONTRACT_MISMATCH" },
      `Gateway runtime accepts ${name}`,
    );
  }

  for (const invalidField of [
    { timezone: "Mars/Olympus" },
    { locale: "not_a_locale" },
  ]) {
    const value = { ...coreInput, ...invalidField };
    assert.equal(validateDraftCoreInput(value), true);
    assert.equal(Rev4CoreInputSchema.safeParse(value).success, true);
    assert.throws(() => validateCoreInput(value), {
      code: "INVALID_ARGUMENTS",
    });
  }
});

test("R4-IPC Draft and runtime schemas agree for SystemPort grants, proposals and receipts", () => {
  const { grant, proposal, request } = systemPortFixtures();
  const coreInput = {
    runId: grant.runId,
    requestId: grant.requestId,
    principal: { ownerId: grant.ownerId, deviceId: grant.deviceId },
    epoch: grant.epoch,
    referenceNow: "2026-10-10T02:01:00Z",
    allowedTools: [{ executorKey: proposal.executorKey }],
  };

  assert.equal(validateDraftRunGrant(grant), true);
  assert.equal(Rev4RunGrantSchema.safeParse(grant).success, true);
  assert.equal(validateRunGrant(grant, coreInput), true);
  assert.equal(validateDraftToolProposal(proposal), true);
  assert.equal(Rev4ToolProposalSchema.safeParse(proposal).success, true);
  assert.equal(validateToolProposal(proposal), true);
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
  assert.throws(() => validateRunGrant(grantWithInvalidSignature, coreInput), {
    code: "CONTRACT_MISMATCH",
  });

  const grantWithUnpairedScope = {
    ...grant,
    serviceScopes: [...grant.serviceScopes, "memory.search"],
  };
  assert.equal(validateDraftRunGrant(grantWithUnpairedScope), false);
  assert.equal(
    Rev4RunGrantSchema.safeParse(grantWithUnpairedScope).success,
    false,
  );
  assert.throws(() => validateRunGrant(grantWithUnpairedScope, coreInput), {
    code: "UNAUTHORIZED",
  });

  const grantWithExtraKey = { ...grant, debug: true };
  assert.equal(Rev4RunGrantSchema.safeParse(grantWithExtraKey).success, false);
  assert.throws(() => validateRunGrant(grantWithExtraKey, coreInput), {
    code: "CONTRACT_MISMATCH",
  });

  const proposalWithExtraKey = { ...proposal, debug: true };
  assert.equal(validateDraftToolProposal(proposalWithExtraKey), false);
  assert.equal(
    Rev4ToolProposalSchema.safeParse(proposalWithExtraKey).success,
    false,
  );
  assert.throws(() => validateToolProposal(proposalWithExtraKey), {
    code: "CONTRACT_MISMATCH",
  });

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
  assert.equal(validateToolReceipt(agendaFixture.toolReceipt), true);

  const receiptWithLeakedId = structuredClone(agendaFixture.toolReceipt);
  receiptWithLeakedId.data.tasks[0].id = OTHER_ID;
  assert.equal(validateDraftToolReceipt(receiptWithLeakedId), false);
  assert.equal(
    Rev4ToolReceiptSchema.safeParse(receiptWithLeakedId).success,
    false,
  );
  assert.throws(() => validateToolReceipt(receiptWithLeakedId), {
    code: "CONTRACT_MISMATCH",
  });

  const receiptWithWriteEffect = {
    ...agendaFixture.toolReceipt,
    effect: "write",
  };
  assert.equal(validateDraftToolReceipt(receiptWithWriteEffect), false);
  assert.equal(
    Rev4ToolReceiptSchema.safeParse(receiptWithWriteEffect).success,
    false,
  );
  assert.throws(() => validateToolReceipt(receiptWithWriteEffect), {
    code: "CONTRACT_MISMATCH",
  });
});

test("R4-IPC grants and receipts bind each read-only connector to its own schemas", () => {
  const connectorCases = [
    {
      executorKey: "plugin.google-calendar.read",
      arguments: {
        startAt: "2026-10-12T00:00:00Z",
        endAt: "2026-10-13T00:00:00Z",
      },
      data: { items: [], truncated: false },
    },
    {
      executorKey: "plugin.gmail.read",
      arguments: { query: "is:unread" },
      data: { messages: [], truncated: false },
    },
    {
      executorKey: "plugin.google-drive.read",
      arguments: { query: "name contains 'report'" },
      data: { files: [], truncated: false },
    },
    {
      executorKey: "plugin.moodle.read",
      arguments: {
        dueFrom: "2026-10-12T00:00:00Z",
        dueBefore: "2026-10-19T00:00:00Z",
      },
      data: { assignments: [], truncated: false },
    },
  ];
  const { grant: baseGrant } = systemPortFixtures();

  for (const connectorCase of connectorCases) {
    const registeredTool = REV4_READONLY_CONNECTOR_TOOLS.find(
      (tool) => tool.executorKey === connectorCase.executorKey,
    );
    assert.ok(registeredTool);
    const { pluginId, ...definition } = registeredTool;
    assert.ok(pluginId);
    assert.equal(validateDraftToolDefinition(definition), true);
    assert.equal(Rev4ToolDefinitionSchema.safeParse(definition).success, true);

    const grant = {
      ...baseGrant,
      tools: [connectorCase.executorKey],
      serviceScopes: [connectorCase.executorKey],
    };
    assert.equal(validateDraftRunGrant(grant), true);
    assert.equal(Rev4RunGrantSchema.safeParse(grant).success, true);

    const proposal = {
      runId: RUN_ID,
      epoch: 1,
      stepId: OTHER_ID,
      executorKey: connectorCase.executorKey,
      schemaVersion: "1",
      arguments: connectorCase.arguments,
    };
    assert.equal(validateDraftToolProposal(proposal), true);
    assert.equal(Rev4ToolProposalSchema.safeParse(proposal).success, true);
    assert.equal(validateToolProposal(proposal), true);

    const receipt = {
      runId: RUN_ID,
      stepId: OTHER_ID,
      receiptId: "90000000-0000-4000-8000-000000000004",
      executorKey: connectorCase.executorKey,
      status: "succeeded",
      effect: "read",
      data: connectorCase.data,
    };
    assert.equal(validateDraftToolReceipt(receipt), true);
    assert.equal(Rev4ToolReceiptSchema.safeParse(receipt).success, true);
    assert.equal(validateToolReceipt(receipt), true);
  }

  const wrongProviderReceipt = {
    runId: RUN_ID,
    stepId: OTHER_ID,
    receiptId: "90000000-0000-4000-8000-000000000004",
    executorKey: "plugin.moodle.read",
    status: "succeeded",
    effect: "read",
    data: { messages: [], truncated: false },
  };
  assert.equal(validateDraftToolReceipt(wrongProviderReceipt), false);
  assert.equal(
    Rev4ToolReceiptSchema.safeParse(wrongProviderReceipt).success,
    false,
  );
  assert.throws(() => validateToolReceipt(wrongProviderReceipt), {
    code: "CONTRACT_MISMATCH",
  });
});

test("the current R4-IPC v0.2 JSON Schema is exported by the contracts package", () => {
  const packageSchemaUrl = new URL(
    import.meta.resolve("@secretary/contracts/rev4/r4-ipc-0.2.schema.json"),
  );
  assert.equal(
    fs.readFileSync(packageSchemaUrl, "utf8"),
    fs.readFileSync(SCHEMA_PATH, "utf8"),
  );
});
