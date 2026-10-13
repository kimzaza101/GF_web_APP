/**
 * ModelProvider & FakeModelProvider
 * Phase C0 Draft
 *
 * Implements model inference abstraction for token streaming, tool planning, and embedding.
 */

import { ValidationError } from "./contracts.mjs";

export class ModelProvider {
  async classifyIntent() {
    throw new Error("classifyIntent not implemented");
  }

  async *streamText() {
    throw new Error("streamText not implemented");
  }

  async planTool() {
    throw new Error("planTool not implemented");
  }

  async planSteps() {
    throw new Error("planSteps not implemented");
  }

  async extractMemoryCandidate() {
    throw new Error("extractMemoryCandidate not implemented");
  }

  async embed() {
    throw new Error("embed not implemented");
  }
}

export class FakeModelProvider extends ModelProvider {
  constructor(options = {}) {
    super();
    this.options = options;
  }

  async classifyIntent({ message, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Intent routing cancelled.");
    }
    if (this.options.shouldFailWith) {
      throw new ValidationError(
        this.options.shouldFailWith,
        "Simulated intent router failure.",
      );
    }
    if (typeof this.options.onClassifyIntent === "function") {
      return this.options.onClassifyIntent({ message, signal });
    }
    return "CHAT";
  }

  async *streamText({ messages = [], signal = null, responseText = null }) {
    if (signal?.aborted) {
      throw new ValidationError(
        "RUN_CANCELLED",
        "Model inference cancelled before start.",
      );
    }

    if (this.options.shouldFailWith) {
      throw new ValidationError(
        this.options.shouldFailWith,
        "Simulated model failure.",
      );
    }

    if (this.options.tokens && Array.isArray(this.options.tokens)) {
      for (const token of this.options.tokens) {
        if (signal?.aborted) {
          throw new ValidationError(
            "RUN_CANCELLED",
            "Model inference cancelled.",
          );
        }
        yield token;
      }
      return;
    }

    let text = responseText;
    if (!text) {
      if (this.options.defaultResponse) {
        text = this.options.defaultResponse;
      } else {
        const lastUser =
          messages.filter((m) => m.role === "user").slice(-1)[0]?.text || "";
        if (lastUser.includes("สวัสดี")) {
          text = "สวัสดีครับ วันนี้มีอะไรให้ช่วยไหมครับ";
        } else if (
          lastUser.includes("วันนี้มีอะไรบ้าง") ||
          lastUser.includes("ตาราง")
        ) {
          text =
            "วันนี้มีงานและกิจกรรมตามรายการ: ส่งรายงาน (high) และประชุมทีมครับ";
        } else if (lastUser.includes("เหนื่อย")) {
          text = "เหนื่อยก็พักผ่อนสักครู่นะคะ สปาร์กส์พร้อมช่วยเหลือเสมอค่ะ";
        } else {
          text = "รับทราบค่ะ";
        }
      }
    }

    // Split into realistic token chunks
    const chunks = text.match(/.{1,4}/gu) || [text];

    for (const chunk of chunks) {
      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Model inference cancelled during generation.",
        );
      }
      if (this.options.tokenDelayMs) {
        await new Promise((resolve) =>
          setTimeout(resolve, this.options.tokenDelayMs),
        );
      }
      yield chunk;
    }
  }

  async planTool({ message, allowedTools = [], signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Planning cancelled.");
    }

    if (this.options.shouldFailWith) {
      throw new ValidationError(
        this.options.shouldFailWith,
        "Simulated planner failure.",
      );
    }

    if (this.options.onPlanTool) {
      return this.options.onPlanTool({ message, allowedTools, signal });
    }

    // Deterministic planning:
    // If user asks about today's agenda and agenda.today.read is allowed:
    const isAgendaQuery =
      message.includes("วันนี้มีอะไร") ||
      message.includes("วันนี้มีงาน") ||
      message.includes("วันนี้มีนัด") ||
      message.includes("ตาราง") ||
      message.includes("งานวันนี้") ||
      message.includes("agenda");

    const allowsAgenda = allowedTools.some(
      (t) =>
        t.publicName === "get_today_agenda" ||
        t.executorKey === "agenda.today.read",
    );

    if (isAgendaQuery && allowsAgenda) {
      return {
        publicName: "get_today_agenda",
        executorKey: "agenda.today.read",
        arguments: {},
      };
    }

    return null;
  }

  async planSteps({
    message,
    allowedTools = [],
    toolBudget = 0,
    remainingToolBudget = toolBudget,
    stepOrdinal = 1,
    previousReceipts = [],
    replan = false,
    signal = null,
  }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Deep planning cancelled.");
    }
    if (this.options.shouldFailWith) {
      throw new ValidationError(
        this.options.shouldFailWith,
        "Simulated planner failure.",
      );
    }
    if (typeof this.options.onPlanSteps === "function") {
      return this.options.onPlanSteps({
        message,
        allowedTools,
        toolBudget,
        remainingToolBudget,
        stepOrdinal,
        previousReceipts,
        replan,
        signal,
      });
    }
    return Array.isArray(this.options.planSteps)
      ? this.options.planSteps.slice(0, toolBudget)
      : [];
  }

  async embed({ signal = null } = {}) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Embedding cancelled.");
    }
    const dim = this.options.dimensions || 768;
    return new Array(dim).fill(0.01);
  }

  async extractMemoryCandidate({ transcript, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError(
        "RUN_CANCELLED",
        "Memory extraction cancelled.",
      );
    }
    if (typeof this.options.onExtractMemoryCandidate === "function") {
      return this.options.onExtractMemoryCandidate({ transcript, signal });
    }
    return this.options.memoryCandidate ?? null;
  }
}
