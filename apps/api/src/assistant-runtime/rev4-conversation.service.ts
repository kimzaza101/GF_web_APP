import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Rev4ConversationRepository } from "./rev4-conversation.repository.js";
import { Rev4RunsService } from "./rev4-runs.service.js";

interface RunPrincipal {
  ownerId: string;
  deviceId: string;
  sessionId: string;
}

@Injectable()
export class Rev4ConversationService {
  private readonly logger = new Logger(Rev4ConversationService.name);

  constructor(
    private readonly repository: Rev4ConversationRepository,
    private readonly coreRuns: Rev4RunsService,
  ) {}

  async recoverInterruptedRuns(): Promise<{
    failed: number;
    completed: number;
  }> {
    const recovered = await this.repository.recoverInterruptedRuns();
    if (recovered.failed + recovered.completed > 0) {
      this.logger.warn(
        `Startup recovery terminalized ${recovered.failed} interrupted runs and completed ${recovered.completed} runs with saved final text.`,
      );
    }
    return recovered;
  }

  async createConversation(ownerId: string) {
    return await this.repository.createConversation(ownerId);
  }

  async listConversations(ownerId: string) {
    return await this.repository.listConversations(ownerId);
  }

  async deleteConversation(ownerId: string, conversationId: string) {
    const activeRunIds = await this.repository.beginDeleteConversation(
      ownerId,
      conversationId,
    );
    for (const runId of activeRunIds) {
      try {
        await this.coreRuns.cancelRun(runId);
      } catch {
        // The System-side terminal state is authoritative even if Core is offline.
      }
    }
    const deletedMemories = await this.repository.purgeDeletedConversation(
      ownerId,
      conversationId,
    );
    return { success: true as const, id: conversationId, deletedMemories };
  }

  async listMessages(ownerId: string, conversationId: string) {
    return await this.repository.listMessages(ownerId, conversationId);
  }

  async getCompletedAssistantMessage(
    ownerId: string,
    conversationId: string,
    messageId: string,
  ) {
    return await this.repository.getCompletedAssistantMessage(
      ownerId,
      conversationId,
      messageId,
    );
  }

  async submitMessage(
    principal: RunPrincipal,
    conversationId: string,
    idempotencyKey: string,
    text: string,
    enableAudio = false,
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
    const result = await this.repository.createRun({
      ownerId: principal.ownerId,
      deviceId: principal.deviceId,
      conversationId,
      idempotencyKey,
      inputHash,
      text,
    });
    if (result.created) {
      setImmediate(() => {
        void this.executeRun(
          result.run,
          text,
          enableAudio,
          principal.sessionId,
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

  async getRun(ownerId: string, runId: string) {
    return await this.repository.getRun(ownerId, runId);
  }

  async listEvents(ownerId: string, runId: string, afterSequence: number) {
    return await this.repository.listEvents(ownerId, runId, afterSequence);
  }

  async cancelRun(
    ownerId: string,
    runId: string,
  ): Promise<{ cancelled: boolean }> {
    const cancelled = await this.repository.cancelRun(ownerId, runId);
    if (cancelled) await this.coreRuns.cancelRun(runId);
    return { cancelled };
  }

  async cancelRunsForSession(sessionId: string): Promise<number> {
    const activeRuns = this.coreRuns.getActiveRunsForSession(sessionId);
    let cancelled = 0;
    for (const run of activeRuns) {
      if (await this.repository.cancelRun(run.ownerId, run.runId)) {
        cancelled += 1;
        await this.coreRuns.cancelRun(run.runId);
      }
    }
    return cancelled;
  }

  private async executeRun(
    run: Awaited<ReturnType<Rev4ConversationRepository["getRun"]>>,
    text: string,
    enableAudio: boolean,
    sessionId: string,
  ): Promise<void> {
    try {
      if (
        (await this.repository.getRun(run.ownerId, run.id)).state !== "accepted"
      )
        return;
      const history = await this.repository.history(
        run.ownerId,
        run.conversationId,
        run.userMessageId,
      );
      let appended = Promise.resolve();
      await this.coreRuns.executeRun(
        {
          conversationId: run.conversationId,
          input: { text },
          enableAudio,
        },
        run.ownerId,
        run.deviceId,
        (event) => {
          // Keep appends in emit order; a failure surfaces once the run ends.
          appended = appended.then(async () => {
            await this.repository.appendEvent(run.id, event);
          });
        },
        undefined,
        {
          runId: run.id,
          requestId: run.requestId,
          messageId: run.userMessageId,
          history,
          sessionId,
        },
      );
      await appended;
    } catch {
      // Runtime errors are stored as bounded status/event data; request content and
      // provider errors are deliberately not written to logs or receipts.
      await this.repository.failRun(run.id);
    }
  }
}
