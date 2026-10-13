import assert from "node:assert/strict";
import test from "node:test";
import {
  assertLiveAiCoreContext,
  assertLiveAiCoreStartReserve,
  LIVE_AI_CORE_CONTEXT_TOKENS,
  LIVE_AI_CORE_MIN_FREE_GPU_MIB,
  LIVE_AI_CORE_MIN_FREE_HOST_BYTES,
} from "./live-ai-core-preflight.mjs";

test("live AI Core context is pinned to the selected 8K profile", () => {
  assert.doesNotThrow(() =>
    assertLiveAiCoreContext(LIVE_AI_CORE_CONTEXT_TOKENS),
  );
  assert.throws(() => assertLiveAiCoreContext(16384), /pinned to 8192 tokens/);
});

test("live AI Core preflight accepts the exact start reserve", () => {
  assert.doesNotThrow(() =>
    assertLiveAiCoreStartReserve({
      freeGpuMiB: LIVE_AI_CORE_MIN_FREE_GPU_MIB,
      freeHostBytes: LIVE_AI_CORE_MIN_FREE_HOST_BYTES,
    }),
  );
});

test("live AI Core preflight stops before inference when host RAM is low", () => {
  assert.throws(
    () =>
      assertLiveAiCoreStartReserve({
        freeGpuMiB: LIVE_AI_CORE_MIN_FREE_GPU_MIB,
        freeHostBytes: LIVE_AI_CORE_MIN_FREE_HOST_BYTES - 1,
      }),
    /requires at least 4096 MiB free GPU VRAM and 10 GiB free host RAM/,
  );
});

test("full live AI Core smoke rejects 9 GiB RAM even with abundant VRAM", () => {
  assert.throws(
    () =>
      assertLiveAiCoreStartReserve({
        freeGpuMiB: 13_000,
        freeHostBytes: 9 * 1024 ** 3,
      }),
    /requires at least 4096 MiB free GPU VRAM and 10 GiB free host RAM/,
  );
});

test("live AI Core preflight stops before inference when GPU VRAM is low", () => {
  assert.throws(
    () =>
      assertLiveAiCoreStartReserve({
        freeGpuMiB: LIVE_AI_CORE_MIN_FREE_GPU_MIB - 1,
        freeHostBytes: LIVE_AI_CORE_MIN_FREE_HOST_BYTES,
      }),
    /requires at least 4096 MiB free GPU VRAM and 10 GiB free host RAM/,
  );
});

test("live AI Core preflight rejects invalid hardware readings", () => {
  assert.throws(
    () =>
      assertLiveAiCoreStartReserve({
        freeGpuMiB: Number.NaN,
        freeHostBytes: LIVE_AI_CORE_MIN_FREE_HOST_BYTES,
      }),
    /Free GPU memory must be a non-negative number/,
  );
  assert.throws(
    () =>
      assertLiveAiCoreStartReserve({
        freeGpuMiB: LIVE_AI_CORE_MIN_FREE_GPU_MIB,
        freeHostBytes: Number.POSITIVE_INFINITY,
      }),
    /Free host memory must be a non-negative byte count/,
  );
});
