import { loadConfig } from "./config.mjs";
import { createGatewayApp } from "./app.mjs";
import { RuntimeResourceGuard } from "./rev4/runtime-resource-guard.mjs";

const config = loadConfig();
// Hosted providers use no local RAM/VRAM, so only Ollama needs the guard.
const modelResourceGuard =
  config.aiProvider === "openai_compat"
    ? null
    : new RuntimeResourceGuard({
        ollamaBaseUrl: config.ollamaBaseUrl,
        gpuRequired: config.numGpu !== 0,
        maxLoadedModels: process.env.OLLAMA_MAX_LOADED_MODELS,
      });
const { server } = createGatewayApp(config, { modelResourceGuard });

server.listen(config.port, config.host, () => {
  console.log(
    `[Home AI Gateway] Listening on http://${config.host}:${config.port}`,
  );
  console.log(
    `[Home AI Gateway] AI provider: ${config.aiProvider === "openai_compat" ? new URL(config.aiApiBaseUrl).host : `Ollama ${config.ollamaBaseUrl}`}`,
  );
  console.log(
    `[Home AI Gateway] Default Model: ${config.defaultModel} (num_gpu: ${config.numGpu ?? "auto"})`,
  );
  console.log(
    `[Home AI Gateway] Auth Token: ${config.gatewayToken ? "Configured" : "MISSING (Requests will be rejected)"}`,
  );
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
