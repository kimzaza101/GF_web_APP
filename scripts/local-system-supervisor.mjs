import { execFile, execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const API_PORT = 3001;
const GATEWAY_PORT = 3002;
const TTS_API_PORT = 8090;
const F5_WARM_PORT = 8092;
const CONTROL_PORT = 3003;
const F5_COLD_MIN_FREE_RAM_BYTES = 5 * 1024 ** 3;
const F5_COLD_MIN_FREE_VRAM_MIB = 8192;
const REQUEST_TIMEOUT_MS = 1_500;
// Cold Python/Torch imports can exceed 30s on Windows before binding a port.
const START_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 500;
const STOP_GRACE_MS = 5_000;
const MAX_RESTARTS = 3;
const MAX_JSON_BYTES = 16 * 1024;
const MAX_LIFECYCLE_LOG_BYTES = 256 * 1024;
const ROTATED_LIFECYCLE_LOGS = 2;
const LIFECYCLE_LOG_NAME = "supervisor-lifecycle.jsonl";
const LIFECYCLE_EVENTS = new Set([
  "reuse",
  "started",
  "stopping",
  "stopped",
  "health-check",
  "restart",
  "restarted",
]);
const LIFECYCLE_SERVICES = new Set(["api", "nodeGateway", "ttsApi", "f5Warm"]);
const LIFECYCLE_STATES = new Set([
  "ready",
  "degraded",
  "unreachable",
  "occupied",
  "starting",
  "stopped",
  "owned-process",
  "unexpected-exit",
  "health-unreachable",
  "health-degraded",
  "health-occupied",
]);
const WINDOWS_CHILD_ENV_KEYS = [
  "PATH",
  "SYSTEMROOT",
  "WINDIR",
  "PROGRAMFILES",
  "PROGRAMW6432",
];
const API_GRANT_KEY_STORE_ENV_KEYS = ["REV4_GRANT_KEY_STORE_PATH"];
const API_AUTH_ENV_KEYS = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"];
const LEGACY_GRANT_KEY_ENV_KEYS = [
  "REV4_GRANT_KEY_ID",
  "REV4_GRANT_PRIVATE_KEY_PEM_B64",
  "REV4_GRANT_PUBLIC_KEY_PEM_B64",
  "REV4_GRANT_PUBLIC_KEYRING_JSON",
];
const API_AUDIO_ENV_KEYS = [
  "LOCAL_AUDIO_ENABLED",
  "LOCAL_TTS_BASE_URL",
  "LOCAL_TTS_AUTH_TOKEN",
];
const API_MEMORY_ENV_KEYS = [
  "LOCAL_MEMORY_ENABLED",
  "LOCAL_VECTOR_MEMORY_ENABLED",
  "LOCAL_MEMORY_AUTO_STORE_ENABLED",
  "LOCAL_MEMORY_EMBEDDING_MODEL_KEY",
];
const API_DOCUMENT_RAG_ENV_KEYS = [
  "LOCAL_DOCUMENT_RAG_ENABLED",
  "LOCAL_DOCUMENT_PDFTOTEXT_PATH",
];
const API_READONLY_PLUGIN_ENV_KEYS = [
  "SYSTEM_READONLY_PLUGINS_ENABLED",
  "SYSTEM_CONNECTOR_OWNER_ID",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_CALENDAR_REFRESH_TOKEN",
  "GOOGLE_GMAIL_REFRESH_TOKEN",
  "GOOGLE_DRIVE_REFRESH_TOKEN",
  "MOODLE_BASE_URL",
  "MOODLE_WS_TOKEN",
];
const GATEWAY_AUDIO_ENV_KEYS = API_AUDIO_ENV_KEYS;
const GATEWAY_MEMORY_ENV_KEYS = [
  "AI_VECTOR_MEMORY_ENABLED",
  "AI_AUTOMATIC_MEMORY_ENABLED",
  "AI_MEMORY_EMBEDDING_MODEL_KEY",
  "AI_MEMORY_MIN_SIMILARITY",
];
const GATEWAY_DOCUMENT_RAG_ENV_KEYS = ["AI_DOCUMENT_RAG_ENABLED"];
const GATEWAY_MODEL_ENV_KEYS = [
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
  "OLLAMA_PERSONA_MODEL",
  "OLLAMA_ROUTER_MODEL",
  "OLLAMA_PLANNER_MODEL",
  "OLLAMA_DEEP_MODEL",
  "EMBEDDING_MODEL",
  "EMBEDDING_MODEL_DIGEST",
  "OLLAMA_FALLBACK_MODELS",
  "OLLAMA_NUM_GPU",
  "OLLAMA_MAX_LOADED_MODELS",
  "AI_CORE_CONTEXT_LIMIT",
  "OLLAMA_NUM_PREDICT",
  "OLLAMA_MAX_TOKENS",
  "REQUEST_TIMEOUT_MS",
  "MAX_BODY_BYTES",
  "MAX_CONCURRENT_REQUESTS",
];

function timestamp(now) {
  return now().toISOString();
}

function emitLifecycle(event, service, state, now, attempt) {
  process.stdout.write(
    `${JSON.stringify(makeLifecycleEntry(event, service, state, now, attempt))}\n`,
  );
}

function makeLifecycleEntry(event, service, state, now, attempt) {
  if (
    !LIFECYCLE_EVENTS.has(event) ||
    !LIFECYCLE_SERVICES.has(service) ||
    !LIFECYCLE_STATES.has(state) ||
    (attempt !== undefined &&
      (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_RESTARTS + 1))
  ) {
    throw new Error("The supervisor lifecycle log entry is invalid.");
  }
  const entry = { at: timestamp(now), event, service, state };
  if (attempt !== undefined) entry.attempt = attempt;
  return entry;
}

function isPathInside(parentPath, childPath) {
  const relative = path.relative(parentPath, childPath);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function inspectRegularLogFile(filePath) {
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error("unsafe");
    }
    return stat;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return null;
    }
    throw new Error("A supervisor lifecycle log file is unsafe.");
  }
}

function ensureLifecycleLogDirectory(rootDir) {
  const absoluteRoot = path.resolve(rootDir);
  if (path.parse(absoluteRoot).root.toUpperCase() !== "D:\\") {
    throw new Error("Supervisor lifecycle logs must stay on the D: workspace.");
  }
  const realRoot = realpathSync(absoluteRoot);
  const dataDir = path.join(realRoot, ".local-data");
  const dataStat = lstatSync(dataDir);
  if (!dataStat.isDirectory() || dataStat.isSymbolicLink()) {
    throw new Error("The protected local data directory is unavailable.");
  }
  const realDataDir = realpathSync(dataDir);
  if (!isPathInside(realRoot, realDataDir)) {
    throw new Error("The protected local data directory escaped D:.");
  }

  const logDir = path.join(realDataDir, "logs");
  try {
    mkdirSync(logDir, { recursive: false });
  } catch (error) {
    if (
      !error ||
      typeof error !== "object" ||
      !("code" in error) ||
      error.code !== "EEXIST"
    ) {
      throw new Error(
        "Could not create the protected supervisor log directory.",
      );
    }
  }
  const logStat = lstatSync(logDir);
  const realLogDir = realpathSync(logDir);
  if (
    !logStat.isDirectory() ||
    logStat.isSymbolicLink() ||
    !isPathInside(realDataDir, realLogDir)
  ) {
    throw new Error("The supervisor log directory is unsafe.");
  }
  return realLogDir;
}

export function createPersistentLifecycleLogger(
  rootDir,
  {
    stdout = process.stdout,
    now = () => new Date(),
    maxBytes = MAX_LIFECYCLE_LOG_BYTES,
  } = {},
) {
  if (!Number.isInteger(maxBytes) || maxBytes < 128) {
    throw new Error("The lifecycle log size limit is invalid.");
  }
  const logDir = ensureLifecycleLogDirectory(rootDir);
  const currentPath = path.join(logDir, LIFECYCLE_LOG_NAME);
  const rotatedPaths = Array.from(
    { length: ROTATED_LIFECYCLE_LOGS },
    (_, index) => `${currentPath}.${index + 1}`,
  );

  const rotate = () => {
    for (const rotatedPath of rotatedPaths) inspectRegularLogFile(rotatedPath);
    rmSync(rotatedPaths.at(-1), { force: true });
    for (let index = rotatedPaths.length - 1; index > 0; index -= 1) {
      if (inspectRegularLogFile(rotatedPaths[index - 1])) {
        renameSync(rotatedPaths[index - 1], rotatedPaths[index]);
      }
    }
    if (inspectRegularLogFile(currentPath)) {
      renameSync(currentPath, rotatedPaths[0]);
    }
  };

  return (event, service, state, _now = now, attempt) => {
    const entry = makeLifecycleEntry(event, service, state, _now, attempt);
    const line = `${JSON.stringify(entry)}\n`;
    const lineBytes = Buffer.byteLength(line, "utf8");
    if (lineBytes > maxBytes) {
      throw new Error(
        "The supervisor lifecycle record exceeds its byte limit.",
      );
    }
    let current = inspectRegularLogFile(currentPath);
    if (current && current.size + lineBytes > maxBytes) {
      rotate();
      current = null;
    }
    appendFileSync(currentPath, line, {
      encoding: "utf8",
      flag: "a",
      mode: 0o600,
    });
    stdout.write(line);
  };
}

function verifyLocalDataAcl(rootDir) {
  const scriptPath = path.join(rootDir, "scripts", "local-data-acl.ps1");
  try {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        "-Mode",
        "verify",
      ],
      { cwd: rootDir, windowsHide: true, stdio: "ignore", timeout: 60_000 },
    );
  } catch {
    throw new Error(
      "The protected local data ACL must pass verification before supervisor startup.",
    );
  }
}

export function resolveSupervisorConfig(env, rootDir) {
  const rawDbPath = env.SYSTEM_SUPERVISOR_DB_PATH?.trim();
  const gatewayToken = env.SYSTEM_SUPERVISOR_GATEWAY_TOKEN;
  if (!rawDbPath || !path.isAbsolute(rawDbPath)) {
    throw new Error(
      "Set SYSTEM_SUPERVISOR_DB_PATH to an explicit absolute D: database path.",
    );
  }
  const absoluteDbPath = path.resolve(rawDbPath);
  const workspaceVolume = path.parse(path.resolve(rootDir)).root.toLowerCase();
  const databaseVolume = path.parse(absoluteDbPath).root.toLowerCase();
  if (
    databaseVolume !== workspaceVolume ||
    path.dirname(absoluteDbPath) === absoluteDbPath
  ) {
    throw new Error(
      "The supervised database must be a file on the workspace volume.",
    );
  }
  if (typeof gatewayToken !== "string" || gatewayToken.trim().length < 32) {
    throw new Error(
      "Set SYSTEM_SUPERVISOR_GATEWAY_TOKEN to a high-entropy value of at least 32 characters.",
    );
  }
  const suppliedSystemToken = env.SYSTEM_SUPERVISOR_SYSTEM_TOKEN?.trim();
  if (
    suppliedSystemToken &&
    Buffer.byteLength(suppliedSystemToken, "utf8") < 32
  ) {
    throw new Error(
      "SYSTEM_SUPERVISOR_SYSTEM_TOKEN must contain at least 32 bytes when supplied.",
    );
  }
  const systemInternalToken =
    suppliedSystemToken || randomBytes(32).toString("base64url");
  const audioEnabled = env.LOCAL_AUDIO_ENABLED?.trim().toLowerCase() === "true";
  const suppliedTtsToken = env.LOCAL_TTS_AUTH_TOKEN?.trim();
  if (
    audioEnabled &&
    suppliedTtsToken &&
    Buffer.byteLength(suppliedTtsToken, "utf8") < 32
  ) {
    throw new Error("LOCAL_TTS_AUTH_TOKEN must contain at least 32 bytes.");
  }
  const localTtsAuthToken = audioEnabled
    ? suppliedTtsToken ||
      createHmac("sha256", systemInternalToken)
        .update("GFWebApp/local-tts/v1", "utf8")
        .digest("base64url")
    : suppliedTtsToken || "";
  const apiPort = parseSupervisorPort(
    env.SYSTEM_SUPERVISOR_API_PORT,
    API_PORT,
    "SYSTEM_SUPERVISOR_API_PORT",
  );
  const gatewayPort = parseSupervisorPort(
    env.SYSTEM_SUPERVISOR_GATEWAY_PORT,
    GATEWAY_PORT,
    "SYSTEM_SUPERVISOR_GATEWAY_PORT",
  );
  if (apiPort === gatewayPort) {
    throw new Error("System API and Node Gateway ports must be different.");
  }
  const ttsPort = parseSupervisorPort(
    env.SYSTEM_SUPERVISOR_TTS_PORT,
    TTS_API_PORT,
    "SYSTEM_SUPERVISOR_TTS_PORT",
  );
  const f5WarmPort = parseSupervisorPort(
    env.SYSTEM_SUPERVISOR_F5_WARM_PORT,
    F5_WARM_PORT,
    "SYSTEM_SUPERVISOR_F5_WARM_PORT",
  );
  const controlPort = parseSupervisorPort(
    env.SYSTEM_SUPERVISOR_CONTROL_PORT,
    CONTROL_PORT,
    "SYSTEM_SUPERVISOR_CONTROL_PORT",
  );
  const configuredPorts = audioEnabled
    ? [apiPort, gatewayPort, ttsPort, f5WarmPort, controlPort]
    : [apiPort, gatewayPort, controlPort];
  if (new Set(configuredPorts).size !== configuredPorts.length) {
    throw new Error("System, Gateway, and Audio service ports must be unique.");
  }
  return Object.freeze({
    dbPath: absoluteDbPath,
    gatewayToken,
    systemInternalToken,
    apiPort,
    gatewayPort,
    audioEnabled,
    localTtsAuthToken,
    ttsPort,
    f5WarmPort,
    controlPort,
  });
}

function parseSupervisorPort(value, fallback, name) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a valid loopback TCP port.`);
  }
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`${name} must be between 1024 and 65535.`);
  }
  return port;
}

function resolveF5PythonExecutable(rootDir, parentEnv) {
  const ttsRoot = path.join(rootDir, "infra", "tts-service");
  let executable = parentEnv.SM120_PYTHON?.trim() || "";
  if (!executable) {
    const launcherPath = path.join(ttsRoot, "run_web.bat");
    let launcher;
    try {
      launcher = readFileSync(launcherPath, "utf8");
    } catch {
      throw new Error("The local F5 Python runtime is not configured.");
    }
    const match = launcher.match(/^\s*set\s+SM120_PYTHON\s*=\s*(.+?)\s*$/im);
    if (!match) {
      throw new Error("The local F5 Python runtime is not configured.");
    }
    executable = match[1].trim().replace(/^"(.*)"$/, "$1");
    executable = executable.replaceAll("%SCRIPT_DIR%", `${ttsRoot}${path.sep}`);
  }
  if (!path.isAbsolute(executable) || !existsSync(executable)) {
    throw new Error(
      "The configured local F5 Python executable is unavailable.",
    );
  }
  return path.resolve(executable);
}

function hasF5StartupHeadroom(rootDir, parentEnv) {
  const ttsApiExecutable = path.join(
    rootDir,
    "infra",
    "tts-service",
    ".venv",
    "Scripts",
    "uvicorn.exe",
  );
  try {
    resolveF5PythonExecutable(rootDir, parentEnv);
  } catch {
    return false;
  }
  if (!existsSync(ttsApiExecutable)) return false;

  const script = `
$ErrorActionPreference = 'Stop'
$os = Get-CimInstance Win32_OperatingSystem
$gpuTool = Get-Command nvidia-smi.exe -ErrorAction Stop
$freeText = & $gpuTool.Source --query-gpu=memory.free --format=csv,noheader,nounits | Select-Object -First 1
$freeVram = [int]($freeText -replace '[^0-9]', '')
if (($os.FreePhysicalMemory * 1024) -lt ${F5_COLD_MIN_FREE_RAM_BYTES} -or $freeVram -lt ${F5_COLD_MIN_FREE_VRAM_MIB}) { exit 3 }
'ready'
`;
  try {
    const output = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
        timeout: 15_000,
      },
    );
    return output.trim() === "ready";
  } catch {
    return false;
  }
}

async function parseBoundedJson(response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_JSON_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }

  try {
    return JSON.parse(Buffer.concat(chunks, totalBytes).toString("utf8"));
  } catch {
    return null;
  }
}

async function requestJson(fetchImpl, url) {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return { response, payload: await parseBoundedJson(response) };
  } catch {
    return null;
  }
}

async function probeApi(fetchImpl, port) {
  const health = await requestJson(
    fetchImpl,
    `http://127.0.0.1:${port}/health`,
  );
  if (!health) return { state: "unreachable" };
  const payload = health.payload;
  if (
    payload?.status !== "ok" ||
    payload?.service !== "api" ||
    typeof payload?.timestamp !== "string"
  ) {
    return { state: "occupied" };
  }
  if (!health.response.ok) return { state: "degraded" };

  const ready = await requestJson(fetchImpl, `http://127.0.0.1:${port}/ready`);
  if (
    ready?.response.ok &&
    ready.payload?.status === "ready" &&
    ready.payload?.service === "api" &&
    ready.payload?.checks?.localDatabase === "ok" &&
    typeof ready.payload?.timestamp === "string"
  ) {
    return { state: "ready" };
  }
  if (ready && ready.payload?.service !== "api") return { state: "occupied" };
  return { state: "degraded" };
}

async function probeGateway(fetchImpl, port) {
  const result = await requestJson(
    fetchImpl,
    `http://127.0.0.1:${port}/health/live`,
  );
  if (!result) return { state: "unreachable" };
  const payload = result.payload;
  if (
    payload?.status !== "ok" ||
    payload?.service !== "gateway" ||
    !payload?.gateway ||
    !Number.isInteger(payload.gateway.uptime_seconds) ||
    payload.gateway.uptime_seconds < 0
  ) {
    return { state: "occupied" };
  }
  return { state: result.response.ok ? "ready" : "degraded" };
}

async function probeTtsApi(fetchImpl, port) {
  const result = await requestJson(
    fetchImpl,
    `http://127.0.0.1:${port}/health`,
  );
  if (!result) return { state: "unreachable" };
  const payload = result.payload;
  const f5 = payload?.engines?.f5_thai;
  const fallback = payload?.engines?.vachana;
  if (
    !["ok", "degraded"].includes(payload?.status) ||
    typeof f5?.available !== "boolean" ||
    typeof f5?.device !== "string" ||
    typeof fallback?.available !== "boolean" ||
    typeof fallback?.device !== "string"
  ) {
    return { state: "occupied" };
  }
  return {
    state:
      result.response.ok && payload.status === "ok" && f5.available
        ? "ready"
        : "degraded",
  };
}

async function probeTtsLiveness(fetchImpl, port) {
  const result = await requestJson(
    fetchImpl,
    `http://127.0.0.1:${port}/health/live`,
  );
  if (!result) return { state: "unreachable" };
  if (result.payload?.service !== "tts" || result.payload?.status !== "ok") {
    return { state: "occupied" };
  }
  return { state: result.response.ok ? "ready" : "unreachable" };
}

async function probeF5Warm(fetchImpl, port) {
  const result = await requestJson(
    fetchImpl,
    `http://127.0.0.1:${port}/health`,
  );
  if (!result) return { state: "unreachable" };
  const payload = result.payload;
  if (
    !["ready", "degraded"].includes(payload?.status) ||
    typeof payload?.device !== "string" ||
    typeof payload?.gpu !== "string" ||
    typeof payload?.model_loaded !== "boolean"
  ) {
    return { state: "occupied" };
  }
  return {
    state:
      result.response.ok &&
      payload.status === "ready" &&
      payload.device === "cuda" &&
      payload.gpu.toLowerCase() !== "cpu"
        ? "ready"
        : "degraded",
  };
}

export async function probeLocalSystemServices({
  fetchImpl = fetch,
  apiPort = API_PORT,
  gatewayPort = GATEWAY_PORT,
  audioEnabled = false,
  ttsPort = TTS_API_PORT,
  f5WarmPort = F5_WARM_PORT,
} = {}) {
  const [api, nodeGateway] = await Promise.all([
    probeApi(fetchImpl, apiPort),
    probeGateway(fetchImpl, gatewayPort),
  ]);
  if (!audioEnabled) return { api, nodeGateway };
  const [ttsApi, f5Warm] = await Promise.all([
    probeTtsApi(fetchImpl, ttsPort),
    probeF5Warm(fetchImpl, f5WarmPort),
  ]);
  return { api, nodeGateway, ttsApi, f5Warm };
}

export function isLoopbackPortAvailable(
  port,
  createServerImpl = createTcpServer,
) {
  return new Promise((resolve, reject) => {
    const server = createServerImpl();
    const onError = (error) => {
      server.removeListener("listening", onListening);
      if (error?.code === "EADDRINUSE") resolve(false);
      else reject(new Error("Could not safely check a loopback service port."));
    };
    const onListening = () => {
      server.removeListener("error", onError);
      server.close((error) => {
        if (error)
          reject(
            new Error("Could not safely release the loopback port check."),
          );
        else resolve(true);
      });
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ host: "127.0.0.1", port, exclusive: true });
  });
}

function deriveSupervisorStopToken(gatewayToken) {
  return createHmac("sha256", gatewayToken)
    .update("GFWebApp/local-supervisor-stop/v1", "utf8")
    .digest("base64url");
}

function isLoopbackAddress(address) {
  return address === "127.0.0.1" || address === "::ffff:127.0.0.1";
}

function safeEqualToken(provided, expected) {
  const providedBytes = Buffer.from(provided, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return (
    providedBytes.length === expectedBytes.length &&
    timingSafeEqual(providedBytes, expectedBytes)
  );
}

function respondJson(response, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  response.writeHead(statusCode, {
    "cache-control": "no-store",
    "content-length": String(body.length),
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
}

export async function createSupervisorStopControlServer({
  port,
  gatewayToken,
  canStop,
  onStop,
  createServerImpl = createHttpServer,
}) {
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
    throw new Error("The supervisor control port is invalid.");
  }
  if (typeof gatewayToken !== "string" || gatewayToken.trim().length < 32) {
    throw new Error("The supervisor control token is not configured.");
  }
  const stopToken = deriveSupervisorStopToken(gatewayToken);
  const server = createServerImpl((request, response) => {
    request.resume();
    if (!isLoopbackAddress(request.socket.remoteAddress)) {
      respondJson(response, 403, { error: "loopback_only" });
      return;
    }
    if (request.method !== "POST" || request.url !== "/internal/stop") {
      respondJson(response, 404, { error: "not_found" });
      return;
    }
    const authorization = request.headers.authorization;
    const bearer =
      typeof authorization === "string" && authorization.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : "";
    if (!bearer || !safeEqualToken(bearer, stopToken)) {
      respondJson(response, 401, { error: "unauthorized" });
      return;
    }
    if (
      (request.headers["content-length"] &&
        request.headers["content-length"] !== "0") ||
      request.headers["transfer-encoding"]
    ) {
      respondJson(response, 400, { error: "body_not_allowed" });
      return;
    }
    if (!canStop()) {
      respondJson(response, 409, {
        error: "supervisor_does_not_own_all_services",
      });
      return;
    }
    response.once("finish", () => onStop());
    respondJson(response, 202, { accepted: true });
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener("listening", onListening);
      reject(
        new Error(
          `Could not bind the loopback supervisor control port: ${error.code || "listen_failed"}.`,
        ),
      );
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ host: "127.0.0.1", port, exclusive: true });
  });

  return {
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          if (error)
            reject(
              new Error("Could not close the supervisor control endpoint."),
            );
          else resolve();
        });
        server.closeIdleConnections?.();
      }),
  };
}

export async function requestSupervisorStop({
  gatewayToken,
  controlPort = CONTROL_PORT,
  ports = [API_PORT, GATEWAY_PORT],
  fetchImpl = fetch,
  portIsAvailableImpl = isLoopbackPortAvailable,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  timeoutMs = START_TIMEOUT_MS,
}) {
  if (typeof gatewayToken !== "string" || gatewayToken.trim().length < 32) {
    throw new Error(
      "Set SYSTEM_SUPERVISOR_GATEWAY_TOKEN before requesting stop.",
    );
  }
  const stopToken = deriveSupervisorStopToken(gatewayToken);
  let response;
  try {
    response = await fetchImpl(
      `http://127.0.0.1:${controlPort}/internal/stop`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${stopToken}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
  } catch {
    throw new Error(
      "No authenticated local System Supervisor stop endpoint responded.",
    );
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.accepted !== true) {
    throw new Error(
      `Supervisor stop was refused (${payload?.error || response.status}).`,
    );
  }

  const deadline = now() + timeoutMs;
  while (now() <= deadline) {
    const available = await Promise.all(
      ports.map((port) => portIsAvailableImpl(port)),
    );
    if (available.every(Boolean)) {
      return { stopped: true, ports };
    }
    await sleepImpl(POLL_INTERVAL_MS);
  }
  throw new Error(
    "Supervisor accepted stop but owned services did not release their ports in time.",
  );
}

function childEnvironment(service, config, rootDir, parentEnv) {
  const env = {};
  for (const key of WINDOWS_CHILD_ENV_KEYS) {
    if (parentEnv[key]) env[key] = parentEnv[key];
  }
  const tempDir = path.join(rootDir, ".cache", "tmp");
  env.TEMP = tempDir;
  env.TMP = tempDir;
  env.NODE_ENV = "production";
  env.HOST = "127.0.0.1";
  const isolatedTestDatabaseRoot = path.join(rootDir, ".cache", "test-dbs");
  const relativeDatabasePath = path.relative(
    isolatedTestDatabaseRoot,
    config.dbPath,
  );
  const usesIsolatedTestDatabase =
    relativeDatabasePath !== "" &&
    relativeDatabasePath !== ".." &&
    !relativeDatabasePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativeDatabasePath);
  if (service === "api") {
    env.PORT = String(config.apiPort);
    env.AI_GATEWAY_URL = `http://127.0.0.1:${config.gatewayPort}`;
    env.LOCAL_DB_PATH = config.dbPath;
    env.LOCAL_DB_ENCRYPTION_REQUIRED = usesIsolatedTestDatabase
      ? "false"
      : "true";
    env.LOCAL_DB_KEY_PATH = usesIsolatedTestDatabase
      ? `${config.dbPath}.key.dpapi`
      : parentEnv.LOCAL_DB_KEY_PATH?.trim() ||
        path.join(rootDir, ".local-data", "local_secretary.key.dpapi");
    env.AI_GATEWAY_TOKEN = config.gatewayToken;
    env.SYSTEM_INTERNAL_TOKEN = config.systemInternalToken;
    for (const key of API_AUTH_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    env.LOCAL_AI_WRITE_TOOLS_ENABLED =
      parentEnv.LOCAL_AI_WRITE_TOOLS_ENABLED === "true" ? "true" : "false";
    env.LOCAL_FILE_STORAGE_ENABLED =
      parentEnv.LOCAL_FILE_STORAGE_ENABLED === "true" ? "true" : "false";
    for (const key of API_GRANT_KEY_STORE_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    for (const key of API_AUDIO_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    if (config.audioEnabled) {
      env.LOCAL_AUDIO_ENABLED = "true";
      env.LOCAL_TTS_BASE_URL = `http://127.0.0.1:${config.ttsPort}`;
      env.LOCAL_TTS_AUTH_TOKEN = config.localTtsAuthToken;
    } else {
      env.LOCAL_AUDIO_ENABLED = "false";
      env.LOCAL_TTS_AUTH_TOKEN = "";
    }
    for (const key of API_MEMORY_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    for (const key of API_DOCUMENT_RAG_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    for (const key of API_READONLY_PLUGIN_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
  } else if (service === "nodeGateway") {
    env.PORT = String(config.gatewayPort);
    env.GATEWAY_TOKEN = config.gatewayToken;
    env.SYSTEM_BASE_URL = `http://127.0.0.1:${config.apiPort}`;
    env.SYSTEM_INTERNAL_TOKEN = config.systemInternalToken;
    for (const key of GATEWAY_MODEL_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    // The Gateway has its own qualified context budget. Do not let a generic
    // Ollama user setting raise it when the app-specific value is absent.
    env.AI_CORE_CONTEXT_LIMIT ||= "8192";
    for (const key of GATEWAY_MEMORY_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    for (const key of GATEWAY_DOCUMENT_RAG_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    for (const key of GATEWAY_AUDIO_ENV_KEYS) {
      if (parentEnv[key]) env[key] = parentEnv[key];
    }
    if (config.audioEnabled) {
      env.LOCAL_AUDIO_ENABLED = "true";
      env.LOCAL_TTS_BASE_URL = `http://127.0.0.1:${config.ttsPort}`;
      env.LOCAL_TTS_AUTH_TOKEN = config.localTtsAuthToken;
    } else {
      env.LOCAL_AUDIO_ENABLED = "false";
      env.LOCAL_TTS_AUTH_TOKEN = "";
    }
  } else if (service === "ttsApi") {
    env.TTS_HOST = "127.0.0.1";
    env.TTS_PORT = String(config.ttsPort);
    env.TTS_AUTH_TOKEN = config.localTtsAuthToken;
    env.F5_WARM_URL = `http://127.0.0.1:${config.f5WarmPort}`;
    env.F5_WARM_TOKEN = config.localTtsAuthToken;
    env.TTS_REFERENCE_AUDIO =
      parentEnv.TTS_REFERENCE_AUDIO?.trim() || "voice_0001.wav";
    env.TTS_REFERENCE_TEXT = parentEnv.TTS_REFERENCE_TEXT?.trim() || "";
    env.TTS_CACHE_ENABLED = "false";
    env.TTS_PRELOAD_F5 = "false";
    env.TTS_PRELOAD_FALLBACK = "false";
    env.F5_DEVICE = "cuda";
    env.HF_HUB_OFFLINE = "1";
    env.TRANSFORMERS_OFFLINE = "1";
    env.HF_HOME = parentEnv.HF_HOME || "D:\\AML\\model-cache\\huggingface";
    env.TORCH_HOME = parentEnv.TORCH_HOME || "D:\\AML\\model-cache\\torch";
  } else if (service === "f5Warm") {
    env.F5_WARM_PORT = String(config.f5WarmPort);
    env.F5_WARM_TOKEN = config.localTtsAuthToken;
    env.F5_TEMP_ROOT = path.join(rootDir, ".cache", "f5-tts-tmp");
    env.HF_HUB_OFFLINE = "1";
    env.TRANSFORMERS_OFFLINE = "1";
    env.HF_HOME = parentEnv.HF_HOME || "D:\\AML\\model-cache\\huggingface";
    env.TORCH_HOME = parentEnv.TORCH_HOME || "D:\\AML\\model-cache\\torch";
  }
  return env;
}

function serviceCommand(service, rootDir, config, parentEnv) {
  const common = {
    cwd: rootDir,
    env: childEnvironment(service, config, rootDir, parentEnv),
    windowsHide: true,
    shell: false,
    stdio: "inherit",
  };
  if (service === "api") {
    return {
      executable: process.execPath,
      args: ["apps/api/dist/main.js"],
      options: common,
    };
  }
  if (service === "ttsApi") {
    return {
      executable: path.join(
        rootDir,
        "infra",
        "tts-service",
        ".venv",
        "Scripts",
        "uvicorn.exe",
      ),
      args: [
        "app.main:app",
        "--host",
        "127.0.0.1",
        "--port",
        String(config.ttsPort),
        "--no-access-log",
      ],
      options: { ...common, cwd: path.join(rootDir, "infra", "tts-service") },
    };
  }
  if (service === "f5Warm") {
    return {
      executable: resolveF5PythonExecutable(rootDir, parentEnv),
      args: ["scripts/f5_service.py"],
      options: { ...common, cwd: path.join(rootDir, "infra", "tts-service") },
    };
  }
  return {
    executable: process.execPath,
    args: ["infra/home-ai-gateway/src/server.mjs"],
    options: common,
  };
}

function hasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child) {
  if (hasExited(child)) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

function waitForSupervisorEvent(children, stopSignal, intervalMs) {
  return new Promise((resolve) => {
    let settled = false;
    const listeners = new Map();
    const finish = (event) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopSignal.removeEventListener("abort", onAbort);
      for (const [child, listener] of listeners) {
        child.removeListener("exit", listener);
      }
      resolve(event);
    };
    const onAbort = () => finish({ type: "stop" });
    const timer = setTimeout(() => finish({ type: "health" }), intervalMs);
    if (stopSignal.aborted) {
      finish({ type: "stop" });
      return;
    }
    stopSignal.addEventListener("abort", onAbort, { once: true });
    for (const entry of children) {
      const child = entry.child;
      if (hasExited(child)) {
        finish({
          type: "exit",
          entry,
          code: child.exitCode,
          signal: child.signalCode,
        });
        break;
      }
      const listener = (code, signal) =>
        finish({ type: "exit", entry, code, signal });
      listeners.set(child, listener);
      child.once("exit", listener);
    }
  });
}

function terminateWindowsServiceTree(pid) {
  return new Promise((resolve, reject) => {
    execFile(
      "taskkill.exe",
      ["/PID", String(pid), "/T", "/F"],
      {
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: 16 * 1024,
      },
      (error) =>
        error
          ? reject(
              new Error(
                "Could not stop the owned Windows service process tree.",
              ),
            )
          : resolve(),
    );
  });
}

export async function stopOwnedChild(
  child,
  {
    sleepImpl,
    graceMs,
    platform = process.platform,
    killTreeImpl = terminateWindowsServiceTree,
  },
) {
  if (hasExited(child)) return;
  // Python venv/uvicorn launchers can own a second python.exe. Killing only
  // the launcher leaves its listener behind and makes restart look occupied.
  if (
    platform === "win32" &&
    Number.isSafeInteger(child.pid) &&
    child.pid > 0
  ) {
    try {
      await killTreeImpl(child.pid);
    } catch (error) {
      if (!hasExited(child)) throw error;
    }
  } else {
    child.kill("SIGTERM");
  }
  const exited = await Promise.race([
    waitForExit(child).then(() => true),
    sleepImpl(graceMs).then(() => false),
  ]);
  if (!exited && !hasExited(child)) {
    child.kill("SIGKILL");
    await waitForExit(child);
  }
}

export class LocalSystemSupervisor {
  constructor({
    rootDir,
    config,
    parentEnv = process.env,
    fetchImpl = fetch,
    spawnImpl = spawn,
    portIsAvailableImpl = isLoopbackPortAvailable,
    sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => new Date(),
    startTimeoutMs = START_TIMEOUT_MS,
    pollIntervalMs = POLL_INTERVAL_MS,
    stopGraceMs = STOP_GRACE_MS,
    maxRestarts = MAX_RESTARTS,
    healthCheckIntervalMs = 10_000,
    healthFailureLimit = 3,
    audioResourceReadyImpl = hasF5StartupHeadroom,
    log = emitLifecycle,
  }) {
    this.rootDir = path.resolve(rootDir);
    this.config = config;
    this.parentEnv = parentEnv;
    this.fetchImpl = fetchImpl;
    this.spawnImpl = spawnImpl;
    this.portIsAvailableImpl = portIsAvailableImpl;
    this.sleepImpl = sleepImpl;
    this.now = now;
    this.startTimeoutMs = startTimeoutMs;
    this.pollIntervalMs = pollIntervalMs;
    this.stopGraceMs = stopGraceMs;
    this.maxRestarts = maxRestarts;
    this.healthCheckIntervalMs = healthCheckIntervalMs;
    this.healthFailureLimit = healthFailureLimit;
    this.audioResourceReadyImpl = audioResourceReadyImpl;
    this.log = log;
    this.entries = [];
    this.restartCounts = new Map();
    this.healthFailures = new Map();
    this.runtimeConfig = config;
  }

  async start() {
    try {
      if (
        this.config.audioEnabled &&
        !(await this.audioResourceReadyImpl(this.rootDir, this.parentEnv))
      ) {
        this.runtimeConfig = Object.freeze({
          ...this.config,
          audioEnabled: false,
        });
        this.entries.push(
          {
            service: "f5Warm",
            port: this.config.f5WarmPort,
            child: null,
            ownership: "not-started",
            state: "degraded",
          },
          {
            service: "ttsApi",
            port: this.config.ttsPort,
            child: null,
            ownership: "not-started",
            state: "degraded",
          },
        );
      }
      const services = [
        ...(this.runtimeConfig.audioEnabled
          ? [
              ["f5Warm", this.config.f5WarmPort],
              ["ttsApi", this.config.ttsPort],
            ]
          : []),
        ["api", this.config.apiPort],
        ["nodeGateway", this.config.gatewayPort],
      ];
      for (const [service, port] of services) {
        const state = await this.probe(service);
        if (["ready", "degraded"].includes(state)) {
          if (
            this.runtimeConfig.audioEnabled &&
            ["ttsApi", "f5Warm"].includes(service)
          ) {
            throw new Error(
              "An unmanaged Audio service is already listening; refusing to reuse a process with unknown credentials.",
            );
          }
          this.entries.push({
            service,
            port,
            child: null,
            ownership: "external",
            state,
          });
          this.log("reuse", service, state, this.now);
          continue;
        }
        if (state === "occupied") {
          throw new Error(
            "A loopback service port is serving an unrecognized application.",
          );
        }
        if (!(await this.portIsAvailableImpl(port))) {
          throw new Error(
            "A loopback service port is occupied; no process was started.",
          );
        }
        const entry = {
          service,
          port,
          child: this.spawnService(service),
          ownership: "owned",
          state: "starting",
        };
        this.entries.push(entry);
        await this.waitUntilReady(entry);
        this.log("started", service, entry.state, this.now);
      }
      return this.snapshot();
    } catch {
      await this.stop();
      throw new Error(
        "Local System startup failed; owned child processes were stopped.",
      );
    }
  }

  snapshot() {
    return this.entries.map(({ service, ownership, state }) => ({
      service,
      ownership,
      state,
    }));
  }

  async stop() {
    for (const entry of [...this.entries].reverse()) {
      if (entry.ownership !== "owned" || !entry.child) continue;
      this.log("stopping", entry.service, "owned-process", this.now);
      await stopOwnedChild(entry.child, {
        sleepImpl: this.sleepImpl,
        graceMs: this.stopGraceMs,
      });
      entry.ownership = "stopped";
      entry.state = "stopped";
      this.log("stopped", entry.service, "owned-process", this.now);
    }
  }

  async superviseUntilStopped(stopSignal) {
    while (true) {
      const owned = this.entries.filter((entry) => entry.ownership === "owned");
      if (owned.length === 0) return;
      const event = await waitForSupervisorEvent(
        owned,
        stopSignal,
        this.healthCheckIntervalMs,
      );
      if (event.type === "stop") return;
      if (event.type === "exit") {
        await this.restartEntry(event.entry, "unexpected-exit");
        continue;
      }

      for (const entry of owned) {
        if (hasExited(entry.child)) {
          await this.restartEntry(entry, "unexpected-exit");
          continue;
        }
        // The speech readiness route includes a synchronous F5 health request.
        // Use independent process liveness once this owned service has started.
        const state =
          entry.service === "ttsApi"
            ? (await probeTtsLiveness(this.fetchImpl, entry.port)).state
            : await this.probe(entry.service);
        const healthy =
          state === "ready" ||
          (["nodeGateway", "ttsApi", "f5Warm"].includes(entry.service) &&
            state === "degraded");
        if (healthy) {
          entry.state = state;
          this.healthFailures.set(entry.service, 0);
          continue;
        }
        const failures = (this.healthFailures.get(entry.service) ?? 0) + 1;
        this.healthFailures.set(entry.service, failures);
        this.log("health-check", entry.service, state, this.now, failures);
        if (state === "occupied" || failures >= this.healthFailureLimit) {
          await this.restartEntry(entry, `health-${state}`);
        }
      }
    }
  }

  async restartEntry(entry, reason) {
    const attempt = (this.restartCounts.get(entry.service) ?? 0) + 1;
    this.restartCounts.set(entry.service, attempt);
    if (attempt > this.maxRestarts) {
      throw new Error(
        `Restart limit exceeded for supervised service: ${entry.service}.`,
      );
    }
    this.log("restart", entry.service, reason, this.now, attempt);
    if (!hasExited(entry.child)) {
      await stopOwnedChild(entry.child, {
        sleepImpl: this.sleepImpl,
        graceMs: this.stopGraceMs,
      });
    }
    await this.sleepImpl(Math.min(1_000 * 2 ** (attempt - 1), 8_000));
    if (!(await this.portIsAvailableImpl(entry.port))) {
      throw new Error(
        "A supervised service port was claimed by another process; restart refused.",
      );
    }
    entry.child = this.spawnService(entry.service);
    entry.state = "starting";
    await this.waitUntilReady(entry);
    this.healthFailures.set(entry.service, 0);
    this.log("restarted", entry.service, entry.state, this.now, attempt);
  }

  probe(service) {
    if (service === "api") {
      return probeApi(this.fetchImpl, this.runtimeConfig.apiPort).then(
        ({ state }) => state,
      );
    }
    if (service === "nodeGateway") {
      return probeGateway(this.fetchImpl, this.runtimeConfig.gatewayPort).then(
        ({ state }) => state,
      );
    }
    if (service === "ttsApi") {
      return probeTtsApi(this.fetchImpl, this.runtimeConfig.ttsPort).then(
        ({ state }) => state,
      );
    }
    return probeF5Warm(this.fetchImpl, this.runtimeConfig.f5WarmPort).then(
      ({ state }) => state,
    );
  }

  spawnService(service) {
    const command = serviceCommand(
      service,
      this.rootDir,
      this.runtimeConfig,
      this.parentEnv,
    );
    return this.spawnImpl(command.executable, command.args, command.options);
  }

  async waitUntilReady(entry) {
    const deadline = Date.now() + this.startTimeoutMs;
    while (Date.now() <= deadline) {
      if (hasExited(entry.child)) {
        throw new Error("A supervised service exited during startup.");
      }
      const state = await this.probe(entry.service);
      if (
        state === "ready" ||
        (["nodeGateway", "ttsApi", "f5Warm"].includes(entry.service) &&
          state === "degraded")
      ) {
        entry.state = state;
        return;
      }
      if (state === "occupied") {
        throw new Error(
          "A supervised service port changed ownership during startup.",
        );
      }
      await this.sleepImpl(this.pollIntervalMs);
    }
    throw new Error(
      "A supervised service did not become ready before the startup deadline.",
    );
  }
}

function workspaceRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

function ensureWorkspaceTemp(rootDir) {
  const cacheDir = path.join(rootDir, ".cache");
  try {
    const existing = lstatSync(cacheDir);
    if (!existing.isDirectory() || existing.isSymbolicLink()) {
      throw new Error("unsafe");
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      mkdirSync(cacheDir, { recursive: false });
    } else {
      throw new Error(
        "The workspace cache directory is not a safe local directory.",
      );
    }
  }
  const realCacheDir = realpathSync(cacheDir);
  if (
    path.parse(realCacheDir).root.toLowerCase() !==
    path.parse(rootDir).root.toLowerCase()
  ) {
    throw new Error("The workspace cache must remain on the workspace volume.");
  }
  const tempDir = path.join(cacheDir, "tmp");
  try {
    const existing = lstatSync(tempDir);
    if (!existing.isDirectory() || existing.isSymbolicLink()) {
      throw new Error("unsafe");
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      mkdirSync(tempDir, { recursive: false });
    } else {
      throw new Error(
        "The supervisor temporary directory is not a safe local directory.",
      );
    }
  }
  const realTempDir = realpathSync(tempDir);
  if (
    path.parse(realTempDir).root.toLowerCase() !==
    path.parse(rootDir).root.toLowerCase()
  ) {
    throw new Error(
      "The supervisor temporary directory must remain on the workspace volume.",
    );
  }
}

async function main() {
  for (const key of LEGACY_GRANT_KEY_ENV_KEYS) {
    delete process.env[key];
  }
  const command = process.argv[2];
  const rootDir = workspaceRoot();
  if (command === "check") {
    const audioEnabled =
      process.env.LOCAL_AUDIO_ENABLED?.trim().toLowerCase() === "true";
    const status = await probeLocalSystemServices({
      audioEnabled,
      ttsPort: parseSupervisorPort(
        process.env.SYSTEM_SUPERVISOR_TTS_PORT,
        TTS_API_PORT,
        "SYSTEM_SUPERVISOR_TTS_PORT",
      ),
      f5WarmPort: parseSupervisorPort(
        process.env.SYSTEM_SUPERVISOR_F5_WARM_PORT,
        F5_WARM_PORT,
        "SYSTEM_SUPERVISOR_F5_WARM_PORT",
      ),
    });
    process.stdout.write(`${JSON.stringify(status)}\n`);
    if (
      status.api.state !== "ready" ||
      !["ready", "degraded"].includes(status.nodeGateway.state) ||
      (audioEnabled &&
        (!status.ttsApi ||
          !["ready", "degraded"].includes(status.ttsApi.state) ||
          !status.f5Warm ||
          !["ready", "degraded"].includes(status.f5Warm.state)))
    ) {
      process.exitCode = 1;
    }
    return;
  }
  if (command === "stop") {
    const audioEnabled =
      process.env.LOCAL_AUDIO_ENABLED?.trim().toLowerCase() === "true";
    const controlPort = parseSupervisorPort(
      process.env.SYSTEM_SUPERVISOR_CONTROL_PORT,
      CONTROL_PORT,
      "SYSTEM_SUPERVISOR_CONTROL_PORT",
    );
    const ports = [
      parseSupervisorPort(
        process.env.SYSTEM_SUPERVISOR_API_PORT,
        API_PORT,
        "SYSTEM_SUPERVISOR_API_PORT",
      ),
      parseSupervisorPort(
        process.env.SYSTEM_SUPERVISOR_GATEWAY_PORT,
        GATEWAY_PORT,
        "SYSTEM_SUPERVISOR_GATEWAY_PORT",
      ),
      controlPort,
    ];
    if (audioEnabled) {
      ports.push(
        parseSupervisorPort(
          process.env.SYSTEM_SUPERVISOR_TTS_PORT,
          TTS_API_PORT,
          "SYSTEM_SUPERVISOR_TTS_PORT",
        ),
        parseSupervisorPort(
          process.env.SYSTEM_SUPERVISOR_F5_WARM_PORT,
          F5_WARM_PORT,
          "SYSTEM_SUPERVISOR_F5_WARM_PORT",
        ),
      );
    }
    const result = await requestSupervisorStop({
      gatewayToken: process.env.SYSTEM_SUPERVISOR_GATEWAY_TOKEN,
      controlPort,
      ports,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (command !== "start") {
    process.stderr.write(
      "Usage: npm run system:supervise -- <check|start|stop>\n",
    );
    process.exitCode = 2;
    return;
  }

  const config = resolveSupervisorConfig(process.env, rootDir);
  ensureWorkspaceTemp(rootDir);
  verifyLocalDataAcl(rootDir);
  const log = createPersistentLifecycleLogger(rootDir);
  verifyLocalDataAcl(rootDir);
  const supervisor = new LocalSystemSupervisor({ rootDir, config, log });
  const stopController = new AbortController();
  let controlEndpoint;
  const onSignal = () => stopController.abort();
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    const status = await supervisor.start();
    process.stdout.write(`${JSON.stringify({ services: status })}\n`);
    controlEndpoint = await createSupervisorStopControlServer({
      port: config.controlPort,
      gatewayToken: config.gatewayToken,
      canStop: () => {
        const entries = supervisor.snapshot();
        return (
          entries.length > 0 &&
          entries.every(({ ownership }) => ownership === "owned")
        );
      },
      onStop: onSignal,
    });
    await supervisor.superviseUntilStopped(stopController.signal);
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    try {
      if (controlEndpoint) await controlEndpoint.close();
    } finally {
      await supervisor.stop();
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main().catch((error) => {
    process.stderr.write(`${JSON.stringify({ error: error.message })}\n`);
    process.exitCode = 1;
  });
}
