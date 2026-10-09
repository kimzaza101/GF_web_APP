import { ConflictException, Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Rev4ConversationRepository } from "./rev4-conversation.repository.js";
import { Rev4RunsService } from "./rev4-runs.service.js";

interface RunPrincipal {
  ownerId: string;
  deviceId: string;
}

@Injectable()
export class Rev4ConversationService {
  constructor(
    private readonly repository: Rev4ConversationRepository,
    private readonly coreRuns: Rev4RunsService,
  ) {}

  createConversation(ownerId: string) {
    return this.repository.createConversation(ownerId);
  }

  listConversations(ownerId: string) {
    return this.repository.listConversations(ownerId);
  }

  listMessages(ownerId: string, conversationId: string) {
    return this.repository.listMessages(ownerId, conversationId);
  }

  submitMessage(
    principal: RunPrincipal,
    conversationId: string,
    idempotencyKey: string,
    text: string,
  ) {
    if (!idempotencyKey || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
      throw new ConflictException(
        "Idempotency-Key must be 1 to 128 safe ASCII characters.",
      );
    }
    if (!text.trim() || Buffer.byteLength(text, "utf8") > 8192) {
      throw new ConflictException("Message text must be non-empty and at most 8 KiB.");
    }
    const inputHash = createHash("sha256")
      .update(JSON.stringify({ conversationId, text }), "utf8")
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
      setImmediate(() => {
        void this.executeRun(result.run, text);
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

  listEvents(ownerId: string, runId: string, afterSequence: number) {
    return this.repository.listEvents(ownerId, runId, afterSequence);
  }

  async cancelRun(ownerId: string, runId: string): Promise<{ cancelled: boolean }> {
    const cancelled = this.repository.cancelRun(ownerId, runId);
    if (cancelled) await this.coreRuns.cancelRun(runId);
    return { cancelled };
  }

  private async executeRun(
    run: ReturnType<Rev4ConversationRepository["getRun"]>,
    text: string,
  ): Promise<void> {
    try {
      const history = this.repository.history(
        run.ownerId,
        run.conversationId,
        run.userMessageId,
      );
      await this.coreRuns.executeRun(
        {
          conversationId: run.conversationId,
          input: { text, source: "text" },
        },
        run.ownerId,
        run.deviceId,
        (event) => {
          this.repository.appendEvent(run.id, event);
        },
        undefined,
        {
          runId: run.id,
          requestId: run.requestId,
          messageId: run.userMessageId,
          history,
        },
      );
    } catch {
      // Runtime errors are stored as bounded status/event data; request content and
      // provider errors are deliberately not written to logs or receipts.
      this.repository.failRun(run.id);
    }
  }
}
