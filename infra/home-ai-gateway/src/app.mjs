import crypto from "node:crypto";
import http from "node:http";
import { validateAuthorization } from "./auth.mjs";
import { OllamaClient } from "./ollama-client.mjs";
import { EmbeddingClient } from "./embedding-client.mjs";
import { PlannerEngine } from "./planner.mjs";
import { routeIntent } from "./router.mjs";
import { getDynamicToolSchemas } from "./tools-registry.mjs";
import {
  buildPersonaPayload,
  generatePersonaResponse,
  sanitizeToolResults,
} from "./persona-engine.mjs";
import {
  CoreRunner,
  MemoryExtractor,
  VectorMemoryRetriever,
  DocumentRetriever,
  LiveModelProvider,
  LiveSpeechProvider,
  OpenAICompatibleModelProvider,
  HttpSystemPort,
} from "./rev4/index.mjs";
import { structuredReadReply } from "./rev4/structured-read-reply.mjs";
import {
  CONTRACT_VERSION,
  ERROR_CODES,
  validateCoreEvent,
  validateCoreInput,
} from "./rev4/contracts.mjs";
import {
  buildLegacyMemoryEmbeddingModelKey,
  buildMemoryEmbeddingModelKey,
  buildRemoteMemoryEmbeddingModelKey,
  memoryEmbeddingDimensionsForModelKey,
} from "./rev4/memory-embedding-profile.mjs";

export function createSpeechProvider(config) {
  if (!config.audioEnabled) return undefined;
  return new LiveSpeechProvider({
    ttsBaseUrl: config.ttsBaseUrl,
    authToken: config.ttsAuthToken,
  });
}

export function createGatewayApp(config, dependencies = {}) {
  let memoryEmbeddingDimensions = null;
  if (config.vectorMemoryEnabled) {
    const configuredDimensions = memoryEmbeddingDimensionsForModelKey(
      config.memoryEmbeddingModelKey,
    );
    let supportedProfile = false;
    try {
      supportedProfile =
        config.aiProvider === "openai_compat"
          ? config.memoryEmbeddingModelKey ===
            buildRemoteMemoryEmbeddingModelKey(config.embeddingModel)
          : [
              buildMemoryEmbeddingModelKey(
                config.embeddingModel,
                config.embeddingModelDigest,
              ),
              buildLegacyMemoryEmbeddingModelKey(
                config.embeddingModel,
                config.embeddingModelDigest,
              ),
            ].includes(config.memoryEmbeddingModelKey);
    } catch {
      // The factory rejects incomplete direct config below.
    }
    if (!configuredDimensions || !supportedProfile) {
      throw new TypeError(
        "Vector Memory requires a digest-pinned supported 512D or legacy 768D embedding profile.",
      );
    }
    memoryEmbeddingDimensions = configuredDimensions;
  }

  const modelResourceGuard = dependencies.modelResourceGuard || null;
  const guardedModelCall = (model, role, signal, operation) => {
    if (!modelResourceGuard) return operation();
    return modelResourceGuard.run({ model, role, signal, operation });
  };
  const ollama = dependencies.ollama || new OllamaClient(config);
  const embeddingClient =
    dependencies.embeddingClient || new EmbeddingClient(config);
  const plannerEngine =
    dependencies.plannerEngine || new PlannerEngine(ollama, config);

  const modelProvider =
    dependencies.modelProvider ||
    (config.aiProvider === "openai_compat"
      ? new OpenAICompatibleModelProvider({
          personaModel: config.personaModel,
          routerModel: config.routerModel,
          plannerModel: config.plannerModel,
          deepModel: config.deepModel,
          embeddingModel: config.embeddingModel,
          memoryEmbeddingModelKey: config.memoryEmbeddingModelKey,
          numPredict: config.numPredict,
          apiBaseUrl: config.aiApiBaseUrl,
          apiKey: config.aiApiKey,
          reasoningEffort: config.aiReasoningEffort,
          disableThinking: config.aiDisableThinking,
        })
      : null) ||
    new LiveModelProvider({
      ollamaBaseUrl: config.ollamaBaseUrl,
      personaModel: config.personaModel,
      routerModel: config.routerModel,
      plannerModel: config.plannerModel,
      deepModel: config.deepModel,
      embeddingModel: config.embeddingModel,
      embeddingModelDigest: config.embeddingModelDigest,
      memoryEmbeddingModelKey: config.memoryEmbeddingModelKey,
      modelResourceGuard,
      numCtx: config.numCtx,
      numPredict: config.numPredict,
    });

  const systemPort =
    dependencies.systemPort ||
    new HttpSystemPort({
      systemBaseUrl: config.systemBaseUrl || "http://127.0.0.1:3000",
      token: config.systemServiceToken || config.gatewayToken,
      embeddingModelKey: config.memoryEmbeddingModelKey,
    });

  const vectorMemoryRetriever = config.vectorMemoryEnabled
    ? new VectorMemoryRetriever({
        modelProvider,
        candidateStore: systemPort,
        options: {
          dimensions: memoryEmbeddingDimensions,
          topK: 5,
          minSimilarity: config.memoryMinSimilarity,
          embeddingModelKey: config.memoryEmbeddingModelKey,
        },
      })
    : null;
  const documentRetriever = new DocumentRetriever(systemPort);
  const memoryExtractor = config.vectorMemoryEnabled
    ? new MemoryExtractor(systemPort, modelProvider, {
        embeddingModelKey: config.memoryEmbeddingModelKey,
        automaticStoreEnabled: config.automaticMemoryEnabled,
      })
    : null;

  const speechProvider = dependencies.speechProvider;
  const liveSpeechProvider = speechProvider || createSpeechProvider(config);

  const coreRunner =
    dependencies.coreRunner ||
    new CoreRunner({
      modelProvider,
      systemPort,
      speechProvider: liveSpeechProvider,
      audioAvailable: config.audioEnabled,
      vectorMemoryRetriever,
      documentRetriever,
      memoryExtractor,
      onDiagnostic: (record) => {
        console.error(JSON.stringify({ source: "ai-core", ...record }));
      },
    });

  const activeRuns = new Map();
  let activeInferences = 0;
  const startedAt = Date.now();

  function sendJson(res, statusCode, body, extraHeaders = {}) {
    if (res.writableEnded || res.headersSent || res.destroyed) return;
    const data = JSON.stringify(body);
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(data),
      ...extraHeaders,
    });
    res.end(data);
  }

  function readBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
      let bytesRead = 0;
      const chunks = [];

      req.on("data", (chunk) => {
        bytesRead += chunk.length;
        if (bytesRead > maxBytes) {
          const err = new Error(
            `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
          );
          err.status = 413;
          err.code = "PAYLOAD_TOO_LARGE";
          req.destroy(err);
          reject(err);
          return;
        }
        chunks.push(chunk);
      });

      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        if (!raw.trim()) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          resolve(parsed);
        } catch {
          const err = new Error("Invalid JSON body.");
          err.status = 400;
          err.code = "INVALID_JSON";
          reject(err);
        }
      });

      req.on("error", (err) => reject(err));
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
    const method = req.method.toUpperCase();
    const pathname = url.pathname;

    // CORS preflight / security headers
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
      });
      res.end();
      return;
    }

    try {
      // 1. Health check (GET /health)
      if (method === "GET" && pathname === "/health") {
        // Keep liveness independent of the model catalog; /api/tags can be
        // slow on Windows when the Ollama model store is busy.
        const ollamaHealth = await ollama.checkConnectivity();
        const memoryEmbeddingModelKey =
          typeof config.memoryEmbeddingModelKey === "string" &&
          config.memoryEmbeddingModelKey.trim()
            ? config.memoryEmbeddingModelKey.trim()
            : null;
        const responseBody = {
          status: ollamaHealth.ok ? "ok" : "degraded",
          gateway: {
            uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
            active_inferences: activeInferences,
            max_concurrent: config.maxConcurrentRequests,
            default_model: config.defaultModel,
            router_model: config.routerModel,
            embedding_model: config.embeddingModel,
            ai_core: {
              persona_model: config.personaModel || config.defaultModel || null,
              router_model: config.routerModel || null,
              fast_planner_model: config.plannerModel || null,
              deep_planner_model: config.deepModel || null,
              context_limits: {
                standard: config.numCtx ?? 8192,
                router: 2048,
                memory_extraction: Math.min(config.numCtx ?? 8192, 4096),
              },
              memory: {
                vector_enabled: Boolean(config.vectorMemoryEnabled),
                automatic_capture_enabled: Boolean(
                  config.automaticMemoryEnabled,
                ),
                embedding_profile_configured: Boolean(memoryEmbeddingModelKey),
                embedding_model: memoryEmbeddingModelKey
                  ? config.embeddingModel || "embeddinggemma:latest"
                  : null,
                embedding_profile_key: memoryEmbeddingModelKey,
                embedding_dimensions: memoryEmbeddingModelKey
                  ? memoryEmbeddingDimensionsForModelKey(
                      memoryEmbeddingModelKey,
                    )
                  : null,
              },
              audio_enabled: Boolean(config.audioEnabled),
            },
          },
          ollama: {
            ...ollamaHealth,
            model_inventory_checked: false,
          },
        };
        sendJson(res, ollamaHealth.ok ? 200 : 503, responseBody);
        return;
      }

      // 2. Models list (GET /v1/models)
      if (method === "GET" && pathname === "/v1/models") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        const health = await ollama.checkHealth();
        sendJson(res, 200, {
          default_model: config.defaultModel,
          router_model: config.routerModel,
          embedding_model: config.embeddingModel,
          allowed_models: Array.from(config.allowedModels),
          installed_models: health.installedModels || [],
        });
        return;
      }

      // 3. Intent Router (POST /v1/router/intent)
      if (method === "POST" && pathname === "/v1/router/intent") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        const body = await readBody(req, config.maxBodyBytes);
        const routed = routeIntent(body.message || "");
        sendJson(res, 200, routed);
        return;
      }

      // 4. Memory Embeddings (POST /v1/embeddings/embed)
      if (method === "POST" && pathname === "/v1/embeddings/embed") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          const input = body.input ?? body.text ?? body.prompt;
          if (!input) {
            sendJson(res, 400, {
              error: {
                code: "BAD_REQUEST",
                message:
                  "Field 'input' (string or array of strings) is required.",
              },
            });
            return;
          }

          if (Array.isArray(input)) {
            const model = body.model || config.embeddingModel;
            const batchResult = await guardedModelCall(
              model,
              "classification_embedding",
              abortController.signal,
              () =>
                embeddingClient.embedBatch(
                  input,
                  body.model,
                  abortController.signal,
                ),
            );
            sendJson(res, 200, batchResult);
          } else {
            const model = body.model || config.embeddingModel;
            const singleResult = await guardedModelCall(
              model,
              "classification_embedding",
              abortController.signal,
              () =>
                embeddingClient.embed(
                  String(input),
                  body.model,
                  abortController.signal,
                ),
            );
            sendJson(res, 200, singleResult);
          }
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: {
              code: err.code || "EMBEDDING_ERROR",
              message: err.message,
            },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 5. Fast Tool Planner (POST /v1/planner/plan)
      if (method === "POST" && pathname === "/v1/planner/plan") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          if (!body.message || typeof body.message !== "string") {
            sendJson(res, 400, {
              error: {
                code: "BAD_REQUEST",
                message: "Field 'message' is required.",
              },
            });
            return;
          }

          const model = body.model || plannerEngine.fastModel;
          const planResult = await guardedModelCall(
            model,
            "fast_planner",
            abortController.signal,
            () =>
              plannerEngine.planFast({
                message: body.message,
                domains: body.domains || [],
                customTools: body.tools || null,
                modelOverride: body.model || null,
                signal: abortController.signal,
              }),
          );

          sendJson(res, 200, planResult);
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "PLANNER_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 6. Deep Multi-step Planner (POST /v1/deep-planner/plan)
      if (method === "POST" && pathname === "/v1/deep-planner/plan") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          if (!body.message || typeof body.message !== "string") {
            sendJson(res, 400, {
              error: {
                code: "BAD_REQUEST",
                message: "Field 'message' is required.",
              },
            });
            return;
          }

          const model = body.model || plannerEngine.deepModel;
          const deepResult = await guardedModelCall(
            model,
            "deep_planner",
            abortController.signal,
            () =>
              plannerEngine.planDeep({
                message: body.message,
                context: body.context || {},
                availableTools: body.tools || null,
                modelOverride: body.model || null,
                signal: abortController.signal,
              }),
          );

          sendJson(res, 200, deepResult);
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: {
              code: err.code || "DEEP_PLANNER_ERROR",
              message: err.message,
            },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 7. Companion Persona Speak (POST /v1/persona/speak)
      if (method === "POST" && pathname === "/v1/persona/speak") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          const userMsg = body.user_message || body.message || "";

          const personaPayload = buildPersonaPayload({
            userMessage: userMsg,
            toolResults: body.tool_results || [],
            memories: body.memories || [],
            conversationHistory: body.conversation_history || [],
            personaPrompt: body.persona_prompt || undefined,
          });

          const persona = await generatePersonaResponse(
            ollama,
            {
              model: body.model || config.defaultModel,
              messages: personaPayload.messages,
              responseSchema: personaPayload.response_schema,
              think: false,
              temperature: body.temperature ?? 0.5,
              numCtx: config.numCtx,
              numPredict: config.numPredict,
              signal: abortController.signal,
            },
            userMsg,
          );

          sendJson(res, 200, {
            user_message: userMsg,
            assistant: persona.assistant,
            model_used: persona.result.model,
            duration_ms: persona.durationMs,
            persona_retry_count: persona.retryCount,
          });
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "PERSONA_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 8. Unified Assistant Pipeline (POST /v1/assistant/chat)
      if (method === "POST" && pathname === "/v1/assistant/chat") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          const userText = (body.message || "").trim();
          if (
            !userText &&
            (!body.tool_results || body.tool_results.length === 0)
          ) {
            sendJson(res, 400, {
              error: {
                code: "BAD_REQUEST",
                message: "Field 'message' or 'tool_results' is required.",
              },
            });
            return;
          }

          const requestId = body.request_id || crypto.randomUUID();

          const rawToolResults = body.tool_results || [];
          const sanitizedTools = sanitizeToolResults(rawToolResults);
          const hasToolResults = sanitizedTools.length > 0;

          if (hasToolResults) {
            const agendaResult = sanitizedTools.find(
              (toolResult) =>
                (toolResult.tool || toolResult.name) === "get_today_agenda" &&
                toolResult.status === "success" &&
                Array.isArray(toolResult.result?.tasks) &&
                Array.isArray(toolResult.result?.events),
            );
            if (agendaResult) {
              const data = agendaResult.result;
              const text = structuredReadReply({
                routed: null,
                locale: body.locale || "th-TH",
                receipts: [
                  {
                    executorKey: "tasks.today.read",
                    status: "succeeded",
                    effect: "read",
                    data: {
                      tasks: data.tasks.map((task) => ({
                        title: task.title,
                        due_at_local: task.due_at_local ?? task.due_at ?? null,
                      })),
                      truncated:
                        data.truncated?.tasks === true ||
                        data.truncated === true,
                    },
                  },
                  {
                    executorKey: "events.today.read",
                    status: "succeeded",
                    effect: "read",
                    data: {
                      events: data.events.map((event) => ({
                        title: event.title,
                        start_at_local:
                          event.start_at_local ?? event.start_at ?? null,
                        end_at_local:
                          event.end_at_local ?? event.end_at ?? null,
                      })),
                      truncated:
                        data.truncated?.events === true ||
                        data.truncated === true,
                    },
                  },
                ],
              });
              if (text) {
                sendJson(res, 200, {
                  request_id: requestId,
                  user_text: userText,
                  intent: "tool_resolved",
                  tool_calls: [],
                  tool_results: sanitizedTools,
                  memories: body.memories || [],
                  assistant: {
                    text,
                    emotion: "neutral",
                    intent: "inform",
                    intensity: 0.5,
                    conversation_state: "normal",
                  },
                });
                return;
              }
            }

            const personaPayload = buildPersonaPayload({
              userMessage: userText,
              toolResults: sanitizedTools,
              memories: body.memories || [],
              conversationHistory: body.conversation_history || [],
            });

            const persona = await generatePersonaResponse(
              ollama,
              {
                model: body.persona_model || config.defaultModel,
                messages: personaPayload.messages,
                responseSchema: personaPayload.response_schema,
                think: false,
                temperature: body.temperature ?? personaPayload.temperature,
                numCtx: config.numCtx,
                numPredict: config.numPredict,
                signal: abortController.signal,
              },
              userText,
            );

            sendJson(res, 200, {
              request_id: requestId,
              user_text: userText,
              intent: "tool_resolved",
              tool_calls: [],
              tool_results: sanitizedTools,
              memories: body.memories || [],
              assistant: persona.assistant,
              persona_retry_count: persona.retryCount,
            });
            return;
          }

          const routing = routeIntent(userText);

          if (routing.intent === "conversation") {
            const personaPayload = buildPersonaPayload({
              userMessage: userText,
              toolResults: [],
              memories: body.memories || [],
              conversationHistory: body.conversation_history || [],
            });

            const model = body.persona_model || config.defaultModel;
            const persona = await guardedModelCall(
              model,
              model === config.deepModel ? "deep_planner" : "persona",
              abortController.signal,
              () =>
                generatePersonaResponse(
                  ollama,
                  {
                    model,
                    messages: personaPayload.messages,
                    responseSchema: personaPayload.response_schema,
                    think: false,
                    temperature: 0.6,
                    numCtx: config.numCtx,
                    numPredict: config.numPredict,
                    signal: abortController.signal,
                  },
                  userText,
                ),
            );

            sendJson(res, 200, {
              request_id: requestId,
              user_text: userText,
              intent: "conversation",
              tool_calls: [],
              tool_results: [],
              memories: body.memories || [],
              assistant: persona.assistant,
              persona_retry_count: persona.retryCount,
            });
            return;
          }

          const dynamicTools = getDynamicToolSchemas(routing.domains);
          const plannerModel = body.planner_model || config.defaultModel;
          const planResult = await guardedModelCall(
            plannerModel,
            plannerModel === config.deepModel ? "deep_planner" : "fast_planner",
            abortController.signal,
            () =>
              plannerEngine.planFast({
                message: userText,
                domains: routing.domains,
                customTools: dynamicTools,
                modelOverride: plannerModel,
                signal: abortController.signal,
              }),
          );

          sendJson(res, 200, {
            request_id: requestId,
            user_text: userText,
            intent: routing.intent,
            requires_tool_execution: planResult.requires_tool_execution,
            tool_calls: planResult.tool_calls,
            tool_results: [],
            memories: body.memories || [],
            assistant: {
              text: planResult.requires_tool_execution
                ? "กำลังดำเนินการตามคำขอของคุณ..."
                : planResult.raw_content || "",
              emotion: "thinking",
              intent: "action",
              intensity: 0.5,
              conversation_state: "focused",
            },
          });
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "INTERNAL_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 9. Raw Chat completion (POST /v1/chat)
      if (method === "POST" && pathname === "/v1/chat") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message:
                  "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          res.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });
          req.on("aborted", () => abortController.abort());

          const body = await readBody(req, config.maxBodyBytes);
          if (!body || typeof body !== "object") {
            sendJson(res, 400, {
              error: {
                code: "INVALID_BODY",
                message: "Request body must be a JSON object.",
              },
            });
            return;
          }

          if (!Array.isArray(body.messages) || body.messages.length === 0) {
            sendJson(res, 400, {
              error: {
                code: "INVALID_MESSAGES",
                message: "Field 'messages' must be a non-empty array.",
              },
            });
            return;
          }

          for (const msg of body.messages) {
            if (
              !msg ||
              typeof msg !== "object" ||
              !msg.role ||
              msg.content === undefined
            ) {
              sendJson(res, 400, {
                error: {
                  code: "INVALID_MESSAGE_SHAPE",
                  message: "Each message must have 'role' and 'content'.",
                },
              });
              return;
            }
          }

          if (body.temperature !== undefined) {
            const temp = Number(body.temperature);
            if (Number.isNaN(temp) || temp < 0 || temp > 2) {
              sendJson(res, 400, {
                error: {
                  code: "INVALID_TEMPERATURE",
                  message: "Temperature must be a number between 0.0 and 2.0.",
                },
              });
              return;
            }
          }

          const model = body.model || config.defaultModel;
          const result = await guardedModelCall(
            model,
            model === config.deepModel ? "deep_planner" : "persona",
            abortController.signal,
            () =>
              ollama.chat({
                model: body.model,
                messages: body.messages,
                tools: body.tools,
                responseSchema: body.response_schema || body.format,
                temperature: body.temperature,
                numCtx: body.num_ctx ?? body.options?.num_ctx ?? config.numCtx,
                numPredict:
                  body.num_predict ??
                  body.options?.num_predict ??
                  config.numPredict,
                signal: abortController.signal,
              }),
          );

          sendJson(res, 200, result);
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "INTERNAL_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 10. Rev4 Runs Streaming (POST /internal/rev4/runs)
      if (method === "POST" && pathname === "/internal/rev4/runs") {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        let body;
        try {
          body = await readBody(req, config.maxBodyBytes);
        } catch (err) {
          sendJson(res, err.status || 400, {
            error: { code: err.code || "INVALID_BODY", message: err.message },
          });
          return;
        }

        const { coreInput, grant, options = {} } = body;
        if (!coreInput || !grant) {
          sendJson(res, 400, {
            error: {
              code: "INVALID_REQUEST",
              message: "Fields 'coreInput' and 'grant' are required.",
            },
          });
          return;
        }

        const runId = coreInput.runId;
        if (!runId) {
          sendJson(res, 400, {
            error: {
              code: "INVALID_RUN_ID",
              message: "'coreInput.runId' is required.",
            },
          });
          return;
        }

        try {
          validateCoreInput(coreInput);
        } catch (err) {
          sendJson(res, 400, {
            error: {
              code: err.code || "CONTRACT_MISMATCH",
              message: err.message || "Invalid Rev4 CoreInput.",
            },
          });
          return;
        }

        if (
          activeRuns.has(runId) ||
          activeInferences >= config.maxConcurrentRequests
        ) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message: activeRuns.has(runId)
                  ? "Gateway is already processing this run."
                  : "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        activeInferences += 1;
        const abortController = new AbortController();
        activeRuns.set(runId, abortController);

        res.on("close", () => {
          if (!res.writableEnded) abortController.abort();
        });
        req.on("aborted", () => abortController.abort());

        res.writeHead(200, {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });

        const emittedEvents = [];
        const onEvent = (event) => {
          emittedEvents.push(event);
          if (!res.writableEnded && !res.destroyed) {
            res.write(JSON.stringify(event) + "\n");
          }
        };

        try {
          await coreRunner.run(coreInput, grant, {
            ...options,
            signal: abortController.signal,
            onEvent,
          });
        } catch (err) {
          if (!res.writableEnded && !res.destroyed) {
            const hasFinal = emittedEvents.some(
              (event) => event.type === "text.final",
            );
            const hasTerminal = emittedEvents.some(
              (event) =>
                event.type === "run.state" &&
                ["completed", "failed", "cancelled"].includes(event.data.state),
            );

            if (!hasFinal && !hasTerminal) {
              let sequence = (emittedEvents.at(-1)?.seq || 0) + 1;
              const emitFallback = (type, data) => {
                const event = {
                  contractVersion: CONTRACT_VERSION,
                  runId,
                  epoch: coreInput.epoch || 1,
                  seq: sequence++,
                  timestamp: new Date().toISOString(),
                  type,
                  data,
                };
                validateCoreEvent(event);
                emittedEvents.push(event);
                res.write(JSON.stringify(event) + "\n");
              };
              const hasAccepted = emittedEvents.some(
                (event) =>
                  event.type === "run.state" && event.data.state === "accepted",
              );
              const hasRunning = emittedEvents.some(
                (event) =>
                  event.type === "run.state" && event.data.state === "running",
              );
              if (!hasAccepted)
                emitFallback("run.state", { state: "accepted" });
              if (!hasRunning) emitFallback("run.state", { state: "running" });

              if (abortController.signal.aborted) {
                emitFallback("run.state", { state: "cancelled" });
              } else {
                if (
                  !emittedEvents.some((event) => event.type === "run.error")
                ) {
                  const code = ERROR_CODES.includes(err?.code)
                    ? err.code
                    : "MODEL_UNAVAILABLE";
                  emitFallback("run.error", { code, retryable: true });
                }
                emitFallback("run.state", { state: "failed" });
              }
            }
          }
        } finally {
          if (activeRuns.get(runId) === abortController) {
            activeRuns.delete(runId);
          }
          activeInferences = Math.max(0, activeInferences - 1);
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
        }
        return;
      }

      // 11. Rev4 Cancel Run (POST /internal/rev4/runs/:id/cancel)
      const cancelMatch = pathname.match(
        /^\/internal\/rev4\/runs\/([^/]+)\/cancel$/,
      );
      if (method === "POST" && cancelMatch) {
        const auth = validateAuthorization(
          req.headers.authorization,
          config.gatewayToken,
        );
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        const targetRunId = cancelMatch[1];
        const activeRun = activeRuns.get(targetRunId);
        if (activeRun) {
          activeRun.abort();
          sendJson(res, 200, { ok: true, cancelled: true, runId: targetRunId });
        } else {
          sendJson(res, 200, {
            ok: true,
            cancelled: false,
            runId: targetRunId,
            message: "Run not active or already finished.",
          });
        }
        return;
      }

      // Default 404
      sendJson(res, 404, {
        error: {
          code: "NOT_FOUND",
          message: `Endpoint ${method} ${pathname} not found.`,
        },
      });
    } catch (err) {
      sendJson(res, 500, {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: err.message || "An unexpected error occurred.",
        },
      });
    }
  });

  return {
    server,
    config,
    ollama,
    embeddingClient,
    plannerEngine,
    modelProvider,
  };
}
