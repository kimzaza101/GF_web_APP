import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const DEFAULT_BASE_URLS = Object.freeze({
  api: "http://127.0.0.1:3001",
  nodeGateway: "http://127.0.0.1:3002",
  tts: "http://127.0.0.1:8090",
});

const BASE_URL_ENV = Object.freeze({
  api: "LOCAL_SYSTEM_API_BASE_URL",
  nodeGateway: "LOCAL_NODE_GATEWAY_BASE_URL",
  tts: "LOCAL_TTS_BASE_URL",
});

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const HEALTH_BODY_MAX_BYTES = 64 * 1024;
const execFileAsync = promisify(execFile);

function readBaseUrl(env, service) {
  const raw = env[BASE_URL_ENV[service]]?.trim() || DEFAULT_BASE_URLS[service];
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    !LOOPBACK_HOSTS.has(url.hostname) ||
    url.username ||
    url.password ||
    (url.pathname !== "" && url.pathname !== "/") ||
    url.search ||
    url.hash
  ) {
    return null;
  }

  return url.origin;
}

async function getJson(fetchImpl, url, timeoutMs) {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.text();
    if (Buffer.byteLength(body, "utf8") > HEALTH_BODY_MAX_BYTES) {
      return { response, payload: null };
    }
    try {
      return { response, payload: JSON.parse(body) };
    } catch {
      return { response, payload: null };
    }
  } catch {
    return null;
  }
}

function isApiHealth(payload) {
  return payload?.status === "ok" && payload?.service === "api";
}

function isApiReady(payload) {
  return (
    payload?.status === "ready" &&
    payload?.service === "api" &&
    payload?.checks?.localDatabase === "ok"
  );
}

function readOverlayState(stdout) {
  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch {
    return { state: "unknown" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { state: "unknown" };
  }

  switch (payload.BackendState) {
    case "Running":
      return { state: payload.Self?.Online === true ? "online" : "offline" };
    case "NoState":
      return { state: "no-state" };
    case "NeedsLogin":
      return { state: "needs-login" };
    case "NeedsMachineAuth":
      return { state: "needs-machine-auth" };
    case "Stopped":
      return { state: "stopped" };
    case "Starting":
      return { state: "starting" };
    default:
      return { state: "unknown" };
  }
}

async function inspectPrivateOverlay({ execFileImpl, platform, timeoutMs }) {
  const executable = platform === "win32" ? "tailscale.exe" : "tailscale";
  try {
    const { stdout } = await execFileImpl(executable, ["status", "--json"], {
      timeout: timeoutMs,
      maxBuffer: 256 * 1024,
      windowsHide: true,
    });
    return readOverlayState(stdout);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) {
      if (error.code === "ENOENT") return { state: "not-installed" };
    }
    return { state: "unavailable" };
  }
}

export async function collectLocalServiceDiagnostics({
  env = process.env,
  fetchImpl = fetch,
  execFileImpl = execFileAsync,
  platform = process.platform,
  timeoutMs = 1_500,
  now = () => new Date(),
} = {}) {
  const bases = Object.fromEntries(
    Object.keys(DEFAULT_BASE_URLS).map((service) => [
      service,
      readBaseUrl(env, service),
    ]),
  );

  const apiProbe = async () => {
    const base = bases.api;
    if (!base) return { state: "misconfigured" };
    const health = await getJson(
      fetchImpl,
      new URL("/health", base),
      timeoutMs,
    );
    if (!health) return { state: "unreachable" };
    if (!health.response.ok || !isApiHealth(health.payload)) {
      return { state: "degraded" };
    }

    const readiness = await getJson(
      fetchImpl,
      new URL("/ready", base),
      timeoutMs,
    );
    if (!readiness) return { state: "unreachable" };
    return {
      state:
        readiness.response.ok && isApiReady(readiness.payload)
          ? "responding"
          : "degraded",
    };
  };

  const gatewayProbe = async () => {
    const base = bases.nodeGateway;
    if (!base) return { state: "misconfigured" };
    const result = await getJson(
      fetchImpl,
      new URL("/health", base),
      timeoutMs,
    );
    if (!result) return { state: "unreachable" };
    if (
      result.payload?.status === "degraded" ||
      result.payload?.ollama?.ok === false
    ) {
      return { state: "degraded" };
    }
    return {
      state:
        result.response.ok &&
        result.payload?.status === "ok" &&
        result.payload?.ollama?.ok === true
          ? "responding"
          : "degraded",
    };
  };

  const ttsProbe = async () => {
    const base = bases.tts;
    if (!base) return { state: "misconfigured" };
    const result = await getJson(
      fetchImpl,
      new URL("/health", base),
      timeoutMs,
    );
    if (!result) return { state: "unreachable" };
    return {
      state:
        result.response.ok && result.payload?.status === "ok"
          ? "responding"
          : "degraded",
    };
  };

  const [api, nodeGateway, tts] = await Promise.all([
    apiProbe(),
    gatewayProbe(),
    ttsProbe(),
  ]);
  const privateOverlay = await inspectPrivateOverlay({
    execFileImpl,
    platform,
    timeoutMs,
  });
  const services = {
    api,
    nodeGateway,
    tts,
    privateOverlay,
  };
  const audioEnabled = env.LOCAL_AUDIO_ENABLED?.trim().toLowerCase() === "true";
  const localServicesResponding =
    api.state === "responding" &&
    nodeGateway.state === "responding" &&
    (!audioEnabled || tts.state === "responding");

  return {
    scope: "loopback_health_and_overlay_status",
    checkedAt: now().toISOString(),
    localServicesResponding,
    services,
  };
}

async function main() {
  const report = await collectLocalServiceDiagnostics();
  process.stdout.write(`${JSON.stringify(report)}\n`);
  if (!report.localServicesResponding) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
