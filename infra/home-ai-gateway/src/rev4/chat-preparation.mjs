import { setTimeout as delay } from "node:timers/promises";

const TRANSIENT_RESERVES = new Set([
  "host_memory_reserve",
  "gpu_memory_reserve",
]);

// Diagnostics contain fixed codes only, never provider responses or owner data.
function preparationReason(error, signal) {
  if (signal?.aborted) return "cancelled";
  if (TRANSIENT_RESERVES.has(error?.resourceReason))
    return error.resourceReason;
  return "model_unavailable";
}

export function createChatPreparation({
  config,
  modelProvider,
  modelResourceGuard,
  speechProvider,
  wait = delay,
}) {
  let status = {
    state: "idle",
    reason: null,
    speech: config.audioEnabled ? "idle" : "disabled",
  };
  let pending;
  const prepare = ({ signal = null } = {}) => {
    if (pending) return pending;
    pending = (async () => {
      if (
        !modelResourceGuard ||
        typeof modelProvider.preloadPersona !== "function" ||
        config.personaKeepAlive === "0" ||
        config.personaKeepAlive === 0
      ) {
        status = { ...status, state: "disabled", speech: "disabled" };
        return;
      }
      status = { ...status, state: "preparing", reason: null };
      try {
        signal?.throwIfAborted();
        if (
          config.audioEnabled &&
          typeof speechProvider?.synthesizeSentence === "function"
        ) {
          status.speech = "preparing";
          try {
            // Prepare F5 before loading Ollama roles so its cold VRAM reserve
            // remains available. This fixed sample never reaches System/Chat;
            // LiveSpeechProvider validates it and deletes the service object.
            await speechProvider.synthesizeSentence({
              text: "พร้อมค่ะ",
              index: 0,
              signal,
            });
            status.speech = "ready";
          } catch {
            status.speech = "deferred";
            if (signal?.aborted) throw signal.reason;
          }
        }
        if (
          config.vectorMemoryEnabled &&
          !modelResourceGuard.singleModelRuntime
        ) {
          try {
            await modelProvider.embed(
              { text: "ready", purpose: "query" },
              { signal },
            );
          } catch {
            // Memory remains optional; a failed embedding must not prevent chat.
            if (signal?.aborted) throw signal.reason;
          }
        }
        for (let attempt = 0; ; attempt++) {
          try {
            await modelProvider.preloadPersona({ signal });
            break;
          } catch (error) {
            if (
              signal?.aborted ||
              !TRANSIENT_RESERVES.has(error?.resourceReason) ||
              attempt >= 2
            )
              throw error;
            // Release the inference slot between attempts; never relax reserves.
            await wait(2000 * (attempt + 1), undefined, { signal });
          }
        }
        status = { ...status, state: "ready", reason: null };
      } catch (error) {
        status = {
          ...status,
          state: "deferred",
          reason: preparationReason(error, signal),
        };
        throw error;
      }
    })();
    return pending;
  };
  return { prepare, snapshot: () => ({ ...status }) };
}
