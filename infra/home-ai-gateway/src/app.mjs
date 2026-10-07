import http from "node:http";
import { validateAuthorization } from "./auth.mjs";
import { OllamaClient } from "./ollama-client.mjs";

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

      // 3. Chat completion (POST /v1/chat)
      if (method === "POST" && pathname === "/v1/chat") {
        const auth = validateAuthorization(req.headers.authorization, config.gatewayToken);
        if (!auth.valid) {
          sendJson(res, auth.status, {
            error: { code: auth.code, message: auth.message },
          });
          return;
        }

        // Concurrency guard
        if (activeInferences >= config.maxConcurrentRequests) {
          sendJson(
            res,
            429,
            {
              error: {
                code: "BUSY",
                message: "Gateway is currently busy processing another request.",
              },
            },
            { "Retry-After": "3" },
          );
          return;
        }

        let body;
        try {
          body = await readBody(req, config.maxBodyBytes);
        } catch (err) {
          sendJson(res, err.status || 400, {
            error: { code: err.code || "BAD_REQUEST", message: err.message },
          });
          return;
        }

        // Validate payload
        if (!body || typeof body !== "object") {
          sendJson(res, 400, {
            error: { code: "INVALID_BODY", message: "Request body must be a JSON object." },
          });
          return;
        }

        if (!Array.isArray(body.messages) || body.messages.length === 0) {
          sendJson(res, 400, {
            error: { code: "INVALID_MESSAGES", message: "Field 'messages' must be a non-empty array." },
          });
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

        activeInferences += 1;
        try {
          const abortController = new AbortController();
          req.on("close", () => {
            if (!res.writableEnded) {
              abortController.abort();
            }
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
          const status = err.status || 500;
          sendJson(res, status, {
            error: {
              code: err.code || "INTERNAL_ERROR",
              message: err.message,
            },
          });
        } finally {
          activeInferences = Math.max(0, activeInferences - 1);
        }
        return;
      }

      // 4. Default 404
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

  return { server, config, ollama };
}
