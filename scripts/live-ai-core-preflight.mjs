export const LIVE_AI_CORE_MIN_FREE_GPU_MIB = 4096;
export const LIVE_AI_CORE_MIN_FREE_HOST_BYTES = 10 * 1024 ** 3;
export const LIVE_AI_CORE_CONTEXT_TOKENS = 8192;

export function assertLiveAiCoreContext(contextTokens) {
  if (contextTokens !== LIVE_AI_CORE_CONTEXT_TOKENS) {
    throw new Error(
      `Live AI Core context is pinned to ${LIVE_AI_CORE_CONTEXT_TOKENS} tokens.`,
    );
  }
}

export function assertLiveAiCoreStartReserve({ freeGpuMiB, freeHostBytes }) {
  if (!Number.isFinite(freeGpuMiB) || freeGpuMiB < 0) {
    throw new TypeError("Free GPU memory must be a non-negative number.");
  }
  if (!Number.isSafeInteger(freeHostBytes) || freeHostBytes < 0) {
    throw new TypeError("Free host memory must be a non-negative byte count.");
  }

  if (
    freeGpuMiB < LIVE_AI_CORE_MIN_FREE_GPU_MIB ||
    freeHostBytes < LIVE_AI_CORE_MIN_FREE_HOST_BYTES
  ) {
    const freeHostGiB = (freeHostBytes / 1024 ** 3).toFixed(2);
    throw new Error(
      `Live AI Core smoke stopped before setup: requires at least ${LIVE_AI_CORE_MIN_FREE_GPU_MIB} MiB free GPU VRAM and 10 GiB free host RAM; observed ${freeGpuMiB} MiB GPU and ${freeHostGiB} GiB RAM.`,
    );
  }
}
