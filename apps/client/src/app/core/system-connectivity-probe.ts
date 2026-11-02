import { ApiHealthResponseSchema } from "@secretary/contracts";

export type SystemConnectivityState =
  "checking" | "online" | "offline" | "waking" | "api-unreachable";

export const DIRECT_CONNECTIVITY_TIMEOUT_MS = 5_000;
// A sleeping free-tier host can take about a minute to start; give it two.
export const SYSTEM_WAKE_DEADLINE_MS = 120_000;
export const SYSTEM_WAKE_PROBE_TIMEOUT_MS = 15_000;
export const SYSTEM_WAKE_RETRY_DELAY_MS = 3_000;

export interface SystemConnectivityProbeResult {
  state: Exclude<SystemConnectivityState, "checking" | "waking">;
  checkedAt: string;
}

export interface SystemConnectivityProbeOptions {
  apiBaseUrl: string;
  isOnline: () => boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
  setTimeoutImpl?: typeof setTimeout;
  clearTimeoutImpl?: typeof clearTimeout;
}

function result(
  state: SystemConnectivityProbeResult["state"],
  now: () => Date,
): SystemConnectivityProbeResult {
  return { state, checkedAt: now().toISOString() };
}

export async function probeSystemConnectivity({
  apiBaseUrl,
  isOnline,
  fetchImpl = fetch,
  timeoutMs = DIRECT_CONNECTIVITY_TIMEOUT_MS,
  now = () => new Date(),
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
}: SystemConnectivityProbeOptions): Promise<SystemConnectivityProbeResult> {
  if (!isOnline()) return result("offline", now);

  const controller = new AbortController();
  const timeout = setTimeoutImpl(() => controller.abort(), timeoutMs);
  try {
    const url = new URL("health", `${apiBaseUrl}/`);
    const response = await fetchImpl(url, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    const parsed = ApiHealthResponseSchema.safeParse(body);
    const state = !isOnline()
      ? "offline"
      : response.ok && parsed.success
        ? "online"
        : "api-unreachable";
    return result(state, now);
  } catch {
    return result(isOnline() ? "api-unreachable" : "offline", now);
  } finally {
    clearTimeoutImpl(timeout);
  }
}

export interface SystemWakeOptions extends SystemConnectivityProbeOptions {
  deadlineMs?: number;
  retryDelayMs?: number;
  /** Called once when the first probe fails, so the UI can show "waking up". */
  onWaiting?: () => void;
  sleep?: (milliseconds: number) => Promise<void>;
}

/** Polls /health until the System answers, the device goes offline, or the deadline passes. */
export async function waitForSystemHealth({
  deadlineMs = SYSTEM_WAKE_DEADLINE_MS,
  retryDelayMs = SYSTEM_WAKE_RETRY_DELAY_MS,
  timeoutMs = SYSTEM_WAKE_PROBE_TIMEOUT_MS,
  onWaiting,
  sleep = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
  ...probeOptions
}: SystemWakeOptions): Promise<SystemConnectivityProbeResult> {
  const now = probeOptions.now ?? (() => new Date());
  const deadline = now().getTime() + deadlineMs;
  for (let attempt = 0; ; attempt += 1) {
    const probe = await probeSystemConnectivity({ ...probeOptions, timeoutMs });
    if (probe.state !== "api-unreachable") return probe;
    if (now().getTime() + retryDelayMs >= deadline) return probe;
    if (attempt === 0) onWaiting?.();
    await sleep(retryDelayMs);
  }
}
