import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createClient } from "@supabase/supabase-js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const TOMBSTONE_PAGE_SIZE = 500;
const TOMBSTONE_MAX_ROWS = 100_000;

export const REV4_RECOVERY_TOMBSTONE_RPC = Symbol(
  "REV4_RECOVERY_TOMBSTONE_RPC",
);

export interface RecoveryTombstoneRpcClient {
  rpc(
    functionName: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface RecoveryConversationTombstone {
  ownerId: string;
  tombstoneId: string;
  conversationId: string;
  createdAt: string;
  appliedAt: string | null;
}

export function createRecoveryTombstoneRpcClient(): RecoveryTombstoneRpcClient | null {
  const url = process.env["SUPABASE_URL"]?.trim();
  const secretKey = process.env["SUPABASE_SECRET_KEY"]?.trim();
  if (!url || !secretKey || secretKey.startsWith("sb_publishable_")) {
    return null;
  }
  const client = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  return {
    rpc: (functionName, args) =>
      client.rpc(functionName, args as never) as unknown as PromiseLike<{
        data: unknown;
        error: unknown;
      }>,
  };
}

@Injectable()
export class Rev4RecoveryTombstonesService {
  constructor(
    @Inject(REV4_RECOVERY_TOMBSTONE_RPC)
    private readonly client: RecoveryTombstoneRpcClient | null,
  ) {}

  async recordConversationDeletion(
    ownerId: string,
    conversationId: string,
  ): Promise<void> {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    await this.invokeBoolean("ai_recovery_record_conversation_deletion", {
      p_owner_id: ownerId,
      p_conversation_id: conversationId,
    });
  }

  async listConversationDeletions(
    ownerId: string,
  ): Promise<RecoveryConversationTombstone[]> {
    this.assertUuid(ownerId, "ownerId");
    const result: RecoveryConversationTombstone[] = [];
    const seenConversationIds = new Set<string>();
    let afterCreatedAt: string | null = null;
    let afterConversationId: string | null = null;
    for (
      let page = 0;
      page <= TOMBSTONE_MAX_ROWS / TOMBSTONE_PAGE_SIZE;
      page += 1
    ) {
      const parsed = await this.listConversationDeletionPage(
        ownerId,
        afterCreatedAt,
        afterConversationId,
        TOMBSTONE_PAGE_SIZE,
      );
      for (const tombstone of parsed) {
        const key = tombstone.conversationId.toLowerCase();
        if (seenConversationIds.has(key)) {
          throw new ServiceUnavailableException(
            "Recovery tombstone pagination did not advance.",
          );
        }
        seenConversationIds.add(key);
        result.push(tombstone);
      }
      if (result.length > TOMBSTONE_MAX_ROWS) {
        throw new ServiceUnavailableException(
          "Recovery tombstone count exceeded the safe restore limit.",
        );
      }
      if (parsed.length < TOMBSTONE_PAGE_SIZE) return result;
      const last = parsed.at(-1);
      if (!last) break;
      afterCreatedAt = last.createdAt;
      afterConversationId = last.conversationId;
    }
    throw new ServiceUnavailableException(
      "Recovery tombstone count exceeded the safe restore limit.",
    );
  }

  async listConversationDeletionPage(
    ownerId: string,
    afterCreatedAt: string | null,
    afterConversationId: string | null,
    limit: number,
  ): Promise<RecoveryConversationTombstone[]> {
    this.assertUuid(ownerId, "ownerId");
    if (
      (afterCreatedAt === null) !== (afterConversationId === null) ||
      (afterCreatedAt !== null &&
        !Number.isFinite(Date.parse(afterCreatedAt))) ||
      (afterConversationId !== null &&
        !UUID_PATTERN.test(afterConversationId)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > TOMBSTONE_PAGE_SIZE
    ) {
      throw new ServiceUnavailableException(
        "Recovery tombstone cursor is invalid.",
      );
    }
    const data = await this.invoke("ai_recovery_list_conversation_deletions", {
      p_owner_id: ownerId,
      p_after_created_at: afterCreatedAt,
      p_after_conversation_id: afterConversationId,
      p_limit: limit,
    });
    if (!Array.isArray(data) || data.length > limit) {
      throw new ServiceUnavailableException(
        "Recovery tombstone service returned an invalid response.",
      );
    }
    return data.map((row) => this.parseTombstone(ownerId, row));
  }

  async markConversationDeletionApplied(
    ownerId: string,
    conversationId: string,
  ): Promise<void> {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    await this.invokeBoolean("ai_recovery_mark_conversation_deletion_applied", {
      p_owner_id: ownerId,
      p_conversation_id: conversationId,
    });
  }

  async markConversationDeletionsApplied(
    ownerId: string,
    conversationIds: string[],
  ): Promise<void> {
    this.assertUuid(ownerId, "ownerId");
    if (
      !Array.isArray(conversationIds) ||
      conversationIds.length < 1 ||
      conversationIds.length > TOMBSTONE_PAGE_SIZE ||
      conversationIds.some(
        (conversationId) => !UUID_PATTERN.test(conversationId),
      ) ||
      new Set(conversationIds.map((id) => id.toLowerCase())).size !==
        conversationIds.length
    ) {
      throw new ServiceUnavailableException(
        "Recovery tombstone batch is invalid.",
      );
    }
    const data = await this.invoke(
      "ai_recovery_mark_conversation_deletions_applied",
      { p_owner_id: ownerId, p_conversation_ids: conversationIds },
    );
    if (data !== conversationIds.length) {
      throw new ServiceUnavailableException(
        "Recovery tombstone batch was not fully acknowledged.",
      );
    }
  }

  async releaseConversationDeletion(
    ownerId: string,
    conversationId: string,
    allOlderBackupsRetired: boolean,
  ): Promise<void> {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    if (allOlderBackupsRetired !== true) {
      throw new ServiceUnavailableException(
        "All older recovery backups must be deleted or rotated before release.",
      );
    }
    await this.invokeBoolean(
      "ai_recovery_release_conversation_deletion_for_owner",
      {
        p_owner_id: ownerId,
        p_conversation_id: conversationId,
        p_all_older_backups_retired: true,
      },
    );
  }

  private async invokeBoolean(
    functionName: string,
    args: Record<string, unknown>,
  ): Promise<void> {
    const data = await this.invoke(functionName, args);
    if (data !== true) {
      throw new ServiceUnavailableException(
        "Recovery tombstone operation was not acknowledged.",
      );
    }
  }

  private async invoke(
    functionName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    if (!this.client) {
      if (process.env["NODE_ENV"] === "test") {
        if (functionName === "ai_recovery_list_conversation_deletions") {
          return [];
        }
        return true;
      }
      throw new ServiceUnavailableException(
        "Recovery tombstone service is not configured.",
      );
    }
    let result: { data: unknown; error: unknown };
    try {
      result = await this.client.rpc(functionName, args);
    } catch {
      throw new ServiceUnavailableException(
        "Recovery tombstone service is unavailable.",
      );
    }
    if (result.error) {
      throw new ServiceUnavailableException(
        "Recovery tombstone operation failed.",
      );
    }
    return result.data;
  }

  private parseTombstone(
    ownerId: string,
    value: unknown,
  ): RecoveryConversationTombstone {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ServiceUnavailableException(
        "Recovery tombstone service returned an invalid row.",
      );
    }
    const row = value as Record<string, unknown>;
    if (
      typeof row["owner_id"] !== "string" ||
      row["owner_id"].toLowerCase() !== ownerId.toLowerCase() ||
      typeof row["tombstone_id"] !== "string" ||
      !UUID_PATTERN.test(row["tombstone_id"]) ||
      typeof row["conversation_id"] !== "string" ||
      !UUID_PATTERN.test(row["conversation_id"]) ||
      typeof row["created_at"] !== "string" ||
      !Number.isFinite(Date.parse(row["created_at"])) ||
      (row["applied_at"] !== null &&
        (typeof row["applied_at"] !== "string" ||
          !Number.isFinite(Date.parse(row["applied_at"]))))
    ) {
      throw new ServiceUnavailableException(
        "Recovery tombstone service returned an invalid row.",
      );
    }
    return {
      ownerId: row["owner_id"],
      tombstoneId: row["tombstone_id"],
      conversationId: row["conversation_id"],
      createdAt: row["created_at"],
      appliedAt: row["applied_at"],
    };
  }

  private assertUuid(value: string, label: string): void {
    if (!UUID_PATTERN.test(value)) {
      throw new ServiceUnavailableException(
        `Recovery tombstone ${label} is invalid.`,
      );
    }
  }
}
