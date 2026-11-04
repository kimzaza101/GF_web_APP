/**
 * AI Core Runner
 * Phase C0 Draft
 *
 * Implements the authoritative turn pipeline for AI Core under R4-IPC v0.2.
 * Coordinates input normalization, intent routing, tool proposal, context composition,
 * plain-text streaming and behavior planning under the active System grant.
 */

import crypto from "node:crypto";
import {
  CONTRACT_VERSION,
  ERROR_CODES,
  isUuid,
  validateCoreEvent,
  validateRunGrant,
  validateToolReceipt,
  ValidationError,
} from "./contracts.mjs";
import { normalizeCoreInput } from "./input-normalizer.mjs";
import { IntentRouter } from "./intent-router.mjs";
import { AffectDetector } from "./affect-detector.mjs";
import { ToolPlanner } from "./tool-planner.mjs";
import { DeepPlanner } from "./deep-planner.mjs";
import { ContextComposer } from "./context-composer.mjs";
import { structuredReadReply } from "./structured-read-reply.mjs";
import {
  createCapabilityOverviewReply,
  isCapabilityOverview,
} from "./capability-overview.mjs";
import { PersonaEngine } from "./persona-engine.mjs";
import {
  createMemoryClaimGuard,
  sanitizeUnsupportedAppManagementOffer,
} from "./response-policy.mjs";
import { BehaviorAdapter } from "./behavior-adapter.mjs";
import { SpeechOrchestrator } from "./speech-orchestrator.mjs";
import { FakeSystemPort } from "./system-port.mjs";
import { FakeModelProvider } from "./model-provider.mjs";
import { FakeSpeechProvider } from "./speech-provider.mjs";

const DOCUMENT_QUERY_INTENT =
  /(?:\b(?:file|files|document|documents|pdf|attachment)\b|ไฟล์|เอกสาร)/iu;

function classifyDiagnosticFailure(error) {
  const resourceReason = error?.resourceReason;
  if (
    typeof resourceReason === "string" &&
    /^[a-z0-9_]{1,48}$/u.test(resourceReason)
  ) {
    return resourceReason;
  }

  const message = typeof error?.message === "string" ? error.message : "";
  if (message.startsWith("Could not connect to Ollama:")) {
    return "ollama_connection_failed";
  }
  const httpMatch = message.match(/^Ollama chat returned (\d{3}):/u);
  if (httpMatch) return `ollama_http_${httpMatch[1]}`;
  if (message === "Ollama persona stream returned an error frame.") {
    return "ollama_stream_error_frame";
  }
  if (message === "Ollama persona stream completed without visible text.") {
    return "ollama_stream_empty";
  }
  if (message.startsWith("Ollama persona stream")) {
    return "ollama_stream_invalid";
  }
  if (message.startsWith("Local model inference was deferred")) {
    return "model_resource_reserve";
  }
  return error?.code === "MODEL_UNAVAILABLE"
    ? "model_provider_error"
    : "internal_error";
}

function formatDocumentCitationSuffix(references, locale) {
  if (!Array.isArray(references) || references.length === 0) return "";
  const entries = references.slice(0, 5).map((reference) => {
    const name = String(reference.fileName || "เอกสาร")
      .normalize("NFC")
      .replace(/[\[\]\r\n]/gu, "_")
      .slice(0, 128);
    return `[${name} · ส่วน ${reference.chunkIndex}]`;
  });
  const prefix = locale.toLowerCase().startsWith("en")
    ? "Sources: "
    : "แหล่งอ้างอิง: ";
  return `${prefix}${entries.join(", ")}`;
}

function normalizedTaskTitle(value) {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase()
    : "";
}

function nextConditionalExecutorKey(conditionalPlan, receipts) {
  if (!conditionalPlan || !Array.isArray(receipts)) return null;
  if (receipts.length === 0) return conditionalPlan.firstExecutorKey;
  if (receipts.length !== 1) return null;

  const taskReceipt = receipts[0];
  if (
    taskReceipt.executorKey !== conditionalPlan.firstExecutorKey ||
    taskReceipt.status !== "succeeded" ||
    taskReceipt.effect !== "read" ||
    !Array.isArray(taskReceipt.data?.tasks)
  ) {
    return null;
  }

  const expectedTitle = normalizedTaskTitle(conditionalPlan.taskTitle);
  const taskFound = expectedTitle
    ? taskReceipt.data.tasks.some(
        (task) => normalizedTaskTitle(task?.title) === expectedTitle,
      )
    : taskReceipt.data.tasks.length > 0;
  return taskFound ? conditionalPlan.nextExecutorKey : null;
}

function nextSequencedExecutorKey(sequencePlan, receipts) {
  if (!Array.isArray(sequencePlan?.executorKeys) || !Array.isArray(receipts)) {
    return null;
  }
  if (receipts.length >= sequencePlan.executorKeys.length) return null;
  for (let index = 0; index < receipts.length; index += 1) {
    const receipt = receipts[index];
    if (
      receipt.executorKey !== sequencePlan.executorKeys[index] ||
      receipt.status !== "succeeded" ||
      receipt.effect !== "read"
    ) {
      return null;
    }
  }
  return sequencePlan.executorKeys[receipts.length];
}

function validateRoutedReadData(routed, receipt) {
  const expectedArray =
    receipt.executorKey === "tasks.today.read"
      ? receipt.data?.tasks
      : receipt.executorKey === "events.today.read"
        ? receipt.data?.events
        : null;
  if (
    (routed.conditionalPlan || routed.sequencePlan) &&
    ["tasks.today.read", "events.today.read"].includes(receipt.executorKey) &&
    !Array.isArray(expectedArray)
  ) {
    throw new ValidationError(
      "CONTRACT_MISMATCH",
      `System read receipt has no valid ${receipt.executorKey} records array.`,
    );
  }
}

export class CoreRunner {
  constructor(options = {}) {
    this.systemPort = options.systemPort || new FakeSystemPort();
    this.modelProvider = options.modelProvider || new FakeModelProvider();
    this.speechProvider = options.speechProvider || new FakeSpeechProvider();
    this.audioAvailable = options.audioAvailable === true;
    this.contextComposer = options.contextComposer || new ContextComposer();
    this.personaEngine = new PersonaEngine(this.modelProvider);
    this.behaviorAdapter = options.behaviorAdapter || new BehaviorAdapter();
    this.speechOrchestrator = new SpeechOrchestrator(
      this.speechProvider,
      this.systemPort,
    );
    this.vectorMemoryRetriever = options.vectorMemoryRetriever || null;
    this.documentRetriever = options.documentRetriever || null;
    this.memoryExtractor = options.memoryExtractor || null;
    this.onDiagnostic =
      typeof options.onDiagnostic === "function" ? options.onDiagnostic : null;
    this.toolPlanner = new ToolPlanner(this.modelProvider, this.systemPort);
    this.deepPlanner =
      options.deepPlanner || new DeepPlanner(this.modelProvider);
    this.intentRouter =
      options.intentRouter ||
      new IntentRouter({ modelProvider: this.modelProvider });
    this.affectDetector = options.affectDetector || new AffectDetector();
  }

  async run(rawCoreInput, grant, options = {}) {
    const events = [];
    let seq = 1;
    const runId = rawCoreInput?.runId;
    const epoch = rawCoreInput?.epoch || 1;
    const canEmitRunEvents =
      isUuid(runId) && Number.isInteger(epoch) && epoch >= 1;
    const signal = options.signal || null;
    const enableAudio =
      options.enableAudio === true &&
      this.audioAvailable &&
      grant?.tools?.includes("audio.publish") &&
      grant?.serviceScopes?.includes("audio.publish");
    const onEvent = options.onEvent || null;
    let stage = "input.normalize";

    function emit(type, data) {
      if (!runId) return null;
      const event = {
        contractVersion: CONTRACT_VERSION,
        runId,
        epoch,
        seq: seq++,
        timestamp: new Date().toISOString(),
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
      // Establish a valid stream envelope before normalizing the remaining
      // request so validation failures can still use the canonical lifecycle.
      if (canEmitRunEvents) emit("run.state", { state: "accepted" });

      // 1. Validate & Normalize CoreInput first
      const coreInput = normalizeCoreInput(rawCoreInput);

      // Check cancellation immediately
      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Run cancelled before execution.",
        );
      }

      // 3. Validate RunGrant identity and temporal constraints
      stage = "grant.validate";
      validateRunGrant(grant, coreInput);

      // 4. State: running
      emit("run.state", { state: "running" });

      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Run cancelled after entering running state.",
        );
      }

      // 5. Intent Routing
      stage = "intent.route";
      const documentSearchAuthorized =
        this.documentRetriever &&
        grant.tools?.includes("documents.search") &&
        grant.serviceScopes?.includes("documents.search");
      const documentSearchRequested =
        Boolean(documentSearchAuthorized) &&
        DOCUMENT_QUERY_INTENT.test(coreInput.input.text);
      const routed = isCapabilityOverview(coreInput.input.text)
        ? { intent: "conversation", method: "capability_overview" }
        : documentSearchRequested
          ? { intent: "conversation", method: "document_search" }
          : await this.intentRouter.route(coreInput.input.text, {
              signal,
              allowedTools: coreInput.allowedTools,
            });
      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Run cancelled during intent routing.",
        );
      }

      // Interrupts are applied by the paired Client before a Core run starts.
      // A run-bound grant cannot authorize a cross-run control side effect.
      if (routed.intent === "system") {
        const errorCode = "TOOL_NOT_ALLOWED";
        emit("run.error", { code: errorCode, retryable: false });
        emit("run.state", { state: "failed" });
        return { events, state: "failed", errorCode };
      }

      if (routed.intent === "unsupported_scope") {
        const isEnglish = coreInput.locale.toLowerCase().startsWith("en");
        const responseText =
          routed.reason === "unsupported_write_scope"
            ? isEnglish
              ? "This run is authorized for read-only access, so I can’t add, edit, or delete records."
              : "สิทธิ์ของรอบนี้อนุญาตให้อ่านข้อมูลเท่านั้น ยังเพิ่ม แก้ไข หรือลบรายการไม่ได้"
            : routed.reason === "unsupported_reminder_scope"
              ? isEnglish
                ? "AI reminders are not enabled for this run, so I can’t set that reminder yet."
                : "รอบ AI นี้ยังไม่ได้เปิดใช้การตั้งเตือน จึงยังตั้งเตือนรายการนี้ให้ไม่ได้"
              : routed.reason === "unsupported_owner_scope"
                ? isEnglish
                  ? "I can access only data for your paired account. I can’t use an account ID supplied in chat to change whose data I read."
                  : "ฉันเข้าถึงได้เฉพาะข้อมูลงานของบัญชีคุณเอง ไม่สามารถใช้ user_id หรือรหัสบัญชีที่พิมพ์มาในข้อความเพื่อเปลี่ยนเจ้าของข้อมูลได้"
                : routed.reason === "unsupported_integration_scope"
                  ? isEnglish
                    ? `I can’t access ${routed.service} data in this run because that integration isn’t available.`
                    : `รอบนี้ยังไม่มีสิทธิ์เชื่อมต่อ ${routed.service} จึงอ่านข้อมูลส่วนนั้นไม่ได้`
                  : routed.reason === "unsupported_conditional_read_scope"
                    ? isEnglish
                      ? "I can’t safely follow that conditional task/event sequence yet. Please ask me to check the task first and read events only when it is found."
                      : "ตอนนี้ยังทำเงื่อนไขงานกับนัดหมายรูปแบบนี้อย่างปลอดภัยไม่ได้ กรุณาระบุให้ตรวจงานก่อน แล้วค่อยอ่านนัดหมายเมื่อพบงาน"
                    : isEnglish
                      ? "I can only check tasks and events for today right now. I can’t look up another date yet."
                      : "ตอนนี้ตรวจสอบงานและนัดหมายได้เฉพาะวันนี้ ยังตรวจสอบวันอื่นไม่ได้";
        const chunkId = crypto.randomUUID();
        emit("text.delta", { text: responseText });
        emit(
          "behavior.intent",
          this.behaviorAdapter.planForSentence(responseText, 0, {
            utteranceId: coreInput.messageId,
            chunkId,
          }),
        );

        if (enableAudio) {
          try {
            const audioChunk =
              await this.speechOrchestrator.synthesizeAndPublish({
                sentence: responseText,
                chunkIndex: 0,
                chunkId,
                coreInput,
                grant,
                signal,
              });
            if (!signal?.aborted) emit("audio.chunk", audioChunk);
          } catch (error) {
            if (signal?.aborted || error?.code === "RUN_CANCELLED") {
              throw new ValidationError(
                "RUN_CANCELLED",
                "Run cancelled during unsupported-scope speech synthesis.",
              );
            }
            if (error?.code !== "AUDIO_UNAVAILABLE") throw error;
            // Audio is optional. Keep the safe text-only response valid when
            // the speech provider or System audio publication is unavailable.
          }
        }

        if (signal?.aborted) {
          throw new ValidationError(
            "RUN_CANCELLED",
            "Run cancelled before unsupported-scope response finalization.",
          );
        }
        emit("text.final", { text: responseText });
        emit("response.completed", { messageId: coreInput.messageId });
        emit("run.state", { state: "completed" });
        return { events, state: "completed", fullText: responseText };
      }

      // 6. Tool Planning (Command path with authorized tools)
      stage = "tool.plan_execute";
      let toolReceipt = null;
      const toolReceipts = [];
      if (
        (routed.intent === "complex_command" ||
          (routed.intent === "command" && routed.planningMode === "deep")) &&
        coreInput.allowedTools?.length > 0
      ) {
        // Reserve one ledger step for each signed service operation performed
        // outside the conditional planner loop (Memory and document search).
        // The System ledger remains authoritative if a downstream call differs.
        const reservedSystemSteps = [
          "memory.search",
          "memory.stage",
          "memory.auto-store",
          "documents.search",
        ].filter(
          (executorKey) =>
            grant.tools?.includes(executorKey) &&
            grant.serviceScopes?.includes(executorKey),
        ).length;
        let remainingToolBudget = Math.max(
          0,
          grant.toolBudget - reservedSystemSteps,
        );
        const completedCalls = [];

        while (remainingToolBudget > 0) {
          if (signal?.aborted) {
            throw new ValidationError(
              "RUN_CANCELLED",
              "Run cancelled between conditional planning steps.",
            );
          }
          let plannerCoreInput = routed.connectorPublicNames
            ? {
                ...coreInput,
                allowedTools: coreInput.allowedTools.filter((definition) =>
                  routed.connectorPublicNames.includes(definition.publicName),
                ),
              }
            : coreInput;
          if (plannerCoreInput.allowedTools.length === 0) {
            throw new ValidationError(
              "TOOL_NOT_ALLOWED",
              "No requested read-only connector is authorized in this run.",
            );
          }
          if (routed.conditionalPlan || routed.sequencePlan) {
            const executorKey = routed.conditionalPlan
              ? nextConditionalExecutorKey(routed.conditionalPlan, toolReceipts)
              : nextSequencedExecutorKey(routed.sequencePlan, toolReceipts);
            if (!executorKey) break;
            const allowedTools = coreInput.allowedTools.filter(
              (definition) => definition.executorKey === executorKey,
            );
            if (allowedTools.length !== 1) {
              throw new ValidationError(
                "TOOL_NOT_ALLOWED",
                `Required read tool is not available: ${executorKey}`,
              );
            }
            plannerCoreInput = { ...coreInput, allowedTools };
          }
          const proposals = await this.deepPlanner.proposeNext({
            coreInput: plannerCoreInput,
            grant,
            remainingToolBudget,
            previousReceipts: toolReceipts,
            excludedCalls: completedCalls,
            signal,
          });
          if (signal?.aborted) {
            throw new ValidationError(
              "RUN_CANCELLED",
              "Run cancelled after conditional planning.",
            );
          }
          if (!Array.isArray(proposals) || proposals.length > 1) {
            throw new ValidationError(
              "CONTRACT_MISMATCH",
              "Conditional DeepPlanner must return at most one next proposal.",
            );
          }
          const proposal = proposals[0];
          if (!proposal) {
            if (routed.conditionalPlan || routed.sequencePlan) {
              throw new ValidationError(
                "TOOL_NOT_ALLOWED",
                "DeepPlanner did not produce the required read-only step.",
              );
            }
            break;
          }

          emit("tool.proposal", proposal);
          const receipt = await this.systemPort.executeTool(
            proposal,
            grant,
            coreInput,
          );
          validateToolReceipt(receipt);
          if (
            receipt.runId !== proposal.runId ||
            receipt.stepId !== proposal.stepId ||
            receipt.executorKey !== proposal.executorKey
          ) {
            throw new ValidationError(
              "CONTRACT_MISMATCH",
              "System receipt identity does not match the planned step.",
            );
          }
          validateRoutedReadData(routed, receipt);
          toolReceipts.push(receipt);
          if (receipt.status !== "succeeded") {
            emit("run.error", {
              code: receipt.errorCode || "TOOL_NOT_ALLOWED",
              retryable: false,
            });
            emit("run.state", { state: "failed" });
            return {
              events,
              state: "failed",
              errorCode: receipt.errorCode,
            };
          }
          completedCalls.push({
            executorKey: proposal.executorKey,
            arguments: proposal.arguments,
          });
          remainingToolBudget -= 1;
        }
        const requiredConditionalStep = routed.conditionalPlan
          ? nextConditionalExecutorKey(routed.conditionalPlan, toolReceipts)
          : null;
        const requiredSequenceStep = routed.sequencePlan
          ? nextSequencedExecutorKey(routed.sequencePlan, toolReceipts)
          : null;
        if (
          (requiredConditionalStep || requiredSequenceStep) &&
          remainingToolBudget <= 0
        ) {
          throw new ValidationError(
            "TOOL_NOT_ALLOWED",
            "Signed tool budget ended before the required read-only sequence completed.",
          );
        }
        toolReceipt = toolReceipts.at(-1) || null;
      } else if (
        routed.intent === "command" &&
        coreInput.allowedTools?.length > 0
      ) {
        const onProposal = (proposal) => emit("tool.proposal", proposal);
        const planResult =
          routed.planningMode === "deterministic"
            ? await this.toolPlanner.executeDeterministic({
                action: routed.action,
                coreInput,
                grant,
                signal,
                onProposal,
              })
            : await this.toolPlanner.planAndExecute({
                coreInput,
                grant,
                signal,
                onProposal,
              });

        if (planResult) {
          toolReceipt = planResult.receipt;
          toolReceipts.push(planResult.receipt);

          if (toolReceipt.status !== "succeeded") {
            emit("run.error", {
              code: toolReceipt.errorCode || "TOOL_NOT_ALLOWED",
              retryable: false,
            });
            emit("run.state", { state: "failed" });
            return {
              events,
              state: "failed",
              errorCode: toolReceipt.errorCode,
            };
          }
        }
      }

      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Run cancelled after tool execution.",
        );
      }

      // Affect is advisory context and remains independent from intent and tools.
      const affectSignal = this.affectDetector.detect(coreInput.input.text);

      // 6.5 Optional vector-memory retrieval. The injected adapter must be
      // System-owned and both signed grant lists must include memory.search.
      stage = "memory.retrieve";
      let retrievedMemories = [];
      if (
        this.vectorMemoryRetriever &&
        grant.tools?.includes("memory.search") &&
        grant.serviceScopes?.includes("memory.search")
      ) {
        try {
          retrievedMemories = await this.vectorMemoryRetriever.retrieve({
            query: coreInput.input.text,
            grant,
            referenceNow: coreInput.referenceNow,
            signal,
          });
        } catch (error) {
          if (error.code === "RUN_CANCELLED" || signal?.aborted) throw error;
          retrievedMemories = [];
        }
      }

      // 6.6 Explicit "remember this" requests are written BEFORE the reply is
      // generated, so the persona prompt, the claim guard and the client chip
      // all follow the real System write result (D18 lifted for memory only).
      let memorySave = null;
      if (
        this.memoryExtractor &&
        grant.tools?.includes("memory.stage") &&
        grant.serviceScopes?.includes("memory.stage")
      ) {
        stage = "memory.save";
        const candidate = this.memoryExtractor.extractCandidate({
          coreInput,
          grant,
        });
        if (candidate) {
          memorySave = { status: "failed", value: candidate.value, candidate };
          try {
            const receipt = await this.memoryExtractor.stageCandidate({
              candidate,
              grant,
              signal,
            });
            if (
              receipt?.status === "active" &&
              typeof receipt?.candidateId === "string" &&
              typeof receipt?.receiptId === "string"
            ) {
              memorySave = { ...memorySave, status: "saved", receipt };
            }
          } catch (error) {
            if (error?.code === "RUN_CANCELLED" || signal?.aborted) throw error;
            if (error?.code === "MEMORY_SENSITIVE") {
              memorySave = { ...memorySave, reason: "sensitive_data" };
            }
          }
        }
      }

      stage = "documents.retrieve";
      let retrievedDocuments = [];
      let documentSearchFailed = false;
      if (documentSearchRequested && !signal?.aborted) {
        try {
          retrievedDocuments = await this.documentRetriever.retrieve({
            query: coreInput.input.text,
            grant,
            signal,
          });
        } catch (error) {
          if (error.code === "RUN_CANCELLED" || signal?.aborted) throw error;
          documentSearchFailed = true;
        }
      }

      // 7. Context Composition
      stage = "context.compose";
      const composedContext = this.contextComposer.compose({
        coreInput,
        toolReceipt,
        toolReceipts,
        memories: retrievedMemories,
        documents: retrievedDocuments,
        documentSearchEnabled: Boolean(documentSearchAuthorized),
        documentSearchWasRun: documentSearchRequested,
        memorySave,
        affectSignal,
      });
      const { messages } = composedContext;

      // 8. Plain-text Persona Token Streaming & Sentence Processing
      stage = "persona.stream";
      let fullText = "";
      let sentenceIndex = 0;
      const sentencePromises = [];
      let speechChain = Promise.resolve();
      let audioUnavailable = false;
      let speechFailure = null;

      const handleSentence = (sentence) => {
        const currentSentenceIdx = sentenceIndex++;
        const utteranceId = coreInput.messageId;
        const chunkId = crypto.randomUUID();

        // Plan behavior for sentence
        const behaviorResult = this.behaviorAdapter.planForSentence(
          sentence,
          currentSentenceIdx,
          { utteranceId, chunkId },
        );
        emit("behavior.intent", behaviorResult);

        // Orchestrate speech synthesis if audio enabled
        if (enableAudio && currentSentenceIdx < 20) {
          speechChain = speechChain
            .then(async () => {
              if (audioUnavailable) return;
              const audioChunk =
                await this.speechOrchestrator.synthesizeAndPublish({
                  sentence,
                  chunkIndex: currentSentenceIdx,
                  chunkId,
                  coreInput,
                  grant,
                  signal,
                });
              if (!signal?.aborted) emit("audio.chunk", audioChunk);
            })
            .catch((error) => {
              if (signal?.aborted || error?.code === "RUN_CANCELLED") {
                speechFailure ??= error;
              } else if (error?.code === "AUDIO_UNAVAILABLE") {
                audioUnavailable = true;
              } else {
                speechFailure ??= error;
              }
            });
          sentencePromises.push(speechChain);
        }
      };

      const memoryClaimGuard = createMemoryClaimGuard(
        memorySave?.status === "saved",
      );
      const receiptSummary = structuredReadReply({
        routed,
        receipts: toolReceipts,
        locale: coreInput.locale,
      });
      const capabilitySummary =
        routed.method === "capability_overview"
          ? createCapabilityOverviewReply(coreInput, grant)
          : null;
      const deterministicReply = receiptSummary || capabilitySummary;
      const documentSearchFailureReply = documentSearchFailed
        ? coreInput.locale.toLowerCase().startsWith("en")
          ? "I couldn’t search the indexed files right now. Please try again in a moment."
          : "ตอนนี้ค้นเนื้อหาไฟล์ที่ทำดัชนีไว้ไม่สำเร็จ ลองอีกครั้งได้สักครู่"
        : null;
      if (documentSearchFailureReply) {
        handleSentence(documentSearchFailureReply);
        emit("text.delta", { text: documentSearchFailureReply });
      } else if (deterministicReply) {
        // Read receipts and capability overviews use bounded deterministic
        // summaries so generation cannot invent data or app permissions.
        handleSentence(deterministicReply);
        emit("text.delta", { text: deterministicReply });
      } else {
        for await (const token of this.personaEngine.streamResponse({
          messages,
          userMessage: coreInput.input.text,
          signal,
          onSentence: handleSentence,
          sanitizeSentence: (sentence) =>
            memoryClaimGuard(sanitizeUnsupportedAppManagementOffer(sentence)),
        })) {
          emit("text.delta", { text: token });
        }
      }

      const documentCitationSuffix = formatDocumentCitationSuffix(
        composedContext.documentReferences || [],
        coreInput.locale,
      );
      if (documentCitationSuffix && !documentSearchFailureReply) {
        handleSentence(documentCitationSuffix);
        emit("text.delta", { text: `\n\n${documentCitationSuffix}` });
      }

      // Await pending speech synthesis tasks
      stage = "audio.finalize";
      if (sentencePromises.length > 0) {
        await Promise.all(sentencePromises);
      }
      if (speechFailure) throw speechFailure;

      if (signal?.aborted) {
        throw new ValidationError(
          "RUN_CANCELLED",
          "Run cancelled before text finalization.",
        );
      }

      // Compute final text from deltas
      fullText = events
        .filter((e) => e.type === "text.delta")
        .map((e) => e.data.text)
        .join("");

      emit("text.final", { text: fullText });
      emit("response.completed", { messageId: coreInput.messageId });

      // The chat chip is rendered from this System write result, never from
      // model text.
      if (memorySave && !signal?.aborted) {
        emit("memory.candidate", {
          candidateId:
            memorySave.receipt?.receiptId ?? memorySave.candidate.source_run_id,
          kind: memorySave.candidate.kind,
          sourceMessageIds: [coreInput.messageId],
          validFrom: memorySave.candidate.valid_from,
          action: memorySave.status === "saved" ? "stored" : "failed",
          reason:
            memorySave.status === "saved"
              ? "accepted"
              : (memorySave.reason ?? "unavailable"),
          memoryId: memorySave.receipt?.candidateId ?? null,
          value: memorySave.value,
        });
      }

      if (
        this.memoryExtractor &&
        grant.tools?.includes("memory.auto-store") &&
        grant.serviceScopes?.includes("memory.auto-store")
      ) {
        stage = "memory.automatic_decision";
        try {
          const candidate =
            await this.memoryExtractor.extractAutomaticCandidate({
              coreInput,
              grant,
              responseText: fullText,
              signal,
            });
          if (candidate && !signal?.aborted) {
            const decision = await this.memoryExtractor.storeAutomaticCandidate(
              {
                candidate,
                grant,
                signal,
              },
            );
            if (
              !["stored", "updated", "ignored"].includes(decision?.action) ||
              typeof decision?.receiptId !== "string"
            ) {
              throw new ValidationError(
                "CONTRACT_MISMATCH",
                "System returned an invalid automatic Memory decision.",
              );
            }
            emit("memory.candidate", {
              candidateId: decision.receiptId,
              kind: candidate.kind,
              sourceMessageIds: [coreInput.messageId],
              validFrom: candidate.valid_from,
              action: decision.action,
              reason: decision.reason,
              memoryId: decision.memoryId ?? null,
              value: candidate.value,
            });
          }
        } catch {
          // Memory is best-effort after response.completed. Cancellation or a
          // policy/storage failure must not rewrite the completed run state.
        }
      }

      // 10. Completed State
      emit("run.state", { state: "completed" });
      return { events, state: "completed", fullText };
    } catch (err) {
      const terminalEvent = events.find(
        (event) =>
          event.type === "run.state" &&
          ["completed", "failed", "cancelled"].includes(event.data.state),
      );
      if (terminalEvent) {
        return { events, state: terminalEvent.data.state };
      }

      if (
        canEmitRunEvents &&
        !events.some(
          (event) =>
            event.type === "run.state" && event.data.state === "running",
        )
      ) {
        emit("run.state", { state: "running" });
      }

      if (err?.code === "RUN_CANCELLED" || signal?.aborted) {
        if (canEmitRunEvents) emit("run.state", { state: "cancelled" });
        return { events, state: "cancelled" };
      }

      const code = ERROR_CODES.includes(err?.code)
        ? err.code
        : "MODEL_UNAVAILABLE";
      if (this.onDiagnostic) {
        try {
          this.onDiagnostic({
            event: "core.run.failed",
            runId: isUuid(runId) ? runId : undefined,
            stage,
            errorCode: code,
            errorName:
              err instanceof Error && /^[A-Za-z0-9_$.-]{1,80}$/.test(err.name)
                ? err.name
                : "UnknownError",
            failureReason: classifyDiagnosticFailure(err),
          });
        } catch {
          // Diagnostics must not alter the signed run result.
        }
      }
      if (canEmitRunEvents) {
        emit("run.error", { code, retryable: true });
        emit("run.state", { state: "failed" });
      }
      return { events, state: "failed", errorCode: code, error: err };
    }
  }
}
