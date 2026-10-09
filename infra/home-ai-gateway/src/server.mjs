import { loadConfig } from "./config.mjs";
import { createGatewayApp } from "./app.mjs";

const config = loadConfig();
const { server } = createGatewayApp(config);

server.listen(config.port, config.host, () => {
  console.log(`[Home AI Gateway] Listening on http://${config.host}:${config.port}`);
  console.log(`[Home AI Gateway] Upstream Ollama: ${config.ollamaBaseUrl}`);
  console.log(`[Home AI Gateway] Default Model: ${config.defaultModel} (num_gpu: ${config.numGpu ?? "auto"})`);
  console.log(`[Home AI Gateway] Auth Token: ${config.gatewayToken ? "Configured" : "MISSING (Requests will be rejected)"}`);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
