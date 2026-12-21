import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { DeviceCalendarSnapshot } from "@secretary/contracts";
import { LocalSessionService } from "../local-auth/local-session.service.js";
import { Rev4ConversationRepository } from "./rev4-conversation.repository.js";
import { Rev4RunsService } from "./rev4-runs.service.js";
import { Rev4RecoveryTombstonesService } from "./rev4-recovery-tombstones.service.js";

interface RunPrincipal {
  ownerId: string;
  deviceId: string;
  sessionId: string;
}

interface QueuedRunRecord {
  runId: string;
  ownerId: string;
  deviceId: string;
  sessionId: string;
}

@Injectable()
export class Rev4ConversationService {
  private readonly logger = new Logger(Rev4ConversationService.name);
  private readonly queuedRuns = new Map<string, QueuedRunRecord>();
  private readonly runEventWaiters = new Map<string, Set<() => void>>();

  constructor(
    private readonly repository: Rev4ConversationRepository,
    private readonly coreRuns: Rev4RunsService,
    @Inject(Rev4RecoveryTombstonesService)
    @Optional()
    private readonly recoveryTombstones?: Rev4RecoveryTombstonesService,
    @Inject(LocalSessionService)
    @Optional()
    private readonly sessions?: LocalSessionService,
  ) {}

  recoverInterruptedRuns(): { failed: number; completed: number } {
    const recovered = this.repository.recoverInterruptedRuns();
    if (recovered.failed + recovered.completed > 0) {
      this.logger.warn(
        `Startup recovery terminalized ${recovered.failed} interrupted runs and completed ${recovered.completed} runs with saved final text.`,
      );
    }
    return recovered;
  }

  createConversation(ownerId: string) {
    return this.repository.createConversation(ownerId);
  }

  listConversations(ownerId: string) {
    return this.repository.listConversations(ownerId);
  }

  listRecoveryTombstonePage(
    ownerId: string,
    afterCreatedAt: string | null,
    afterConversationId: string | null,
    limit: number,
  ) {
    return this.requireRecoveryTombstones().listConversationDeletionPage(
      ownerId,
      afterCreatedAt,
      afterConversationId,
      limit,
    );
  }

  async releaseRecoveryTombstone(
    ownerId: string,
    conversationId: string,
    allOlderBackupsRetired: boolean,
  ) {
    await this.requireRecoveryTombstones().releaseConversationDeletion(
      ownerId,
      conversationId,
      allOlderBackupsRetired,
    );
    return { success: true as const, conversationId };
  }

  async deleteConversation(ownerId: string, conversationId: string) {
    if (!this.repository.hasConversation(ownerId, conversationId)) {
      throw new NotFoundException("Conversation not found.");
    }
    await this.requireRecoveryTombstones().recordConversationDeletion(
      ownerId,
      conversationId,
    );
    const activeRunIds = this.repository.beginDeleteConversation(
      ownerId,
      conversationId,
    );
    for (const runId of activeRunIds) {
      this.queuedRuns.delete(runId);
      try {
        await this.coreRuns.cancelRun(runId);
      } catch {
        // The System-side terminal state is authoritative even if Core is offline.
      }
    }
    const deletedMemories = this.repository.purgeDeletedConversation(
      ownerId,
      conversationId,
    );
    try {
      await this.requireRecoveryTombstones().markConversationDeletionApplied(
        ownerId,
        conversationId,
      );
    } catch {
      this.logger.warn(
        "Conversation deletion is durable locally; tombstone applied marker will be retried during recovery.",
      );
    }
    return { success: true as const, id: conversationId, deletedMemories };
  }

  async replayRecoveryTombstones(ownerId: string) {
    const tombstones =
      await this.requireRecoveryTombstones().listConversationDeletions(ownerId);
    let replayed = 0;
    const appliedConversationIds: string[] = [];
    for (const tombstone of tombstones) {
      if (tombstone.ownerId.toLowerCase() !== ownerId.toLowerCase()) {
        throw new ServiceUnavailableException(
          "Recovery tombstone owner binding is invalid.",
        );
      }
      if (this.repository.hasConversation(ownerId, tombstone.conversationId)) {
        const activeRunIds = this.repository.beginDeleteConversation(
          ownerId,
          tombstone.conversationId,
        );
        for (const runId of activeRunIds) {
          this.queuedRuns.delete(runId);
          try {
            await this.coreRuns.cancelRun(runId);
          } catch {
            // The System-side terminal state is authoritative if Core is offline.
          }
        }
        this.repository.purgeDeletedConversation(
          ownerId,
          tombstone.conversationId,
        );
        replayed += 1;
      }
      appliedConversationIds.push(tombstone.conversationId);
    }
    for (
      let offset = 0;
      offset < appliedConversationIds.length;
      offset += 500
    ) {
      await this.requireRecoveryTombstones().markConversationDeletionsApplied(
        ownerId,
        appliedConversationIds.slice(offset, offset + 500),
      );
    }
    return {
      success: true as const,
      tombstonesChecked: tombstones.length,
      replayed,
    };
  }

  listMessages(ownerId: string, conversationId: string) {
    return this.repository.listMessages(ownerId, conversationId);
  }

  getActiveRun(ownerId: string, conversationId: string) {
    return this.repository.getActiveRun(ownerId, conversationId);
  }

  getCompletedAssistantMessage(
    ownerId: string,
    conversationId: string,
    messageId: string,
  ) {
    return this.repository.getCompletedAssistantMessage(
      ownerId,
      conversationId,
      messageId,
    );
  }

  submitMessage(
    principal: RunPrincipal,
    conversationId: string,
    idempotencyKey: string,
    text: string,
    enableAudio = false,
    calendarSnapshot?: DeviceCalendarSnapshot,
  ) {
    if (!idempotencyKey || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
      throw new ConflictException(
        "Idempotency-Key must be 1 to 128 safe ASCII characters.",
      );
    }
    if (!text.trim() || Buffer.byteLength(text, "utf8") > 8192) {
      throw new ConflictException(
        "Message text must be non-empty and at most 8 KiB.",
      );
    }
    const inputHash = createHash("sha256")
      .update(JSON.stringify({ conversationId, text, enableAudio }), "utf8")
      .digest("hex");
    const result = this.repository.createRun({
      ownerId: principal.ownerId,
      deviceId: principal.deviceId,
      conversationId,
      idempotencyKey,
      inputHash,
      text,
    });
    if (result.created) {
      this.queuedRuns.set(result.run.id, {
        runId: result.run.id,
        ownerId: principal.ownerId,
        deviceId: principal.deviceId,
        sessionId: principal.sessionId,
      });
      setImmediate(() => {
        void this.executeRun(
          result.run,
          text,
          enableAudio,
          principal.sessionId,
          calendarSnapshot,
        );
      });
    }
    return {
      runId: result.run.id,
      messageId: result.run.userMessageId,
      state: result.run.state,
      replayed: !result.created,
    };
  }

  getRun(ownerId: string, runId: string) {
    return this.repository.getRun(ownerId, runId);
  }

  listEvents(
    ownerId: string,
    runId: string,
    afterSequence: number,
    limit?: number,
  ) {
    return this.repository.listEvents(ownerId, runId, afterSequence, limit);
  }

  async waitForEventBatch(
    ownerId: string,
    runId: string,
    afterSequence: number,
    limit: number,
    { waitMs = 1750, signal }: { waitMs?: number; signal?: AbortSignal } = {},
  ) {
    let run = this.getRun(ownerId, runId);
    let rows = this.listEvents(ownerId, runId, afterSequence, limit);
    if (
      rows.length > 0 ||
      !isActiveRunState(run.state) ||
      waitMs <= 0 ||
      signal?.aborted
    ) {
      return { run, rows };
    }

    // Register before the second read so an event cannot land in the gap
    // between checking SQLCipher and subscribing to the in-memory notifier.
    const waiter = this.createRunEventWaiter(runId, waitMs, signal);
    run = this.getRun(ownerId, runId);
    rows = this.listEvents(ownerId, runId, afterSequence, limit);
    if (rows.length > 0 || !isActiveRunState(run.state) || signal?.aborted) {
      waiter.cancel();
    } else {
      await waiter.promise;
    }

    return {
      run: this.getRun(ownerId, runId),
      rows: this.listEvents(ownerId, runId, afterSequence, limit),
    };
  }

  appendRunEvent(runId: string, event: unknown): boolean {
    const appended = this.repository.appendEvent(runId, event);
    if (appended) this.notifyRunEventChanged(runId);
    return appended;
  }

  async cancelRun(
    ownerId: string,
    runId: string,
  ): Promise<{ cancelled: boolean }> {
    this.queuedRuns.delete(runId);
    const cancelled = this.cancelPersistedRun(ownerId, runId);
    if (cancelled) await this.coreRuns.cancelRun(runId);
    return { cancelled };
  }

  async cancelRunsForSession(sessionId: string): Promise<number> {
    let cancelled = 0;
    const handledRunIds = new Set<string>();

    for (const [runId, queued] of this.queuedRuns.entries()) {
      if (queued.sessionId === sessionId) {
        this.queuedRuns.delete(runId);
        handledRunIds.add(runId);
        if (this.cancelPersistedRun(queued.ownerId, queued.runId)) {
          cancelled += 1;
        }
      }
    }

    const activeRuns = this.coreRuns.getActiveRunsForSession(sessionId);
    for (const run of activeRuns) {
      if (!handledRunIds.has(run.runId)) {
        handledRunIds.add(run.runId);
        if (this.cancelPersistedRun(run.ownerId, run.runId)) {
          cancelled += 1;
        }
      }
      await this.coreRuns.cancelRun(run.runId);
    }

    return cancelled;
  }

  private isSessionActive(
    sessionId: string,
    ownerId: string,
    deviceId: string,
  ): boolean {
    if (this.sessions) {
      return this.sessions.isSessionActive(sessionId, ownerId, deviceId);
    }
    if (typeof this.repository.isSessionActive === "function") {
      return this.repository.isSessionActive(sessionId, ownerId, deviceId);
    }
    return true;
  }

  private async executeRun(
    run: ReturnType<Rev4ConversationRepository["getRun"]>,
    text: string,
    enableAudio: boolean,
    sessionId: string,
    calendarSnapshot?: DeviceCalendarSnapshot,
  ): Promise<void> {
    try {
      const current = this.repository.getRun(run.ownerId, run.id);
      if (current.state !== "accepted") {
        this.queuedRuns.delete(run.id);
        return;
      }

      if (!this.isSessionActive(sessionId, run.ownerId, run.deviceId)) {
        this.queuedRuns.delete(run.id);
        this.cancelPersistedRun(run.ownerId, run.id);
        return;
      }

      const history = this.repository.history(
        run.ownerId,
        run.conversationId,
        run.userMessageId,
      );

      // Re-verify run state and session validity immediately before Core dispatch
      if (this.repository.getRun(run.ownerId, run.id).state !== "accepted") {
        this.queuedRuns.delete(run.id);
        return;
      }
      if (!this.isSessionActive(sessionId, run.ownerId, run.deviceId)) {
        this.queuedRuns.delete(run.id);
        this.cancelPersistedRun(run.ownerId, run.id);
        return;
      }

      this.queuedRuns.delete(run.id);

      await this.coreRuns.executeRun(
        {
          conversationId: run.conversationId,
          input: { text },
          enableAudio,
        },
        run.ownerId,
        run.deviceId,
        (event) => {
          this.appendRunEvent(run.id, event);
        },
        undefined,
        {
          runId: run.id,
          requestId: run.requestId,
          messageId: run.userMessageId,
          history,
          sessionId,
          calendarSnapshot,
        },
      );
    } catch {
      // Runtime errors are stored as bounded status/event data; request content and
      // provider errors are deliberately not written to logs or receipts.
      this.queuedRuns.delete(run.id);
      const current = this.repository.getRun(run.ownerId, run.id);
      if (current.state !== "cancelled" && current.state !== "completed") {
        this.repository.failRun(run.id);
        this.notifyRunEventChanged(run.id);
      }
    } finally {
      this.queuedRuns.delete(run.id);
    }
  }

  private cancelPersistedRun(ownerId: string, runId: string): boolean {
    const cancelled = this.repository.cancelRun(ownerId, runId);
    if (cancelled) this.notifyRunEventChanged(runId);
    return cancelled;
  }

  private notifyRunEventChanged(runId: string): void {
    const waiters = this.runEventWaiters.get(runId);
    if (!waiters) return;
    for (const notify of [...waiters]) notify();
  }

  private createRunEventWaiter(
    runId: string,
    waitMs: number,
    signal?: AbortSignal,
  ): { promise: Promise<void>; cancel: () => void } {
    let resolveWait!: () => void;
    let settled = false;
    const waiters = this.runEventWaiters.get(runId) ?? new Set<() => void>();
    this.runEventWaiters.set(runId, waiters);
    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      waiters.delete(finish);
      if (waiters.size === 0) this.runEventWaiters.delete(runId);
      resolveWait();
    };
    const promise = new Promise<void>((resolve) => {
      resolveWait = resolve;
    });
    waiters.add(finish);
    const timer = setTimeout(finish, Math.max(0, Math.min(2000, waitMs)));
    signal?.addEventListener("abort", finish, { once: true });
    if (signal?.aborted) finish();
    return { promise, cancel: finish };
  }

  private requireRecoveryTombstones(): Rev4RecoveryTombstonesService {
    if (this.recoveryTombstones) return this.recoveryTombstones;
    throw new ServiceUnavailableException(
      "Recovery tombstone service is not configured.",
    );
  }
}

function isActiveRunState(
  state: ReturnType<Rev4ConversationRepository["getRun"]>["state"],
): boolean {
  return state === "accepted" || state === "running";
}
