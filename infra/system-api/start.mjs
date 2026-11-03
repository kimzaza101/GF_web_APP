import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const port = Number(process.env.PORT || 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 3002) {
  throw new Error("PORT must be 1..65535 and must not use Gateway port 3002.");
}
for (const name of [
  "AI_GATEWAY_TOKEN",
  "GATEWAY_TOKEN",
  "SYSTEM_INTERNAL_TOKEN",
]) {
  const value = process.env[name];
  if (!value || Buffer.byteLength(value, "utf8") < 32) {
    throw new Error(`${name} must contain at least 32 bytes.`);
  }
}
if (process.env.AI_GATEWAY_TOKEN !== process.env.GATEWAY_TOKEN) {
  throw new Error("AI_GATEWAY_TOKEN and GATEWAY_TOKEN must match.");
}

const children = new Map();
let stopping = false;
let exitCode = 0;
let killTimer;

function finish() {
  if (stopping && children.size === 0) {
    clearTimeout(killTimer);
    process.exitCode = exitCode;
  }
}

function stop(code, signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  process.exitCode = code;
  for (const child of children.values()) child.kill(signal);
  if (children.size) {
    killTimer = setTimeout(() => {
      console.log(
        "[launcher] Shutdown exceeded 10 seconds; forcing child termination.",
      );
      for (const child of children.values()) child.kill("SIGKILL");
      exitCode = 1;
      process.exitCode = 1;
    }, 10_000);
  }
  finish();
}

function launch(name, entry, env) {
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.set(name, child);
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (line) => {
      process.stdout.write(`[${name}] ${line}\n`);
    });
  }
  child.once("error", () => {
    console.log(`[launcher] Could not start ${name}.`);
    stop(1);
  });
  child.once("close", (code, signal) => {
    children.delete(name);
    if (!stopping) {
      console.log(
        `[launcher] ${name} exited (${signal || code}); stopping container.`,
      );
      stop(1);
    }
    finish();
  });
}

process.on("SIGTERM", () => stop(0, "SIGTERM"));
process.on("SIGINT", () => stop(0, "SIGINT"));

// Keep System signing/DB/maintenance credentials out of the Gateway child.
const gatewayEnvironment = { ...process.env };
for (const name of Object.keys(gatewayEnvironment)) {
  if (
    name.startsWith("REV4_GRANT_") ||
    ["DATABASE_URL", "SUPABASE_SECRET_KEY", "MAINTENANCE_TOKEN"].includes(name)
  ) {
    delete gatewayEnvironment[name];
  }
}
const apiEnvironment = { ...process.env };
delete apiEnvironment.AI_API_KEY;

launch("gateway", "infra/home-ai-gateway/src/server.mjs", {
  ...gatewayEnvironment,
  HOST: "127.0.0.1",
  PORT: "3002",
  GATEWAY_PORT: "3002",
  SYSTEM_BASE_URL: `http://127.0.0.1:${port}`,
});
launch("api", "apps/api/dist/main.js", {
  ...apiEnvironment,
  HOST: "0.0.0.0",
  PORT: String(port),
  SYSTEM_ALLOW_PUBLIC_BIND: "true",
  AI_GATEWAY_URL: "http://127.0.0.1:3002",
});
