import crypto from "node:crypto";
import http from "node:http";
import { validateAuthorization } from "./auth.mjs";
import { OllamaClient } from "./ollama-client.mjs";
import { routeIntent } from "./router.mjs";
import { getDynamicToolSchemas } from "./tools-registry.mjs";
import { buildPersonaPayload } from "./persona-engine.mjs";

export function createGatewayApp(config) {
  const ollama = new OllamaClient(config);
  let activeInferences = 0;
  const startedAt = Date.now();

  function sendJson(res, statusCode, body, extraHeaders = {}) {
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

      // 4. Raw Chat completion (POST /v1/chat)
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

        let body;
        try {
          body = await readBody(req, config.maxBodyBytes);
        } catch (err) {
          sendJson(res, err.status || 400, { error: { code: err.code || "BAD_REQUEST", message: err.message } });
          return;
        }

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
              error: { code: "INVALID_MESSAGE_SHAPE", message: "Each message must have 'role' and 'content'." },
            });
            return;
          }
        }

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          req.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });

          const result = await ollama.chat({
            model: body.model,
            messages: body.messages,
            tools: body.tools,
            responseSchema: body.response_schema || body.format,
            temperature: body.temperature,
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

      // 5. Unified Assistant Pipeline (POST /v1/assistant/chat) - Dual-Model Architecture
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

        const body = await readBody(req, config.maxBodyBytes);
        const userText = (body.message || "").trim();
        if (!userText && (!body.tool_results || body.tool_results.length === 0)) {
          sendJson(res, 400, { error: { code: "BAD_REQUEST", message: "Field 'message' or 'tool_results' is required." } });
          return;
        }

        activeInferences += 1;
        const requestId = body.request_id || crypto.randomUUID();

        try {
          const abortController = new AbortController();
          req.on("close", () => {
            if (!res.writableEnded) abortController.abort();
          });

          // Check if tool results are already executed & supplied
          const hasToolResults = Array.isArray(body.tool_results) && body.tool_results.length > 0;

          if (hasToolResults) {
            // STEP: Persona synthesis over verified results
            const personaPayload = buildPersonaPayload({
              userMessage: userText,
              toolResults: body.tool_results,
              memories: body.memories || [],
              conversationHistory: body.conversation_history || [],
            });

            const personaRes = await ollama.chat({
              model: body.persona_model || config.defaultModel,
              messages: personaPayload.messages,
              responseSchema: personaPayload.response_schema,
              temperature: personaPayload.temperature,
              signal: abortController.signal,
            });

            let assistantData = {
              text: personaRes.message?.content || "",
              emotion: "neutral",
              intent: "inform",
              intensity: 0.5,
              conversation_state: "normal",
            };

            try {
              if (personaRes.message?.content) {
                const parsed = JSON.parse(personaRes.message.content);
                assistantData = { ...assistantData, ...parsed };
              }
            } catch {
              // Plain text fallback
            }

            sendJson(res, 200, {
              request_id: requestId,
              user_text: userText,
              intent: "tool_resolved",
              tool_calls: [],
              tool_results: body.tool_results,
              memories: body.memories || [],
              assistant: assistantData,
            });
            return;
          }

          // STEP: Route Intent
          const routing = routeIntent(userText);

          if (routing.intent === "conversation") {
            // Route directly to Persona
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
              temperature: 0.6,
              signal: abortController.signal,
            });

            let assistantData = {
              text: personaRes.message?.content || "",
              emotion: "cheerful",
              intent: "greet",
              intensity: 0.6,
              conversation_state: "casual",
            };

            try {
              if (personaRes.message?.content) {
                const parsed = JSON.parse(personaRes.message.content);
                assistantData = { ...assistantData, ...parsed };
              }
            } catch {
              // Plain text fallback
            }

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

          // STEP: Tool Intent -> Fast Planner
          const dynamicTools = getDynamicToolSchemas(routing.domains);
          const plannerMessages = [
            {
              role: "system",
              content:
                "You are a deterministic tool planner. Do not roleplay. Do not produce conversational responses. Select the minimum required tools. Return only valid structured tool calls.",
            },
            { role: "user", content: userText },
          ];

          const plannerRes = await ollama.chat({
            model: body.planner_model || config.defaultModel,
            messages: plannerMessages,
            tools: dynamicTools,
            temperature: 0.1,
            signal: abortController.signal,
          });

          const toolCalls = plannerRes.message?.tool_calls || [];

          sendJson(res, 200, {
            request_id: requestId,
            user_text: userText,
            intent: routing.intent,
            requires_tool_execution: toolCalls.length > 0,
            tool_calls: toolCalls,
            tool_results: [],
            memories: body.memories || [],
            assistant: {
              text: toolCalls.length > 0 ? "กำลังดำเนินการตามคำขอของคุณ..." : plannerRes.message?.content || "",
              emotion: "focused",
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

  return { server, config, ollama };
}
