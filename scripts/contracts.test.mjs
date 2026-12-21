import assert from "node:assert/strict";
import test from "node:test";

const {
  ApiHealthResponseSchema,
  ApiReadinessResponseSchema,
  DevicePairingCodeSchema,
  DeviceSessionSchema,
  ProfilePatchSchema,
  ProfileSchema,
  ReminderCreateSchema,
  ReminderSchema,
  Rev4ConversationMessageSchema,
  Rev4ConversationSummarySchema,
  Rev4CoreEventSchema,
  REV4_AUDIO_OBJECT_MAX_BYTES,
  REV4_AUDIO_RELAY_CHUNK_BYTES,
  Rev4AudioRelayChunkSchema,
  Rev4RunCancelResponseSchema,
  Rev4RunSubmitResponseSchema,
  Rev4RunStatusSchema,
  TaskCreateSchema,
  TaskPatchSchema,
  extractAutomaticMemoryCandidate,
  validateAutomaticMemoryCandidate,
} = await import("../packages/contracts/dist/index.js");

test("canonical run status metadata is strict and does not accept ownership or fabricated state", () => {
  const value = {
    id: "10000000-0000-4000-8000-000000000001",
    conversationId: "10000000-0000-4000-8000-000000000002",
    state: "cancelled",
    deadlineAt: "2026-10-14T00:10:00.000Z",
    errorCode: null,
    createdAt: "2026-10-14T00:00:00.000Z",
    updatedAt: "2026-10-14T00:00:01.000Z",
    terminalAt: "2026-10-14T00:00:01.000Z",
  };
  assert.deepEqual(Rev4RunStatusSchema.parse(value), value);
  for (const change of [
    { ownerId: "private" },
    { state: "invented" },
    { terminalAt: "yesterday" },
    { errorCode: "x".repeat(129) },
  ]) {
    assert.equal(
      Rev4RunStatusSchema.safeParse({ ...value, ...change }).success,
      false,
    );
  }
});

test("audio relay chunks require exact bounded offsets, lengths, and digests", () => {
  const chunk = {
    version: 1,
    audioId: "10000000-0000-4000-8000-000000000001",
    index: 0,
    offset: 0,
    chunkCount: 1,
    totalBytes: 44,
    chunkByteLength: 44,
    audioSha256: "a".repeat(64),
    chunkSha256: "b".repeat(64),
    audioBase64: "A".repeat(60),
  };
  assert.equal(Rev4AudioRelayChunkSchema.parse(chunk).audioId, chunk.audioId);
  assert.equal(REV4_AUDIO_RELAY_CHUNK_BYTES, 512 * 1024);
  assert.equal(REV4_AUDIO_OBJECT_MAX_BYTES, 8 * 1024 * 1024);
  assert.equal(
    Rev4AudioRelayChunkSchema.safeParse({
      ...chunk,
      offset: 1,
    }).success,
    false,
  );
  assert.equal(
    Rev4AudioRelayChunkSchema.safeParse({
      ...chunk,
      extra: "rejected",
    }).success,
    false,
  );
});

test("automatic Memory fast path captures direct first-person preferences", () => {
  const identity = {
    conversationId: "10000000-0000-4000-8000-000000000010",
    messageId: "10000000-0000-4000-8000-000000000011",
    runId: "10000000-0000-4000-8000-000000000012",
    referenceNow: "2026-10-10T03:00:00.000Z",
  };
  assert.equal(
    extractAutomaticMemoryCandidate({ text: "ผมชอบกาแฟดำ", ...identity })
      ?.value,
    "ผมชอบกาแฟดำ",
  );
  assert.equal(
    extractAutomaticMemoryCandidate({ text: "I prefer green tea", ...identity })
      ?.value,
    "I prefer green tea",
  );

  for (const text of [
    "เพื่อนบอกว่าผมชอบกาแฟดำ",
    "My friend said I like coffee",
    "I told you I like coffee",
    '"ผมชอบกาแฟดำ"',
    "ช่วยจำว่า ผมชอบกาแฟดำ",
    "จำไว้ว่า I like coffee",
  ]) {
    assert.equal(
      extractAutomaticMemoryCandidate({ text, ...identity }),
      null,
      `must not auto-store embedded, quoted, or explicit staging intent: ${text}`,
    );
  }
});

test("automatic Memory policy accepts supported preferences and owned projects only", () => {
  const identity = {
    source_conversation_id: "10000000-0000-4000-8000-000000000010",
    source_message_id: "10000000-0000-4000-8000-000000000011",
    source_run_id: "10000000-0000-4000-8000-000000000012",
    valid_from: "2026-10-10T03:00:00.000Z",
    confidence: 0.99,
  };
  const preferenceText = "ผมชอบกาแฟดำ";
  assert.equal(
    validateAutomaticMemoryCandidate(
      {
        ...identity,
        kind: "preference",
        key: "preference.like",
        value: preferenceText,
        evidence: preferenceText,
      },
      preferenceText,
    ),
    "accepted",
  );

  const profileText = "ผมทำงานเป็นวิศวกร";
  assert.equal(
    validateAutomaticMemoryCandidate(
      {
        ...identity,
        kind: "profile_fact",
        key: "profile.occupation",
        value: profileText,
        evidence: profileText,
      },
      profileText,
    ),
    "unsupported_evidence",
    "profile retention has not been approved for automatic capture",
  );

  const projectText = "โปรเจกต์ของฉัน Alpha AI ใช้ Angular";
  assert.equal(
    validateAutomaticMemoryCandidate(
      {
        ...identity,
        kind: "project",
        key: "project:alpha-ai",
        value: projectText,
        evidence: projectText,
      },
      projectText,
    ),
    "accepted",
  );
  assert.equal(
    validateAutomaticMemoryCandidate(
      {
        ...identity,
        kind: "project",
        key: "project:beta",
        value: projectText,
        evidence: projectText,
      },
      projectText,
    ),
    "unsupported_evidence",
    "System must reject a project key the user did not state",
  );
  assert.equal(
    validateAutomaticMemoryCandidate(
      {
        ...identity,
        kind: "preference",
        key: "preference.like",
        value: "ผมเป็นวิศวกร",
        evidence: profileText,
      },
      profileText,
    ),
    "unsupported_evidence",
    "System stores the exact supported source span, not a paraphrase",
  );
});

test("health contract accepts a healthy API response", () => {
  assert.equal(
    ApiHealthResponseSchema.safeParse({
      status: "ok",
      service: "api",
      timestamp: "2026-10-07T03:00:00.000Z",
    }).success,
    true,
  );
});

test("readiness contract identifies the local database check explicitly", () => {
  assert.equal(
    ApiReadinessResponseSchema.safeParse({
      status: "ready",
      service: "api",
      checks: { localDatabase: "ok" },
      timestamp: "2026-10-10T03:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    ApiReadinessResponseSchema.safeParse({
      status: "ready",
      service: "api",
      checks: { localDatabase: "failed", databasePath: "D:/private.db" },
      timestamp: "2026-10-10T03:00:00.000Z",
    }).success,
    false,
  );
});

test("device session contract accepts credentials and rejects uncontracted fields", () => {
  const session = {
    accessToken: "a".repeat(43),
    refreshToken: "r".repeat(43),
    accessExpiresAt: "2026-10-10T03:15:00.000Z",
    refreshExpiresAt: "2026-11-09T03:00:00.000Z",
    sessionId: "a22bf364-1d74-4887-a24c-3a2d90c0f77d",
    userId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    ownerId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    deviceId: "d88a4e1c-7315-4fac-a05d-27ee4596a21c",
  };
  assert.equal(DeviceSessionSchema.safeParse(session).success, true);
  assert.equal(
    DeviceSessionSchema.safeParse({ ...session, refresh_token: "leak" })
      .success,
    false,
  );
});

test("device pairing-code contract accepts only a six digit code and expiry", () => {
  const pairing = {
    code: "314159",
    expiresAt: "2026-10-12T08:00:00.000Z",
  };
  assert.equal(DevicePairingCodeSchema.safeParse(pairing).success, true);
  assert.equal(
    DevicePairingCodeSchema.safeParse({ ...pairing, ownerId: "leak" }).success,
    false,
  );
  assert.equal(
    DevicePairingCodeSchema.safeParse({ ...pairing, code: "12" }).success,
    false,
  );
});

test("task create contract rejects user supplied ownership fields", () => {
  assert.equal(
    TaskCreateSchema.safeParse({ title: "เตรียมสไลด์", user_id: "not-allowed" })
      .success,
    false,
  );
});

test("task dates are explicit and cannot be silently combined", () => {
  assert.equal(
    TaskCreateSchema.safeParse({
      title: "เตรียมสไลด์",
      due_date: "2026-10-08",
      due_at: "2026-10-08T12:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(TaskPatchSchema.safeParse({}).success, false);
});

test("profile updates accept valid preferences and reject invalid timezones or ownership", () => {
  assert.equal(
    ProfilePatchSchema.safeParse({ timezone: "Asia/Bangkok", locale: "th-TH" })
      .success,
    true,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ timezone: "Not/A-Timezone" }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ id: "forbidden" }).success,
    false,
  );
});

test("profile updates reject empty patches and invalid display_names", () => {
  assert.equal(ProfilePatchSchema.safeParse({}).success, false);
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: "" }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: "a".repeat(81) }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: null }).success,
    true,
  );
});

test("profile response contract requires server-owned identity and timestamps", () => {
  assert.equal(
    ProfileSchema.safeParse({
      id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      display_name: "Kim",
      avatar_url: null,
      timezone: "Asia/Bangkok",
      locale: "th-TH",
      created_at: "2026-10-07T03:00:00.000Z",
      updated_at: "2026-10-07T03:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    ProfileSchema.safeParse({ id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af" })
      .success,
    false,
  );
});

test("reminder contract requires an ISO time and paired target reference", () => {
  assert.equal(
    ReminderCreateSchema.safeParse({
      title: "เตือนประชุม",
      remind_at: "2026-10-10T09:00:00+07:00",
    }).success,
    true,
  );
  assert.equal(
    ReminderCreateSchema.safeParse({
      title: "เตือนประชุม",
      remind_at: "พรุ่งนี้เช้า",
    }).success,
    false,
  );
  assert.equal(
    ReminderCreateSchema.safeParse({
      title: "เตือนงาน",
      remind_at: "2026-10-10T09:00:00Z",
      target_type: "task",
    }).success,
    false,
  );
  assert.equal(
    ReminderCreateSchema.safeParse({
      title: "เตือนงาน",
      remind_at: "2026-10-10T09:00:00Z",
      target_type: "task",
      target_id: "not-a-uuid",
    }).success,
    false,
  );
  assert.equal(
    ReminderSchema.safeParse({
      id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      user_id: "d8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      title: "เตือนประชุม",
      remind_at: "2026-10-10T02:00:00.000Z",
      status: "pending",
      target_type: null,
      target_id: null,
      created_at: "2026-10-09T00:00:00.000Z",
      updated_at: "2026-10-09T00:00:00.000Z",
    }).success,
    true,
  );
});

test("Rev4 conversation client contracts match persisted server response fields", () => {
  const conversationId = "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af";
  const runId = "d8ac0d49-6fb5-4f72-9c64-c9db1cb517af";
  assert.equal(
    Rev4ConversationSummarySchema.safeParse({
      id: conversationId,
      title: "บทสนทนา",
      createdAt: "2026-10-10T00:00:00.000Z",
      updatedAt: "2026-10-10T00:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    Rev4ConversationMessageSchema.safeParse({
      id: "a8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      conversationId,
      runId,
      role: "assistant",
      content: "ข้อความที่บันทึกไว้",
      createdAt: "2026-10-10T00:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    Rev4ConversationMessageSchema.safeParse({
      id: "a8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      conversationId,
      runId,
      role: "assistant",
      text: "client's old incompatible field",
      createdAt: "2026-10-10T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    Rev4RunSubmitResponseSchema.safeParse({
      runId,
      messageId: "b8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      state: "accepted",
      replayed: false,
    }).success,
    true,
  );
  assert.equal(
    Rev4RunCancelResponseSchema.safeParse({ cancelled: true }).success,
    true,
  );
  assert.equal(
    Rev4CoreEventSchema.safeParse({
      contractVersion: "r4-ipc/0.2",
      runId,
      epoch: 1,
      seq: 1,
      type: "text.delta",
      data: { text: "สวัสดี" },
    }).success,
    true,
  );
  assert.equal(
    Rev4CoreEventSchema.safeParse({
      contractVersion: "r4-ipc/0.2",
      runId,
      epoch: 1,
      seq: 1,
      type: "text.delta",
      data: { text: "" },
    }).success,
    false,
  );
  assert.equal(
    Rev4CoreEventSchema.safeParse({
      contractVersion: "r4-ipc/0.2",
      runId,
      epoch: 1,
      seq: 1,
      type: "text.delta",
      data: { text: "สวัสดี", html: "<script>" },
    }).success,
    false,
  );
});
