/**
 * SystemPort & FakeSystemPort
 * Phase C0 Draft
 *
 * Implements the SystemPort client interface through which AI Core communicates
 * authoritatively with the System (executing tools, staging memories, publishing audio).
 */

import crypto from "node:crypto";
import { validateRunGrant, validateToolProposal, ValidationError } from "./contracts.mjs";

export class SystemPort {
  async executeTool(_proposal, _grant) {
    throw new Error("executeTool not implemented");
  }

  async searchContext(_query, _grant) {
    throw new Error("searchContext not implemented");
  }

  async stageMemory(_candidate, _grant) {
    throw new Error("stageMemory not implemented");
  }

  async applySystemCommand(_command, _grant) {
    throw new Error("applySystemCommand not implemented");
  }

  async readAudio(_audioObjectId, _grant) {
    throw new Error("readAudio not implemented");
  }

  async publishAudio(_bytes, _metadata, _grant) {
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

    // Scope check: tool must be in grant.tools and grant.serviceScopes
    if (!grant.tools?.includes(proposal.executorKey) || !grant.serviceScopes?.includes(proposal.executorKey)) {
      return {
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: crypto.randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "TOOL_NOT_ALLOWED",
      };
    }

    if (proposal.executorKey === "agenda.today.read") {
      this.executedToolCount += 1;
      return {
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: crypto.randomUUID(),
        status: "succeeded",
        effect: "read",
        data: this.agendaData,
      };
    }

    return {
      runId: proposal.runId,
      stepId: proposal.stepId,
      receiptId: crypto.randomUUID(),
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

  async stageMemory(candidate, grant) {
    this.calls.push({ type: "stageMemory", candidate, grant });
    this.stagedMemoryCount += 1;
    if (this.options.onStageMemory) {
      return this.options.onStageMemory(candidate, grant);
    }
    return {
      candidateId: candidate.candidateId,
      receiptId: crypto.randomUUID(),
      status: "pending",
    };
  }

  async applySystemCommand(command, grant) {
    this.calls.push({ type: "applySystemCommand", command, grant });
    return { status: "succeeded", command };
  }

  async readAudio(audioObjectId, grant) {
    this.calls.push({ type: "readAudio", audioObjectId, grant });
    const bytes = this.audioStore.get(audioObjectId);
    if (!bytes) {
      throw new ValidationError("AUDIO_UNAVAILABLE", `Audio object ${audioObjectId} not found.`);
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
