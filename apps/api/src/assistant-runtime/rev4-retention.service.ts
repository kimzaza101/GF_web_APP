import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { PersonalMemoryRepository } from "../local-data/personal-memory.repository.js";
import { LocalFileRepository } from "../local-data/local-file.repository.js";
import { Rev4ConversationRepository } from "./rev4-conversation.repository.js";

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FILE_UPLOAD_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class Rev4RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(Rev4RetentionService.name);
  private timer: NodeJS.Timeout | undefined;
  private fileUploadTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly conversations: Rev4ConversationRepository,
    private readonly memories: PersonalMemoryRepository,
    private readonly files: LocalFileRepository,
  ) {}

  onModuleInit(): void {
    try {
      this.runCleanup();
    } catch {
      // The failure is logged by runCleanup; retry on the next interval.
    }
    this.timer = setInterval(() => {
      try {
        this.runCleanup();
      } catch {
        // The failure is logged by runCleanup; retry on the next interval.
      }
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
    this.fileUploadTimer = setInterval(() => {
      try {
        this.runFileUploadCleanup();
      } catch {
        // The failure is logged by runFileUploadCleanup; retry next interval.
      }
    }, FILE_UPLOAD_CLEANUP_INTERVAL_MS);
    this.fileUploadTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.fileUploadTimer) clearInterval(this.fileUploadTimer);
  }

  private runFileUploadCleanup(referenceNow = new Date()): number {
    try {
      const removed = this.files.purgeExpiredUploads(referenceNow);
      if (removed > 0) {
        this.logger.log(
          `Retention cleanup removed ${removed} expired file upload sessions.`,
        );
      }
      return removed;
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      this.logger.error(`File upload retention cleanup failed (${errorName}).`);
      throw error;
    }
  }

  runCleanup(referenceNow = new Date()): {
    memory: ReturnType<PersonalMemoryRepository["enforceRetentionPolicy"]>;
    runArtifacts: ReturnType<
      Rev4ConversationRepository["purgeExpiredRunArtifacts"]
    >;
    fileUploads: number;
  } {
    try {
      const memory = this.memories.enforceRetentionPolicy(referenceNow);
      const runArtifacts =
        this.conversations.purgeExpiredRunArtifacts(referenceNow);
      const fileUploads = this.runFileUploadCleanup(referenceNow);
      const removed =
        memory.purgedProjectFacts +
        runArtifacts.runEvents +
        runArtifacts.toolReceipts;
      if (removed > 0) {
        this.logger.log(
          `Retention cleanup removed ${memory.purgedProjectFacts} expired project facts, ${runArtifacts.runEvents} run events, and ${runArtifacts.toolReceipts} tool receipts.`,
        );
      }
      return { memory, runArtifacts, fileUploads };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      this.logger.error(`Retention cleanup failed (${errorName}).`);
      throw error;
    }
  }
}
