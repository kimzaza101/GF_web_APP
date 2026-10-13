import { ApiHealthResponseSchema } from "@secretary/contracts";
import { requiresDevicePairing } from "./local-api-error.mjs";

export type SystemConnectivityState =
  "checking" | "online" | "offline" | "api-unreachable" | "pairing-required";

export const DIRECT_CONNECTIVITY_TIMEOUT_MS = 5_000;
export const RELAY_CONNECTIVITY_TIMEOUT_MS = 20_000;

export interface SystemConnectivityProbeResult {
  state: Exclude<SystemConnectivityState, "checking">;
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
      : requiresDevicePairing(response.status, body)
        ? "pairing-required"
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
