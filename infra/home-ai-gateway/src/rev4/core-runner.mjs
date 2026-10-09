/**
 * AI Core Runner
 * Phase C0 Draft
 *
 * Implements the authoritative turn pipeline for AI Core under R4-IPC v0.1.
 * Coordinates input normalization, intent routing, tool proposal, context composition,
 * plain-text streaming, behavior planning, speech synthesis, and memory staging.
 */

import {
  CONTRACT_VERSION,
  validateCoreEvent,
  validateRunGrant,
  ValidationError,
} from "./contracts.mjs";
import { normalizeCoreInput } from "./input-normalizer.mjs";
import { routeIntent, IntentRouter } from "./intent-router.mjs";
import { ToolPlanner } from "./tool-planner.mjs";
import { ContextComposer } from "./context-composer.mjs";
import { PersonaEngine } from "./persona-engine.mjs";
import { BehaviorAdapter } from "./behavior-adapter.mjs";
import { SpeechOrchestrator } from "./speech-orchestrator.mjs";
import { MemoryExtractor } from "./memory-extractor.mjs";
import { FakeSystemPort } from "./system-port.mjs";
import { FakeModelProvider } from "./model-provider.mjs";
import { FakeSpeechProvider } from "./speech-provider.mjs";

export class CoreRunner {
  constructor(options = {}) {
    this.systemPort = options.systemPort || new FakeSystemPort();
    this.modelProvider = options.modelProvider || new FakeModelProvider();
    this.speechProvider = options.speechProvider || new FakeSpeechProvider();
    this.contextComposer = options.contextComposer || new ContextComposer();
    this.personaEngine = new PersonaEngine(this.modelProvider);
    this.behaviorAdapter = options.behaviorAdapter || new BehaviorAdapter();
    this.speechOrchestrator = new SpeechOrchestrator(this.speechProvider, this.systemPort);
    this.memoryExtractor = new MemoryExtractor(this.systemPort);
    this.toolPlanner = new ToolPlanner(this.modelProvider, this.systemPort);
    this.intentRouter = options.intentRouter || new IntentRouter({ modelProvider: this.modelProvider });
  }

  async run(rawCoreInput, grant, options = {}) {
    const events = [];
    let seq = 1;
    const runId = rawCoreInput?.runId;
    const epoch = rawCoreInput?.epoch || 1;
    const signal = options.signal || null;
    const enableAudio = options.enableAudio !== undefined ? options.enableAudio : false;
    const onEvent = options.onEvent || null;

    function emit(type, data) {
      if (!runId) return null;
      const event = {
        contractVersion: CONTRACT_VERSION,
        runId,
        epoch,
        seq: seq++,
        type,
        data,
      };
      validateCoreEvent(event);
      events.push(event);
      if (onEvent) {
        onEvent(event);
      }
      return event;
    }

    try {
      // 1. Validate & Normalize CoreInput first
      const coreInput = normalizeCoreInput(rawCoreInput);

      // 2. Initial State: accepted
      emit("run.state", { state: "accepted" });

      // Check cancellation immediately
      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Run cancelled before execution.");
      }

      // 3. Validate RunGrant identity and temporal constraints
      validateRunGrant(grant, coreInput);

      // 4. State: running
      emit("run.state", { state: "running" });

      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Run cancelled after entering running state.");
      }

      // 5. Intent Routing
      const routed = await this.intentRouter.route(coreInput.input.text, { signal });

      // System command path (stop/mute/cancel)
      if (routed.intent === "system") {
        await this.systemPort.applySystemCommand({ action: routed.systemAction }, grant);
        emit("text.final", { text: "รับทราบคำสั่งระบบเรียบร้อยแล้วค่ะ" });
        emit("run.state", { state: "completed" });
        return { events, state: "completed" };
      }

      // 6. Tool Planning (Command path with authorized tools)
      let toolReceipt = null;
      if (routed.intent === "command" && coreInput.allowedTools?.length > 0) {
        const planResult = await this.toolPlanner.planAndExecute({
          coreInput,
          grant,
          signal,
        });

        if (planResult) {
          emit("tool.proposal", planResult.proposal);
          toolReceipt = planResult.receipt;

          if (toolReceipt.status !== "succeeded") {
            emit("run.error", {
              code: toolReceipt.errorCode || "TOOL_NOT_ALLOWED",
              retryable: false,
            });
            emit("run.state", { state: "failed" });
            return { events, state: "failed", errorCode: toolReceipt.errorCode };
          }
        }
      }

      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Run cancelled after tool execution.");
      }

      // 6.5 Memory / Context Retrieval (RAG)
      let retrievedMemories = [];
      if (grant.serviceScopes?.some((s) => s.includes("context") || s.includes("memory"))) {
        try {
          retrievedMemories = (await this.systemPort.searchContext(coreInput.input.text, grant)) || [];
        } catch {
          retrievedMemories = [];
        }
      }

      // 7. Context Composition
      const { messages } = this.contextComposer.compose({
        coreInput,
        toolReceipt,
        memories: retrievedMemories,
      });

      // 8. Plain-text Persona Token Streaming & Sentence Processing
      let fullText = "";
      let sentenceIndex = 0;
      const sentencePromises = [];

      const handleSentence = (sentence) => {
        const currentSentenceIdx = sentenceIndex++;

        // Plan behavior for sentence
        const behaviorResult = this.behaviorAdapter.planForSentence(sentence, currentSentenceIdx);
        emit("behavior.intent", behaviorResult);

        // Orchestrate speech synthesis if audio enabled
        if (enableAudio) {
          const speechPromise = this.speechOrchestrator
            .synthesizeAndPublish({
              sentence,
              chunkIndex: currentSentenceIdx,
              grant,
              signal,
            })
            .then((audioChunk) => {
              if (!signal?.aborted) {
                emit("audio.chunk", audioChunk);
              }
            })
            .catch((err) => {
              if (signal?.aborted) {
                // Ignore late audio errors if cancelled
                return;
              }
              throw err;
            });

          sentencePromises.push(speechPromise);
        }
      };

      for await (const token of this.personaEngine.streamResponse({
        messages,
        signal,
        onSentence: handleSentence,
      })) {
        emit("text.delta", { text: token });
      }

      // Await pending speech synthesis tasks
      if (sentencePromises.length > 0) {
        await Promise.all(sentencePromises);
      }

      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Run cancelled before text finalization.");
      }

      // Compute final text from deltas
      fullText = events
        .filter((e) => e.type === "text.delta")
        .map((e) => e.data.text)
        .join("");

      emit("text.final", { text: fullText });

      // 9. Memory Extractor (Candidate extraction only)
      const memoryCandidate = this.memoryExtractor.extractCandidate({ coreInput, grant });
      if (memoryCandidate) {
        await this.memoryExtractor.stageCandidate({ candidate: memoryCandidate, grant });
        emit("memory.candidate", memoryCandidate);
      }

      // 10. Completed State
      emit("run.state", { state: "completed" });
      return { events, state: "completed", fullText };
    } catch (err) {
      if (err.code === "RUN_CANCELLED" || signal?.aborted) {
        if (runId) emit("run.state", { state: "cancelled" });
        return { events, state: "cancelled" };
      }

      const code = err.code || "MODEL_UNAVAILABLE";
      if (runId) {
        emit("run.error", { code, retryable: true });
        emit("run.state", { state: "failed" });
      }
      return { events, state: "failed", errorCode: code, error: err };
    }
  }
}
