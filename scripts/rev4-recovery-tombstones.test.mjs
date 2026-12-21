import assert from "node:assert/strict";
import test from "node:test";

import {
  Rev4RecoveryTombstonePageSchema,
  Rev4RecoveryTombstoneReleaseRequestSchema,
  Rev4RecoveryTombstoneReleaseResponseSchema,
} from "../packages/contracts/dist/index.js";
import { Rev4RecoveryTombstonesService } from "../apps/api/dist/assistant-runtime/rev4-recovery-tombstones.service.js";
import { Rev4ConversationService } from "../apps/api/dist/assistant-runtime/rev4-conversation.service.js";

const ownerId = "11111111-1111-4111-8111-111111111111";
const conversationId = "22222222-2222-4222-8222-222222222222";
const tombstoneId = "33333333-3333-4333-8333-333333333333";

test("shared tombstone contracts allow metadata only and require release confirmation", () => {
  const tombstone = {
    tombstoneId,
    conversationId,
    createdAt: "2026-10-13T09:00:00.000Z",
    appliedAt: null,
  };
  assert.equal(
    Rev4RecoveryTombstonePageSchema.safeParse([tombstone]).success,
    true,
  );
  assert.equal(
    Rev4RecoveryTombstonePageSchema.safeParse([
      { ...tombstone, content: "must not cross the System API" },
    ]).success,
    false,
  );
  assert.equal(
    Rev4RecoveryTombstoneReleaseRequestSchema.safeParse({
      allOlderBackupsRetired: true,
    }).success,
    true,
  );
  assert.equal(
    Rev4RecoveryTombstoneReleaseRequestSchema.safeParse({
      allOlderBackupsRetired: false,
    }).success,
    false,
  );
  assert.equal(
    Rev4RecoveryTombstoneReleaseRequestSchema.safeParse({
      allOlderBackupsRotated: true,
    }).success,
    false,
  );
  assert.equal(
    Rev4RecoveryTombstoneReleaseResponseSchema.safeParse({
      success: true,
      conversationId,
    }).success,
    true,
  );
});

test("tombstone RPC writes, enumerates all retained rows, and acknowledges replay", async () => {
  const calls = [];
  const client = {
    async rpc(functionName, args) {
      calls.push({ functionName, args });
      if (functionName === "ai_recovery_record_conversation_deletion") {
        return { data: true, error: null };
      }
      if (functionName === "ai_recovery_list_conversation_deletions") {
        return {
          data: [
            {
              owner_id: ownerId,
              tombstone_id: tombstoneId,
              conversation_id: conversationId,
              created_at: "2026-10-13T09:00:00.000Z",
              applied_at: "2026-10-13T09:01:00.000Z",
            },
          ],
          error: null,
        };
      }
      if (functionName === "ai_recovery_mark_conversation_deletion_applied") {
        return { data: true, error: null };
      }
      throw new Error("unexpected RPC");
    },
  };
  const service = new Rev4RecoveryTombstonesService(client);

  await service.recordConversationDeletion(ownerId, conversationId);
  const listed = await service.listConversationDeletions(ownerId);
  await service.markConversationDeletionApplied(ownerId, conversationId);

  assert.deepEqual(listed, [
    {
      ownerId,
      tombstoneId,
      conversationId,
      createdAt: "2026-10-13T09:00:00.000Z",
      appliedAt: "2026-10-13T09:01:00.000Z",
    },
  ]);
  assert.deepEqual(
    calls.map(({ functionName }) => functionName),
    [
      "ai_recovery_record_conversation_deletion",
      "ai_recovery_list_conversation_deletions",
      "ai_recovery_mark_conversation_deletion_applied",
    ],
  );
  assert.equal(calls[1].args.p_owner_id, ownerId);
  assert.equal(calls[0].args.p_conversation_id, conversationId);
});

test("tombstone enumeration follows keyset pages without omitting retained rows", async () => {
  const rows = Array.from({ length: 501 }, (_, index) => {
    const suffix = String(index).padStart(12, "0");
    return {
      owner_id: ownerId,
      tombstone_id: `33333333-3333-4333-8333-${suffix}`,
      conversation_id: `22222222-2222-4222-8222-${suffix}`,
      created_at: "2026-10-13T09:00:00.000000Z",
      applied_at: index % 2 === 0 ? "2026-10-13T09:01:00.000000Z" : null,
    };
  });
  const calls = [];
  const service = new Rev4RecoveryTombstonesService({
    async rpc(_functionName, args) {
      calls.push(args);
      const after = args.p_after_conversation_id;
      const eligible = after
        ? rows.filter((row) => row.conversation_id > after)
        : rows;
      return { data: eligible.slice(0, args.p_limit), error: null };
    },
  });

  const tombstones = await service.listConversationDeletions(ownerId);

  assert.equal(tombstones.length, 501);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].p_limit, 500);
  assert.equal(calls[1].p_after_conversation_id, rows[499].conversation_id);
  assert.equal(tombstones.at(-1).conversationId, rows[500].conversation_id);
});

test("applied markers are acknowledged in bounded, duplicate-free batches", async () => {
  const ids = [conversationId, "55555555-5555-4555-8555-555555555555"];
  const calls = [];
  const service = new Rev4RecoveryTombstonesService({
    async rpc(functionName, args) {
      calls.push({ functionName, args });
      return { data: args.p_conversation_ids.length, error: null };
    },
  });

  await service.markConversationDeletionsApplied(ownerId, ids);

  assert.equal(
    calls[0].functionName,
    "ai_recovery_mark_conversation_deletions_applied",
  );
  assert.deepEqual(calls[0].args.p_conversation_ids, ids);
  await assert.rejects(
    service.markConversationDeletionsApplied(ownerId, [
      conversationId,
      conversationId,
    ]),
    /batch is invalid/u,
  );
});

test("paired System tombstone page and release RPCs stay owner-scoped", async () => {
  const calls = [];
  const service = new Rev4RecoveryTombstonesService({
    async rpc(functionName, args) {
      calls.push({ functionName, args });
      if (functionName === "ai_recovery_list_conversation_deletions") {
        return {
          data: [
            {
              owner_id: ownerId,
              tombstone_id: tombstoneId,
              conversation_id: conversationId,
              created_at: "2026-10-13T09:00:00.000Z",
              applied_at: "2026-10-13T09:01:00.000Z",
            },
          ],
          error: null,
        };
      }
      return { data: true, error: null };
    },
  });

  const page = await service.listConversationDeletionPage(
    ownerId,
    null,
    null,
    500,
  );
  await service.releaseConversationDeletion(ownerId, conversationId, true);

  assert.equal(page.length, 1);
  assert.equal(calls[0].args.p_owner_id, ownerId);
  assert.equal(
    calls[1].functionName,
    "ai_recovery_release_conversation_deletion_for_owner",
  );
  assert.equal(calls[1].args.p_owner_id, ownerId);
  assert.equal(calls[1].args.p_all_older_backups_retired, true);
  await assert.rejects(
    service.releaseConversationDeletion(ownerId, conversationId, false),
    /must be deleted or rotated/u,
  );
  assert.equal(calls.length, 2);
});

test("tombstone RPC fails closed on owner mismatch and malformed rows", async () => {
  const service = new Rev4RecoveryTombstonesService({
    async rpc() {
      return {
        data: [
          {
            owner_id: "44444444-4444-4444-8444-444444444444",
            tombstone_id: tombstoneId,
            conversation_id: conversationId,
            created_at: "2026-10-13T09:00:00.000Z",
            applied_at: null,
          },
        ],
        error: null,
      };
    },
  });

  await assert.rejects(
    service.listConversationDeletions(ownerId),
    /invalid row/u,
  );
  await assert.rejects(
    service.recordConversationDeletion(ownerId, "not-a-uuid"),
    /conversationId is invalid/u,
  );
});

test("tombstone RPC errors never fall back to an unprotected local delete", async () => {
  const service = new Rev4RecoveryTombstonesService({
    async rpc() {
      return { data: null, error: new Error("fixture unavailable") };
    },
  });
  await assert.rejects(
    service.recordConversationDeletion(ownerId, conversationId),
    /operation failed/u,
  );
});

test("System writes the hosted tombstone before deleting local conversation data", async () => {
  const sequence = [];
  const repository = {
    hasConversation: () => true,
    beginDeleteConversation: () => {
      sequence.push("begin-local-delete");
      return [];
    },
    purgeDeletedConversation: () => {
      sequence.push("purge-local-content");
      return 0;
    },
  };
  const tombstones = {
    recordConversationDeletion: async () => sequence.push("record-hosted"),
    markConversationDeletionApplied: async () => sequence.push("mark-applied"),
  };
  const service = new Rev4ConversationService(
    repository,
    { cancelRun: async () => {} },
    tombstones,
  );

  await service.deleteConversation(ownerId, conversationId);

  assert.deepEqual(sequence, [
    "record-hosted",
    "begin-local-delete",
    "purge-local-content",
    "mark-applied",
  ]);
});

test("System does not locally delete when the hosted tombstone write fails", async () => {
  const sequence = [];
  const repository = {
    hasConversation: () => true,
    beginDeleteConversation: () => {
      sequence.push("begin-local-delete");
      return [];
    },
    purgeDeletedConversation: () => {
      sequence.push("purge-local-content");
      return 0;
    },
  };
  const service = new Rev4ConversationService(
    repository,
    {},
    {
      recordConversationDeletion: async () => {
        sequence.push("record-hosted");
        throw new Error("fixture unavailable");
      },
      markConversationDeletionApplied: async () =>
        sequence.push("mark-applied"),
    },
  );

  await assert.rejects(
    service.deleteConversation(ownerId, conversationId),
    /fixture unavailable/u,
  );
  assert.deepEqual(sequence, ["record-hosted"]);
});

test("System replays applied as well as pending tombstones on a restored profile", async () => {
  const sequence = [];
  const repository = {
    hasConversation: () => true,
    beginDeleteConversation: () => {
      sequence.push("begin-local-delete");
      return [];
    },
    purgeDeletedConversation: () => {
      sequence.push("purge-local-content");
      return 0;
    },
  };
  const service = new Rev4ConversationService(
    repository,
    {},
    {
      listConversationDeletions: async () => [
        {
          ownerId,
          tombstoneId,
          conversationId,
          createdAt: "2026-10-13T09:00:00.000Z",
          appliedAt: "2026-10-13T09:01:00.000Z",
        },
      ],
      markConversationDeletionsApplied: async (_owner, ids) =>
        sequence.push(`mark-applied:${ids.length}`),
    },
  );

  const replay = await service.replayRecoveryTombstones(ownerId);

  assert.deepEqual(replay, {
    success: true,
    tombstonesChecked: 1,
    replayed: 1,
  });
  assert.deepEqual(sequence, [
    "begin-local-delete",
    "purge-local-content",
    "mark-applied:1",
  ]);
});
