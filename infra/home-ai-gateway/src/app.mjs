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
  parseAndRepairPersonaResponse,
  sanitizeToolResults,
} from "./persona-engine.mjs";
import {
  CoreRunner,
  LiveModelProvider,
  HttpSystemPort,
  FakeSystemPort,
} from "./rev4/index.mjs";

export function createGatewayApp(config, dependencies = {}) {
  const ollama = dependencies.ollama || new OllamaClient(config);
  const embeddingClient = dependencies.embeddingClient || new EmbeddingClient(config);
  const plannerEngine = dependencies.plannerEngine || new PlannerEngine(ollama, config);

  const modelProvider = dependencies.modelProvider || new LiveModelProvider({
    ollamaBaseUrl: config.ollamaBaseUrl,
    personaModel: config.personaModel,
    plannerModel: config.plannerModel,
    embeddingModel: config.embeddingModel,
  });

  const systemPort = dependencies.systemPort || new HttpSystemPort({
    systemBaseUrl: config.systemBaseUrl || "http://127.0.0.1:3000",
    token: config.systemServiceToken || config.gatewayToken,
  });

  const speechProvider = dependencies.speechProvider;

  const coreRunner = dependencies.coreRunner || new CoreRunner({
    modelProvider,
    systemPort,
    speechProvider,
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
          const err = new Error(`Request payload exceeds maximum allowed size (${maxBytes} bytes).`);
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
        const ollamaHealth = await ollama.checkHealth();
        const responseBody = {
          status: ollamaHealth.ok ? "ok" : "degraded",
          gateway: {
            uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
            active_inferences: activeInferences,
            max_concurrent: config.maxConcurrentRequests,
            default_model: config.defaultModel,
            embedding_model: config.embeddingModel,
          },
          ollama: ollamaHealth,
        };
        sendJson(res, ollamaHealth.ok ? 200 : 503, responseBody);
        return;
      }

      // 2. Models list (GET /v1/models)
      if (method === "GET" && pathname === "/v1/models") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        const health = await ollama.checkHealth();
        sendJson(res, 200, {
          default_model: config.defaultModel,
          embedding_model: config.embeddingModel,
          allowed_models: Array.from(config.allowedModels),
          installed_models: health.installedModels || [],
        });
        return;
      }

      // 3. Intent Router (POST /v1/router/intent)
      if (method === "POST" && pathname === "/v1/router/intent") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        const body = await readBody(req, config.maxBodyBytes);
        const routed = routeIntent(body.message || "");
        sendJson(res, 200, routed);
        return;
      }

      // 4. Memory Embeddings (POST /v1/embeddings/embed)
      if (method === "POST" && pathname === "/v1/embeddings/embed") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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
            sendJson(res, 400, { error: { code: "BAD_REQUEST", message: "Field 'input' (string or array of strings) is required." } });
            return;
          }

          if (Array.isArray(input)) {
            const batchResult = await embeddingClient.embedBatch(input, body.model, abortController.signal);
            sendJson(res, 200, batchResult);
          } else {
            const singleResult = await embeddingClient.embed(String(input), body.model, abortController.signal);
            sendJson(res, 200, singleResult);
          }
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "EMBEDDING_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 5. Fast Tool Planner (POST /v1/planner/plan)
      if (method === "POST" && pathname === "/v1/planner/plan") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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
            sendJson(res, 400, { error: { code: "BAD_REQUEST", message: "Field 'message' is required." } });
            return;
          }

          const planResult = await plannerEngine.planFast({
            message: body.message,
            domains: body.domains || [],
            customTools: body.tools || null,
            modelOverride: body.model || null,
            signal: abortController.signal,
          });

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
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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
            sendJson(res, 400, { error: { code: "BAD_REQUEST", message: "Field 'message' is required." } });
            return;
          }

          const deepResult = await plannerEngine.planDeep({
            message: body.message,
            context: body.context || {},
            availableTools: body.tools || null,
            modelOverride: body.model || null,
            signal: abortController.signal,
          });

          sendJson(res, 200, deepResult);
        } catch (err) {
          sendJson(res, err.status || 500, {
            error: { code: err.code || "DEEP_PLANNER_ERROR", message: err.message },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 7. Companion Persona Speak (POST /v1/persona/speak)
      if (method === "POST" && pathname === "/v1/persona/speak") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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

          const result = await ollama.chat({
            model: body.model || config.defaultModel,
            messages: personaPayload.messages,
            responseSchema: personaPayload.response_schema,
            think: false,
            temperature: body.temperature ?? 0.5,
            numCtx: 16384,
            numPredict: 1024,
            signal: abortController.signal,
          });

          const assistantOutput = parseAndRepairPersonaResponse(result.message?.content);

          sendJson(res, 200, {
            user_message: userMsg,
            assistant: assistantOutput,
            model_used: result.model,
            duration_ms: Math.round((result.total_duration || 0) / 1000000),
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
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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
          if (!userText && (!body.tool_results || body.tool_results.length === 0)) {
            sendJson(res, 400, { error: { code: "BAD_REQUEST", message: "Field 'message' or 'tool_results' is required." } });
            return;
          }

          const requestId = body.request_id || crypto.randomUUID();

          const rawToolResults = body.tool_results || [];
          const sanitizedTools = sanitizeToolResults(rawToolResults);
          const hasToolResults = sanitizedTools.length > 0;

          if (hasToolResults) {
            const personaPayload = buildPersonaPayload({
              userMessage: userText,
              toolResults: sanitizedTools,
              memories: body.memories || [],
              conversationHistory: body.conversation_history || [],
            });

            const personaRes = await ollama.chat({
              model: body.persona_model || config.defaultModel,
              messages: personaPayload.messages,
              responseSchema: personaPayload.response_schema,
              think: false,
              temperature: body.temperature ?? personaPayload.temperature,
              numCtx: 16384,
              numPredict: 1024,
              signal: abortController.signal,
            });

            const assistantData = parseAndRepairPersonaResponse(personaRes.message?.content);

            sendJson(res, 200, {
              request_id: requestId,
              user_text: userText,
              intent: "tool_resolved",
              tool_calls: [],
              tool_results: sanitizedTools,
              memories: body.memories || [],
              assistant: assistantData,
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

            const personaRes = await ollama.chat({
              model: body.persona_model || config.defaultModel,
              messages: personaPayload.messages,
              responseSchema: personaPayload.response_schema,
              think: false,
              temperature: 0.6,
              numCtx: 16384,
              numPredict: 1024,
              signal: abortController.signal,
            });

            const assistantData = parseAndRepairPersonaResponse(personaRes.message?.content);

            sendJson(res, 200, {
              request_id: requestId,
              user_text: userText,
              intent: "conversation",
              tool_calls: [],
              tool_results: [],
              memories: body.memories || [],
              assistant: assistantData,
            });
            return;
          }

          const dynamicTools = getDynamicToolSchemas(routing.domains);
          const planResult = await plannerEngine.planFast({
            message: userText,
            domains: routing.domains,
            customTools: dynamicTools,
            modelOverride: body.planner_model || config.defaultModel,
            signal: abortController.signal,
          });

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
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            { error: { code: "BUSY", message: "Gateway is currently busy processing another request." } },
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
            sendJson(res, 400, { error: { code: "INVALID_BODY", message: "Request body must be a JSON object." } });
            return;
          }

          if (!Array.isArray(body.messages) || body.messages.length === 0) {
            sendJson(res, 400, { error: { code: "INVALID_MESSAGES", message: "Field 'messages' must be a non-empty array." } });
            return;
          }

          for (const msg of body.messages) {
            if (!msg || typeof msg !== "object" || !msg.role || msg.content === undefined) {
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

          const result = await ollama.chat({
            model: body.model,
            messages: body.messages,
            tools: body.tools,
            responseSchema: body.response_schema || body.format,
            temperature: body.temperature,
            numCtx: body.num_ctx ?? body.options?.num_ctx ?? config.numCtx,
            numPredict: body.num_predict ?? body.options?.num_predict ?? config.numPredict,
            signal: abortController.signal,
          });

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
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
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

        const abortController = new AbortController();
        activeRuns.set(runId, abortController);

        res.on("close", () => {
          if (!res.writableEnded) abortController.abort();
        });
        req.on("aborted", () => abortController.abort());

        res.writeHead(200, {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
          "X-Accel-Buffering": "no",
        });

        const onEvent = (event) => {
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
            const errorEvent = {
              contractVersion: "0.1",
              runId,
              epoch: coreInput.epoch || 1,
              seq: 999999,
              type: "run.state",
              data: {
                state: abortController.signal.aborted ? "cancelled" : "failed",
                error: {
                  code: err.code || "INTERNAL_ERROR",
                  message: err.message,
                },
              },
            };
            res.write(JSON.stringify(errorEvent) + "\n");
          }
        } finally {
          activeRuns.delete(runId);
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
        }
        return;
      }

      // 11. Rev4 Cancel Run (POST /internal/rev4/runs/:id/cancel)
      const cancelMatch = pathname.match(/^\/internal\/rev4\/runs\/([^/]+)\/cancel$/);
      if (method === "POST" && cancelMatch) {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, { error: { code: auth.code, message: auth.message } });
          return;
        }

        const targetRunId = cancelMatch[1];
        const activeRun = activeRuns.get(targetRunId);
        if (activeRun) {
          activeRun.abort();
          activeRuns.delete(targetRunId);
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
        error: { code: "NOT_FOUND", message: `Endpoint ${method} ${pathname} not found.` },
      });
    } catch (err) {
      sendJson(res, 500, {
        error: { code: "INTERNAL_SERVER_ERROR", message: err.message || "An unexpected error occurred." },
      });
    }
  });

  return { server, config, ollama, embeddingClient, plannerEngine };
}
