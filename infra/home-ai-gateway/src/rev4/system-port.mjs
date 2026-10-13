/**
 * SystemPort & FakeSystemPort
 * Phase C0 Draft
 *
 * Implements the SystemPort client interface through which AI Core communicates
 * authoritatively with the System (executing tools, staging memories, publishing audio).
 */

import crypto from "node:crypto";
import {
  validateRunGrant,
  validateToolProposal,
  ValidationError,
} from "./contracts.mjs";

function withUtcOffset(value) {
  if (!value) return null;
  if (typeof value === "string" && /[+-]\d{2}:\d{2}$/u.test(value)) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? value : null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toISOString().replace(/Z$/u, "+00:00")
    : null;
}

export class SystemPort {
  async executeTool() {
    throw new Error("executeTool not implemented");
  }

  async searchContext() {
    throw new Error("searchContext not implemented");
  }

  async searchDocuments() {
    throw new Error("searchDocuments not implemented");
  }

  async stageMemory() {
    throw new Error("stageMemory not implemented");
  }

  async autoStoreMemory() {
    throw new Error("autoStoreMemory not implemented");
  }

  async readAudio() {
    throw new Error("readAudio not implemented");
  }

  async publishAudio() {
    throw new Error("publishAudio not implemented");
  }
}

export class FakeSystemPort extends SystemPort {
  constructor(options = {}) {
    super();
    this.options = options;
    this.audioStore = new Map();
    this.executedToolCount = 0;
    this.publishedAudioCount = 0;
    this.stagedMemoryCount = 0;
    this.autoStoredMemoryCount = 0;
    this.calls = [];

    // Default agenda fixture data (matches agenda-read-01.json)
    this.agendaData = options.agendaData || {
      date: "2026-10-10",
      timezone: "Asia/Bangkok",
      tasks: [
        {
          id: "20000000-0000-4000-8000-000000000020",
          title: "ส่งรายงาน",
          status: "doing",
          priority: "high",
          due_date: "2026-10-10",
          due_at: null,
        },
      ],
      events: [
        {
          id: "20000000-0000-4000-8000-000000000021",
          title: "ประชุมทีม",
          start_at: "2026-10-10T03:00:00Z",
          end_at: "2026-10-10T04:00:00Z",
        },
      ],
    };
  }

  async executeTool(proposal, grant, coreInput = null) {
    this.calls.push({ type: "executeTool", proposal, grant });

    // Validate proposal schema
    validateToolProposal(proposal);

    // If coreInput provided, validate grant identity & expiry
    if (coreInput) {
      validateRunGrant(grant, coreInput);
    }

    // Check custom override
    if (this.options.onExecuteTool) {
      return this.options.onExecuteTool(proposal, grant);
    }

    // Every proposed executor must be present in the signed tool and scope lists.
    if (
      !grant.tools?.includes(proposal.executorKey) ||
      !grant.serviceScopes?.includes(proposal.executorKey)
    ) {
      return {
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: crypto.randomUUID(),
        executorKey: proposal.executorKey,
        status: "rejected",
        effect: "read",
        errorCode: "TOOL_NOT_ALLOWED",
      };
    }

    if (
      ["agenda.today.read", "tasks.today.read", "events.today.read"].includes(
        proposal.executorKey,
      )
    ) {
      this.executedToolCount += 1;
      const fullAgenda = {
        // Fixtures may use the wire receipt field name, while local defaults
        // use the shorter adapter option name.
        agenda_date: this.agendaData.date ?? this.agendaData.agenda_date,
        timezone: this.agendaData.timezone,
        tasks: (this.agendaData.tasks || []).map((task) => ({
          title: task.title,
          status: task.status,
          priority: task.priority,
          due_date: task.due_date || null,
          due_at_local: task.due_date ? null : withUtcOffset(task.due_at),
        })),
        events: (this.agendaData.events || []).map((event) => ({
          title: event.title,
          start_at_local: withUtcOffset(event.start_at_local ?? event.start_at),
          end_at_local: withUtcOffset(event.end_at ?? event.end_at_local),
        })),
        truncated: { tasks: false, events: false },
      };
      const data =
        proposal.executorKey === "tasks.today.read"
          ? {
              agenda_date: fullAgenda.agenda_date,
              timezone: fullAgenda.timezone,
              tasks: fullAgenda.tasks,
              truncated: false,
            }
          : proposal.executorKey === "events.today.read"
            ? {
                agenda_date: fullAgenda.agenda_date,
                timezone: fullAgenda.timezone,
                events: fullAgenda.events,
                truncated: false,
              }
            : fullAgenda;
      return {
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: crypto.randomUUID(),
        executorKey: proposal.executorKey,
        status: "succeeded",
        effect: "read",
        data,
      };
    }

    return {
      runId: proposal.runId,
      stepId: proposal.stepId,
      receiptId: crypto.randomUUID(),
      executorKey: proposal.executorKey,
      status: "rejected",
      effect: "read",
      errorCode: "TOOL_NOT_ALLOWED",
    };
  }

  async searchContext(query, grant) {
    this.calls.push({ type: "searchContext", query, grant });
    if (this.options.onSearchContext) {
      return this.options.onSearchContext(query, grant);
    }
    return { items: [], tokenBudget: 1024 };
  }

  async stageMemory(request, grant) {
    this.calls.push({ type: "stageMemory", request, grant });
    this.stagedMemoryCount += 1;
    if (this.options.onStageMemory) {
      return this.options.onStageMemory(request, grant);
    }
    return {
      candidateId: crypto.randomUUID(),
      receiptId: crypto.randomUUID(),
      status: "pending",
    };
  }

  async autoStoreMemory(request, grant) {
    this.calls.push({ type: "autoStoreMemory", request, grant });
    this.autoStoredMemoryCount += 1;
    if (this.options.onAutoStoreMemory) {
      return this.options.onAutoStoreMemory(request, grant);
    }
    return {
      action: "stored",
      reason: "accepted",
      memoryId: crypto.randomUUID(),
      receiptId: crypto.randomUUID(),
    };
  }

  async readAudio(audioObjectId, grant) {
    this.calls.push({ type: "readAudio", audioObjectId, grant });
    const bytes = this.audioStore.get(audioObjectId);
    if (!bytes) {
      throw new ValidationError(
        "AUDIO_UNAVAILABLE",
        `Audio object ${audioObjectId} not found.`,
      );
    }
    return bytes;
  }

  async publishAudio(bytes, metadata, grant) {
    this.calls.push({ type: "publishAudio", metadata, grant });
    const audioObjectId = crypto.randomUUID();
    this.audioStore.set(audioObjectId, bytes);
    this.publishedAudioCount += 1;
    return audioObjectId;
  }
}
