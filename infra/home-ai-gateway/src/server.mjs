import { loadConfig } from "./config.mjs";
import { createGatewayApp } from "./app.mjs";
import { RuntimeResourceGuard } from "./rev4/runtime-resource-guard.mjs";

const config = loadConfig();
const modelResourceGuard = new RuntimeResourceGuard({
  ollamaBaseUrl: config.ollamaBaseUrl,
  gpuRequired: config.numGpu !== 0,
  maxLoadedModels: process.env.OLLAMA_MAX_LOADED_MODELS,
});
const { server, prepareChat } = createGatewayApp(config, {
  modelResourceGuard,
});
const shutdown = new AbortController();

server.listen(config.port, config.host, () => {
  console.log(
    `[Home AI Gateway] Listening on http://${config.host}:${config.port}`,
  );
  console.log(`[Home AI Gateway] Upstream Ollama: ${config.ollamaBaseUrl}`);
  console.log(
    `[Home AI Gateway] Default Model: ${config.defaultModel} (num_gpu: ${config.numGpu ?? "auto"})`,
  );
  console.log(
    `[Home AI Gateway] Auth Token: ${config.gatewayToken ? "Configured" : "MISSING (Requests will be rejected)"}`,
  );
  // Prepare local speech, then Persona/embedding after listening. Startup
  // stays available when the existing resource reserves defer preparation.
  const startedAt = Date.now();
  void prepareChat({
    // F5 already allows a 240s cold load; leave room for the Ollama roles too.
    signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(300_000)]),
  })
    .then(() =>
      console.log(
        JSON.stringify({
          event: "chat_models_prepared",
          durationMs: Date.now() - startedAt,
        }),
      ),
    )
    .catch(() =>
      console.log(JSON.stringify({ event: "chat_model_preparation_deferred" })),
    );
});

process.on("SIGTERM", () => {
  shutdown.abort();
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  shutdown.abort();
  server.close(() => process.exit(0));
});
