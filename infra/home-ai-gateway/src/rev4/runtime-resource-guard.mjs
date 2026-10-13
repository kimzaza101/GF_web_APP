import { execFileSync } from "node:child_process";
import { freemem } from "node:os";

import { ValidationError } from "./contracts.mjs";

export const MIN_START_FREE_GPU_MIB = 4096;
export const MIN_LOADED_FREE_GPU_MIB = 2048;
export const MIN_START_FREE_HOST_BYTES = 8 * 1024 ** 3;
export const MIN_DEEP_START_FREE_HOST_BYTES = 10 * 1024 ** 3;
export const MIN_LOADED_FREE_HOST_BYTES = 3.5 * 1024 ** 3;
const MODEL_MEMORY_RECLAIM_TIMEOUT_MS = 15_000;
const MODEL_MEMORY_RECLAIM_POLL_MS = 500;

function normalizeModelName(value) {
  return typeof value === "string" ? value.replace(/:latest$/u, "") : "";
}

function readNvidiaFreeMemoryMiB() {
  const output = execFileSync(
    "nvidia-smi",
    ["--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 3000,
      windowsHide: true,
    },
  );
  const firstLine = output.trim().split(/\r?\n/u)[0] || "";
  const [usedMiB, totalMiB] = firstLine
    .split(",")
    .map((value) => Number(value.trim()));
  if (
    !Number.isFinite(usedMiB) ||
    !Number.isFinite(totalMiB) ||
    usedMiB < 0 ||
    totalMiB <= 0 ||
    usedMiB > totalMiB
  ) {
    throw new Error("GPU memory sample is invalid.");
  }
  return totalMiB - usedMiB;
}

function resourceUnavailable(reason) {
  const error = new ValidationError(
    "MODEL_UNAVAILABLE",
    "Local model inference was deferred by its RAM/VRAM reserve.",
  );
  error.resourceReason = reason;
  return error;
}

export class RuntimeResourceGuard {
  constructor({
    ollamaBaseUrl = "http://127.0.0.1:11434",
    fetchImpl = fetch,
    readFreeHostBytes = freemem,
    readFreeGpuMiB = readNvidiaFreeMemoryMiB,
    gpuRequired = true,
    maxLoadedModels = null,
  } = {}) {
    const baseUrl = new URL(ollamaBaseUrl);
    if (
      baseUrl.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(baseUrl.hostname) ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.search ||
      baseUrl.hash
    ) {
      throw new TypeError("Runtime resource guard requires loopback Ollama.");
    }
    if (typeof fetchImpl !== "function") {
      throw new TypeError("A Fetch implementation is required.");
    }
    this.ollamaBaseUrl = baseUrl.origin;
    this.fetchImpl = fetchImpl;
    this.readFreeHostBytes = readFreeHostBytes;
    this.readFreeGpuMiB = readFreeGpuMiB;
    this.gpuRequired = gpuRequired;
    this.singleModelRuntime = maxLoadedModels === 1 || maxLoadedModels === "1";
    this.lastUsedModel = null;
    this.queueTail = Promise.resolve();
  }

  async acquireInferenceSlot() {
    const previous = this.queueTail;
    let release;
    this.queueTail = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    return release;
  }

  async run({ model, role, signal = null, operation } = {}) {
    if (typeof operation !== "function") {
      throw new TypeError("A guarded model operation is required.");
    }
    const release = await this.acquireInferenceSlot();
    try {
      await this.assertCanStart({ model, role, signal });
      const result = await operation();
      this.lastUsedModel = model;
      return result;
    } finally {
      release();
    }
  }

  async *stream({ model, role, signal = null, operation } = {}) {
    if (typeof operation !== "function") {
      throw new TypeError("A guarded model stream is required.");
    }
    const release = await this.acquireInferenceSlot();
    try {
      await this.assertCanStart({ model, role, signal });
      let completed = false;
      for await (const chunk of operation()) yield chunk;
      completed = true;
      if (completed) this.lastUsedModel = model;
    } finally {
      release();
    }
  }

  async readRunningModels(signal) {
    try {
      const response = await this.fetchImpl(`${this.ollamaBaseUrl}/api/ps`, {
        method: "GET",
        signal,
      });
      if (!response.ok) {
        throw resourceUnavailable("ollama_inventory_http_error");
      }
      const body = await response.json();
      if (!Array.isArray(body?.models)) {
        throw resourceUnavailable("ollama_inventory_invalid");
      }
      return body.models;
    } catch (error) {
      if (signal?.aborted || error?.code === "RUN_CANCELLED") {
        throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
      }
      if (error instanceof ValidationError) throw error;
      throw resourceUnavailable("ollama_inventory_unavailable");
    }
  }

  async unloadKnownModel(model, signal) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
    }

    let response;
    try {
      response = await this.fetchImpl(`${this.ollamaBaseUrl}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          prompt: "",
          stream: false,
          keep_alive: 0,
        }),
        signal,
      });
    } catch {
      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
      }
      throw resourceUnavailable("ollama_model_unload_failed");
    }
    if (!response.ok) {
      throw resourceUnavailable("ollama_model_unload_http_error");
    }
    try {
      await response.arrayBuffer();
    } catch {
      throw resourceUnavailable("ollama_model_unload_failed");
    }

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
      }
      const runningModels = await this.readRunningModels(signal);
      if (runningModels.length === 0) return;
      if (
        runningModels.some(
          (running) =>
            normalizeModelName(running?.name) !== normalizeModelName(model),
        )
      ) {
        throw resourceUnavailable("ollama_inventory_changed_during_unload");
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw resourceUnavailable("ollama_model_unload_timeout");
  }

  async waitForStartReserve({ minHostBytes, minGpuMiB, signal }) {
    const deadline = Date.now() + MODEL_MEMORY_RECLAIM_TIMEOUT_MS;
    let lastReason = "host_memory_reserve";

    while (true) {
      if (signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
      }

      const runningModels = await this.readRunningModels(signal);
      if (runningModels.length > 0) {
        throw resourceUnavailable("ollama_inventory_changed_after_unload");
      }

      let freeHostBytes;
      let freeGpuMiB = 0;
      try {
        freeHostBytes = this.readFreeHostBytes();
      } catch {
        throw resourceUnavailable("host_memory_sample_unavailable");
      }
      if (this.gpuRequired) {
        try {
          freeGpuMiB = this.readFreeGpuMiB();
        } catch {
          throw resourceUnavailable("gpu_memory_sample_unavailable");
        }
      }
      if (
        !Number.isSafeInteger(freeHostBytes) ||
        freeHostBytes < 0 ||
        (this.gpuRequired && (!Number.isFinite(freeGpuMiB) || freeGpuMiB < 0))
      ) {
        throw resourceUnavailable("resource_sample_invalid");
      }

      const hostReady = freeHostBytes >= minHostBytes;
      const gpuReady = !this.gpuRequired || freeGpuMiB >= minGpuMiB;
      if (hostReady && gpuReady) return;
      lastReason = hostReady ? "gpu_memory_reserve" : "host_memory_reserve";
      if (Date.now() >= deadline) {
        throw resourceUnavailable(`${lastReason}_after_model_unload`);
      }
      await new Promise((resolve) =>
        setTimeout(resolve, MODEL_MEMORY_RECLAIM_POLL_MS),
      );
    }
  }

  async assertCanStart({ model, role, signal = null } = {}) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Model load cancelled.");
    }
    if (typeof model !== "string" || !model.trim()) {
      throw new TypeError("A configured Ollama model is required.");
    }

    let runningModels = await this.readRunningModels(signal);
    let alreadyLoaded = runningModels.some(
      (running) =>
        normalizeModelName(running?.name) === normalizeModelName(model),
    );

    const lastUsedModel = this.lastUsedModel;
    let unloadedManagedModel = false;
    if (
      !alreadyLoaded &&
      this.singleModelRuntime &&
      lastUsedModel &&
      runningModels.length === 1 &&
      normalizeModelName(runningModels[0]?.name) ===
        normalizeModelName(lastUsedModel)
    ) {
      await this.unloadKnownModel(runningModels[0].name, signal);
      unloadedManagedModel = true;
      runningModels = await this.readRunningModels(signal);
      alreadyLoaded = runningModels.some(
        (running) =>
          normalizeModelName(running?.name) === normalizeModelName(model),
      );
    }

    let freeHostBytes;
    let freeGpuMiB = 0;
    try {
      freeHostBytes = this.readFreeHostBytes();
    } catch {
      throw resourceUnavailable("host_memory_sample_unavailable");
    }
    if (this.gpuRequired) {
      try {
        freeGpuMiB = this.readFreeGpuMiB();
      } catch {
        throw resourceUnavailable("gpu_memory_sample_unavailable");
      }
    }
    if (
      !Number.isSafeInteger(freeHostBytes) ||
      freeHostBytes < 0 ||
      (this.gpuRequired && (!Number.isFinite(freeGpuMiB) || freeGpuMiB < 0))
    ) {
      throw resourceUnavailable("resource_sample_invalid");
    }

    const minHostBytes = alreadyLoaded
      ? MIN_LOADED_FREE_HOST_BYTES
      : role === "deep_planner"
        ? MIN_DEEP_START_FREE_HOST_BYTES
        : MIN_START_FREE_HOST_BYTES;
    const minGpuMiB = alreadyLoaded
      ? MIN_LOADED_FREE_GPU_MIB
      : this.gpuRequired
        ? MIN_START_FREE_GPU_MIB
        : 0;
    if (freeHostBytes < minHostBytes || freeGpuMiB < minGpuMiB) {
      if (unloadedManagedModel) {
        await this.waitForStartReserve({
          minHostBytes,
          minGpuMiB,
          signal,
        });
        return { alreadyLoaded: false, role };
      }
    }
    if (freeHostBytes < minHostBytes) {
      throw resourceUnavailable("host_memory_reserve");
    }
    if (freeGpuMiB < minGpuMiB) {
      throw resourceUnavailable("gpu_memory_reserve");
    }

    return { alreadyLoaded, role };
  }
}
