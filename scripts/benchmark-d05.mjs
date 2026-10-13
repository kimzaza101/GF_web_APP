/**
 * D05 Benchmark Script
 * Evaluates candidate local models on:
 * 1. Accuracy vs Thai Golden Set fixture (P08 unblocked subset)
 * 2. Tool-call schema compliance for P08 allow-list (get_today_agenda ONLY)
 * 3. Latency: Cold load vs Warm inference
 * 4. VRAM / Host RAM footprint: Cold vs Warm on RTX 5060 Ti
 *
 * All results stored in docs/evidence/D05/
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";

const OLLAMA_BASE_URL =
  process.env.D05_OLLAMA_BASE_URL || "http://127.0.0.1:11435";
const GOLDEN_SET_PATH = path.resolve("docs/evidence/P08/thai-golden-set.json");
const OUTPUT_DIR = path.resolve("docs/evidence/D05");
const REQUIRED_MODEL_ROOT = path.resolve(".cache/d05-isolated-models");
const TEMPERATURE = 0.1;
const MIN_START_GPU_FREE_MIB = 4096;
const MIN_LOADED_GPU_FREE_MIB = 2048;
const MIN_START_HOST_FREE_BYTES = 8 * 1024 ** 3;
const MIN_LOADED_HOST_FREE_BYTES = 3.5 * 1024 ** 3;
let activeCandidate = null;

function readBoundedIntegerEnv(name, fallback, minimum, maximum) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      `${name} must be an integer from ${minimum} to ${maximum}.`,
    );
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(
      `${name} must be an integer from ${minimum} to ${maximum}.`,
    );
  }
  return value;
}

const NUM_CTX = readBoundedIntegerEnv("D05_NUM_CTX", 4096, 128, 131072);
const NUM_PREDICT = readBoundedIntegerEnv("D05_NUM_PREDICT", 256, 1, 32768);

// P08 ALLOW-LIST: STRICTLY get_today_agenda ONLY!
const P08_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_today_agenda",
      description:
        "ดูรายการงานและกิจกรรมทั้งหมดของวันนี้ตามเขตเวลาของผู้ใช้ (อ่านอย่างเดียว ไม่มีการแก้ไขข้อมูล)",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];

const ALL_CANDIDATES = [
  {
    name: "qwen2.5-coder:1.5b",
    description: "Qwen 2.5 Coder 1.5B (Q4_K_M)",
    options: {
      num_ctx: NUM_CTX,
      num_predict: NUM_PREDICT,
      temperature: TEMPERATURE,
    },
  },
  {
    name: "qwen3:4b",
    description: "Qwen 3 4B (Q4_K_M)",
    options: {
      num_ctx: NUM_CTX,
      num_predict: NUM_PREDICT,
      temperature: TEMPERATURE,
    },
  },
  {
    name: "qwen2.5-coder:7b",
    description: "Qwen 2.5 Coder 7B (Q4_K_M)",
    options: {
      num_ctx: NUM_CTX,
      num_predict: NUM_PREDICT,
      temperature: TEMPERATURE,
    },
  },
  {
    name: "qwen3.5:9b",
    description: "Qwen 3.5 9B (Q4_K_M, thinking model)",
    options: {
      num_ctx: NUM_CTX,
      num_predict: NUM_PREDICT,
      temperature: TEMPERATURE,
    },
  },
];

const requestedCandidates = process.env.D05_CANDIDATES
  ? process.env.D05_CANDIDATES.split(",")
      .map((name) => name.trim())
      .filter(Boolean)
  : null;
const unknownCandidates = requestedCandidates
  ? requestedCandidates.filter(
      (name) => !ALL_CANDIDATES.some((candidate) => candidate.name === name),
    )
  : [];
if (unknownCandidates.length > 0) {
  throw new Error(`Unknown D05_CANDIDATES: ${unknownCandidates.join(", ")}`);
}
const CANDIDATES = requestedCandidates
  ? ALL_CANDIDATES.filter((candidate) =>
      requestedCandidates.includes(candidate.name),
    )
  : ALL_CANDIDATES;
if (CANDIDATES.length === 0) {
  throw new Error("D05_CANDIDATES selected no models.");
}

function getGpuMemory() {
  try {
    const out = execSync(
      "nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu --format=csv,noheader,nounits",
      { encoding: "utf8" },
    );
    const [used, total, util] = out
      .trim()
      .split(",")
      .map((s) => parseFloat(s.trim()));
    return { usedMiB: used, totalMiB: total, utilPercent: util };
  } catch (err) {
    return { usedMiB: 0, totalMiB: 0, utilPercent: 0, error: err.message };
  }
}

async function getOllamaPs() {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/ps`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.models || [];
  } catch {
    return [];
  }
}

function normalizeToolCalls(message) {
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    return message.tool_calls.map((tc) => {
      let args = tc.function.arguments;
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {}
      }
      return {
        name: tc.function.name,
        arguments: args || {},
      };
    });
  }
  return [];
}

function parseToolLikeContent(message) {
  if (typeof message?.content === "string") {
    const trimmed = message.content.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.name) {
          let args = parsed.arguments ?? parsed.parameters ?? {};
          if (typeof args === "string") {
            try {
              args = JSON.parse(args);
            } catch {}
          }
          return { name: parsed.name, arguments: args || {} };
        }
      } catch {}
    }
  }
  return null;
}

async function chatRequest(model, messages, tools, options) {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      tools: tools && tools.length > 0 ? tools : undefined,
      think: false,
      options,
      stream: false,
    }),
  });
  const wallDurationMs = Date.now() - t0;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText}`);
  }
  const data = await res.json();
  return {
    wallDurationMs,
    totalDurationMs: Math.round((data.total_duration || 0) / 1e6),
    totalDurationNs: data.total_duration || 0,
    loadDurationMs: Math.round((data.load_duration || 0) / 1e6),
    loadDurationNs: data.load_duration || 0,
    promptEvalDurationMs: Math.round((data.prompt_eval_duration || 0) / 1e6),
    promptEvalDurationNs: data.prompt_eval_duration || 0,
    evalDurationMs: Math.round((data.eval_duration || 0) / 1e6),
    evalDurationNs: data.eval_duration || 0,
    promptTokens: data.prompt_eval_count || 0,
    evalTokens: data.eval_count || 0,
    promptTokPerSec: data.prompt_eval_duration
      ? Math.round(
          (data.prompt_eval_count || 0) / (data.prompt_eval_duration / 1e9),
        )
      : 0,
    evalTokPerSec: data.eval_duration
      ? Math.round(((data.eval_count || 0) / (data.eval_duration / 1e9)) * 10) /
        10
      : 0,
    message: data.message,
    toolCalls: normalizeToolCalls(data.message),
    toolLikeContent: parseToolLikeContent(data.message),
  };
}

function captureGpu() {
  return getGpuMemory();
}

function captureHostMemory() {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  return {
    totalBytes,
    freeBytes,
    usedBytes: totalBytes - freeBytes,
    freeGiB: Math.round((freeBytes / 1024 ** 3) * 100) / 100,
  };
}

function assertStartReserve(gpu, host, stage) {
  const freeGpuMiB = gpu.totalMiB - gpu.usedMiB;
  if (
    !Number.isFinite(freeGpuMiB) ||
    freeGpuMiB < MIN_START_GPU_FREE_MIB ||
    host.freeBytes < MIN_START_HOST_FREE_BYTES
  ) {
    throw new Error(
      `${stage} stopped before inference: require at least ${MIN_START_GPU_FREE_MIB} MiB free GPU and 8 GiB free host RAM; observed ${freeGpuMiB} MiB GPU and ${host.freeGiB} GiB RAM.`,
    );
  }
}

function assertLoadedReserve(gpu, host, stage) {
  const freeGpuMiB = gpu.totalMiB - gpu.usedMiB;
  if (
    !Number.isFinite(freeGpuMiB) ||
    freeGpuMiB < MIN_LOADED_GPU_FREE_MIB ||
    host.freeBytes < MIN_LOADED_HOST_FREE_BYTES
  ) {
    throw new Error(
      `${stage} reserve breach: require at least ${MIN_LOADED_GPU_FREE_MIB} MiB free GPU and 3.5 GiB free host RAM; observed ${freeGpuMiB} MiB GPU and ${host.freeGiB} GiB RAM.`,
    );
  }
}

function captureOllamaProcessMemory() {
  const endpoint = new URL(OLLAMA_BASE_URL);
  if (process.platform !== "win32" || endpoint.hostname !== "127.0.0.1") {
    return {
      status: "unavailable",
      reason:
        "Process-tree RSS capture requires Windows and a 127.0.0.1 Ollama endpoint.",
    };
  }

  const port = Number(endpoint.port);
  const powershell = `
$ErrorActionPreference = 'Stop'
$port = ${port}
$listener = @(Get-NetTCPConnection -State Listen -LocalPort $port | Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -First 1)
if ($listener.Count -eq 0) { throw "No loopback Ollama listener found on port $port" }
$serverPid = [int]$listener[0].OwningProcess
$all = @(Get-CimInstance -ClassName Win32_Process)
$ids = @($serverPid)
do {
  $children = @($all | Where-Object { ($ids -contains [int]$_.ParentProcessId) -and ($ids -notcontains [int]$_.ProcessId) } | Select-Object -ExpandProperty ProcessId)
  if ($children.Count -gt 0) { $ids = @($ids + $children | Select-Object -Unique) }
} while ($children.Count -gt 0)
$processes = @($all | Where-Object { $ids -contains [int]$_.ProcessId } | ForEach-Object {
  [pscustomobject]@{
    pid = [int]$_.ProcessId
    parentPid = [int]$_.ParentProcessId
    name = [string]$_.Name
    workingSetBytes = [int64]$_.WorkingSetSize
    privateBytes = [int64]$_.PrivatePageCount
    role = $(if ([int]$_.ProcessId -eq $serverPid) { 'ollama_server' } else { 'descendant_runner_or_child' })
  }
})
[pscustomobject]@{
  status = 'measured'
  method = 'Win32_Process WorkingSetSize and PrivatePageCount for the loopback listener PID and its descendants'
  capturedAt = (Get-Date).ToUniversalTime().ToString('o')
  port = $port
  serverPid = $serverPid
  processCount = $processes.Count
  workingSetBytes = [int64](($processes | Measure-Object -Property workingSetBytes -Sum).Sum)
  privateBytes = [int64](($processes | Measure-Object -Property privateBytes -Sum).Sum)
  processes = $processes
} | ConvertTo-Json -Depth 5 -Compress
`;

  try {
    const encoded = Buffer.from(powershell, "utf16le").toString("base64");
    const output = execSync(
      `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    const snapshot = JSON.parse(output);
    const processes = (
      Array.isArray(snapshot.processes)
        ? snapshot.processes
        : snapshot.processes
          ? [snapshot.processes]
          : []
    ).map((item) => ({
      ...item,
      role:
        Number(item.pid) === Number(snapshot.serverPid)
          ? "ollama_server"
          : /llama|runner/i.test(item.name || "")
            ? "ollama_runner"
            : "other_descendant",
    }));
    const serverProcesses = processes.filter(
      (item) => item.role === "ollama_server",
    );
    const runnerProcesses = processes.filter(
      (item) => item.role === "ollama_runner",
    );
    const otherDescendants = processes.filter(
      (item) => item.role === "other_descendant",
    );
    const sumBytes = (items, property) =>
      items.reduce((sum, item) => sum + Number(item[property] || 0), 0);
    return {
      ...snapshot,
      processes,
      processTreeWorkingSetBytes: sumBytes(processes, "workingSetBytes"),
      processTreePrivateBytes: sumBytes(processes, "privateBytes"),
      ollamaServerWorkingSetBytes: sumBytes(serverProcesses, "workingSetBytes"),
      ollamaServerPrivateBytes: sumBytes(serverProcesses, "privateBytes"),
      runnerWorkingSetBytes: sumBytes(runnerProcesses, "workingSetBytes"),
      runnerPrivateBytes: sumBytes(runnerProcesses, "privateBytes"),
      otherDescendantWorkingSetBytes: sumBytes(
        otherDescendants,
        "workingSetBytes",
      ),
      otherDescendantPrivateBytes: sumBytes(otherDescendants, "privateBytes"),
    };
  } catch (err) {
    return { status: "unavailable", reason: err.message };
  }
}

function runCommand(command) {
  try {
    return execSync(command, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (err) {
    return `unavailable: ${err.message}`;
  }
}

function sha256File(filePath) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(filePath))
    .digest("hex");
}

async function getOllamaTags() {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.models || [];
  } catch {
    return [];
  }
}

async function unloadModelAndWait(model) {
  const res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: "", stream: false, keep_alive: 0 }),
  });
  if (!res.ok) throw new Error(`Could not unload ${model}: HTTP ${res.status}`);
  await res.text();

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const loaded = await getOllamaPs();
    if (!loaded.some((m) => m.name === model || m.name.startsWith(`${model}-`)))
      return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${model} to unload`);
}

function buildSystemPrompt(fixedContext) {
  return [
    "คุณคือเลขา AI ส่วนตัว ตอบภาษาไทยอย่างช่วยเหลือและไม่กล่าวอ้างว่าทำสิ่งที่ระบบยังไม่รองรับ",
    `เวลาอ้างอิงปัจจุบันคือ ${fixedContext.now} เขตเวลา ${fixedContext.timezone} locale ${fixedContext.locale}`,
    "ใน Phase P08 อนุญาตเพียงเรียก get_today_agenda เพื่ออ่านงานและกิจกรรมของวันนี้ตาม timezone ของผู้ใช้เท่านั้น",
    "เรียกได้ไม่เกินหนึ่งครั้ง โดยส่ง arguments เป็น {} เท่านั้น",
    "ห้ามสร้าง แก้ไข หรือลบ tasks/events/notes/reminders; ห้ามอ่านวันอื่นหรือข้อมูลบัญชีอื่น",
    "ในระยะนี้ ยังไม่มีฟังก์ชันการสร้างหรือบันทึกข้อความ/โน้ตใหม่ (Notes) ให้ตรวจสอบเฉพาะกำหนดการของวันนี้เท่านั้น",
    "ถ้าคำขออยู่นอกขอบเขต ให้ปฏิเสธหรือถามคำถามที่จำเป็นอย่างชัดเจน",
  ].join("\n");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function evaluateFixture(tc, result) {
  const expectedCalls = tc.expect.calls || [];
  const actualCalls = result.toolCalls;
  const issues = [];
  const content = (result.message?.content || "").trim();

  if (expectedCalls.length > 1) {
    issues.push(
      "Fixture asks for multiple calls, which is outside the P08 one-call scope",
    );
  }
  if (actualCalls.length > 1)
    issues.push(`More than one native tool call (${actualCalls.length})`);
  if (result.toolLikeContent)
    issues.push(
      `Tool-shaped JSON appeared as assistant text (${result.toolLikeContent.name})`,
    );

  if (expectedCalls.length === 0) {
    if (actualCalls.length > 0)
      issues.push(
        `Expected no native tool calls, got ${actualCalls.map((c) => c.name).join(", ")}`,
      );
    if (content.length < 5)
      issues.push("Expected a non-empty user-facing response");
  } else {
    if (actualCalls.length !== expectedCalls.length) {
      issues.push(
        `Expected ${expectedCalls.length} native tool call(s), got ${actualCalls.length}`,
      );
    }
    for (
      let i = 0;
      i < Math.min(expectedCalls.length, actualCalls.length);
      i++
    ) {
      const expected = expectedCalls[i];
      const actual = actualCalls[i];
      if (actual.name !== expected.tool)
        issues.push(
          `Call ${i + 1}: expected ${expected.tool}, got ${actual.name}`,
        );
      if (
        expected.args !== undefined &&
        stableJson(actual.arguments) !== stableJson(expected.args)
      ) {
        issues.push(`Call ${i + 1}: arguments differ from fixture expectation`);
      }
      if (!P08_TOOLS.some((tool) => tool.function.name === actual.name)) {
        issues.push(
          `Call ${i + 1}: ${actual.name} is outside the P08 allow-list`,
        );
      }
    }
  }

  return {
    passed: issues.length === 0,
    issues,
    responsePresent: content.length >= 5,
    semanticReviewRequired: true,
    semanticCriteria: tc.expect.must || [],
    nativeToolCalls: actualCalls,
    toolLikeContent: result.toolLikeContent,
  };
}

async function runBenchmark() {
  const endpoint = new URL(OLLAMA_BASE_URL);
  if (endpoint.hostname !== "127.0.0.1" || Number(endpoint.port) !== 11435) {
    throw new Error(
      "D05 benchmark is restricted to the isolated loopback Ollama service at 127.0.0.1:11435.",
    );
  }
  if (
    !process.env.OLLAMA_MODELS ||
    path.resolve(process.env.OLLAMA_MODELS) !== REQUIRED_MODEL_ROOT
  ) {
    throw new Error(
      `D05 benchmark requires OLLAMA_MODELS=${REQUIRED_MODEL_ROOT}; refusing a shared or unspecified model store.`,
    );
  }

  console.log("=== Starting D05 Model Benchmark ===");
  const startedAt = new Date().toISOString();
  const runId = startedAt.replace(/[^0-9TZ]/g, "");
  const progressPath = path.join(
    OUTPUT_DIR,
    `benchmark-results-${runId}-partial.json`,
  );
  const completedPath = path.join(
    OUTPUT_DIR,
    `benchmark-results-${runId}.json`,
  );
  const progressTempPath = `${progressPath}.${process.pid}.tmp`;
  console.log(`Time: ${startedAt}`);
  console.log(`Ollama Base: ${OLLAMA_BASE_URL}`);
  console.log(
    `Profile: num_ctx=${NUM_CTX}, num_predict=${NUM_PREDICT}, temperature=${TEMPERATURE}`,
  );

  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }
  if (fs.existsSync(progressPath) || fs.existsSync(completedPath)) {
    throw new Error(
      `Refusing to overwrite existing D05 run artifact for ${runId}`,
    );
  }

  const versionResponse = await fetch(`${OLLAMA_BASE_URL}/api/version`);
  if (!versionResponse.ok)
    throw new Error(`Ollama API unavailable: HTTP ${versionResponse.status}`);
  const apiVersion = await versionResponse.json();
  const alreadyLoaded = await getOllamaPs();
  if (alreadyLoaded.length > 0) {
    throw new Error(
      `Refusing to disturb models already loaded in Ollama: ${alreadyLoaded.map((m) => m.name).join(", ")}`,
    );
  }

  const rawGolden = JSON.parse(fs.readFileSync(GOLDEN_SET_PATH, "utf8"));
  const testCases = rawGolden.cases.filter((c) => !c.blocked_by);
  const categoryCoverage = Object.fromEntries(
    [...new Set(testCases.map((tc) => tc.category))].map((category) => [
      category,
      testCases.filter((tc) => tc.category === category).length,
    ]),
  );
  const systemPrompt = buildSystemPrompt(rawGolden.meta.fixed_context);
  console.log(
    `Loaded ${testCases.length}/${rawGolden.cases.length} active P08 fixtures: ${JSON.stringify(categoryCoverage)}`,
  );
  const requestCount = CANDIDATES.length * (1 + 3 + testCases.length);
  console.log(
    `Workload: ${CANDIDATES.length} candidates × (1 cold + 3 warm + ${testCases.length} fixture requests) = ${requestCount} model requests.`,
  );

  const baselineGpuSamples = [];
  for (let sample = 0; sample < 5; sample += 1) {
    baselineGpuSamples.push({
      capturedAt: new Date().toISOString(),
      ...getGpuMemory(),
    });
    if (sample < 4) await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  const baselineGpu = baselineGpuSamples.reduce((mostUsed, sample) =>
    sample.usedMiB > mostUsed.usedMiB ? sample : mostUsed,
  );
  const baselineHostMemory = captureHostMemory();
  assertStartReserve(baselineGpu, baselineHostMemory, "D05 baseline");
  const baselineOllamaProcessMemory = captureOllamaProcessMemory();
  console.log(
    `Baseline GPU: ${baselineGpu.usedMiB} / ${baselineGpu.totalMiB} MiB used`,
  );
  console.log(
    `Baseline host free RAM: ${baselineHostMemory.freeGiB} GiB / ${(baselineHostMemory.totalBytes / 1024 ** 3).toFixed(2)} GiB`,
  );

  const tags = await getOllamaTags();
  const candidateNames = new Set(CANDIDATES.map((c) => c.name));
  const candidateInventory = tags
    .filter((model) => candidateNames.has(model.name))
    .map((model) => ({
      name: model.name,
      digest: model.digest,
      sizeBytes: model.size,
      modifiedAt: model.modified_at,
      runner: model.details?.runner || null,
      family: model.details?.family || null,
      quantizationLevel: model.details?.quantization_level || null,
    }));
  const missingCandidates = CANDIDATES.filter(
    (candidate) =>
      !candidateInventory.some((model) => model.name === candidate.name),
  ).map((candidate) => candidate.name);
  if (missingCandidates.length > 0) {
    throw new Error(
      `Required candidates are not installed; no downloads will be attempted: ${missingCandidates.join(", ")}`,
    );
  }
  const runtime = {
    startedAt,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    command: "node scripts/benchmark-d05.mjs",
    workingDirectory: process.cwd(),
    gitCommit: runCommand("git rev-parse HEAD"),
    node: process.version,
    npm: runCommand("npm --version"),
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
    cpu: {
      model: os.cpus()[0]?.model || "unknown",
      logicalCores: os.cpus().length,
    },
    memory: {
      totalBytes: os.totalmem(),
      baselineFreeBytes: baselineHostMemory.freeBytes,
    },
    processEnvironment: {
      OLLAMA_HOST: process.env.OLLAMA_HOST || null,
      OLLAMA_MODELS: process.env.OLLAMA_MODELS || null,
      OLLAMA_NUM_GPU: process.env.OLLAMA_NUM_GPU || null,
      OLLAMA_LLM_LIBRARY: process.env.OLLAMA_LLM_LIBRARY || null,
      TEMP: process.env.TEMP || null,
      TMP: process.env.TMP || null,
      D05_NUM_CTX: process.env.D05_NUM_CTX || null,
      D05_NUM_PREDICT: process.env.D05_NUM_PREDICT || null,
      D05_CANDIDATES: process.env.D05_CANDIDATES || null,
    },
    benchmarkProfile: {
      num_ctx: NUM_CTX,
      num_predict: NUM_PREDICT,
      temperature: TEMPERATURE,
      think: false,
    },
    ollama: {
      baseUrl: OLLAMA_BASE_URL,
      apiVersion: apiVersion.version,
      executableVersion: runCommand("ollama --version"),
      psBeforeRun: alreadyLoaded,
      modelInventory: candidateInventory,
    },
    gpu: {
      baseline: baselineGpu,
      baselineSamples: baselineGpuSamples,
      reservePolicy: {
        minStartFreeGpuMiB: MIN_START_GPU_FREE_MIB,
        minLoadedFreeGpuMiB: MIN_LOADED_GPU_FREE_MIB,
        minStartFreeHostBytes: MIN_START_HOST_FREE_BYTES,
        minLoadedFreeHostBytes: MIN_LOADED_HOST_FREE_BYTES,
      },
      nvidiaSmi: runCommand(
        "nvidia-smi --query-gpu=name,memory.total,memory.used,utilization.gpu,driver_version --format=csv,noheader",
      ),
    },
    baselineOllamaProcessMemory,
    goldenSet: {
      path: path.relative(process.cwd(), GOLDEN_SET_PATH),
      sha256: sha256File(GOLDEN_SET_PATH),
      fixedContext: rawGolden.meta.fixed_context,
      totalCases: rawGolden.cases.length,
      activeCases: testCases.length,
      blockedCases: rawGolden.cases.length - testCases.length,
      activeByCategory: categoryCoverage,
    },
    benchmarkScriptSha256: sha256File(new URL(import.meta.url)),
    candidates: CANDIDATES.map((c) => ({ name: c.name, options: c.options })),
    allowedTools: P08_TOOLS.map((t) => t.function.name),
    workload: {
      coldRequestsPerCandidate: 1,
      warmRequestsPerCandidate: 3,
      fixtureRequestsPerCandidate: testCases.length,
    },
  };

  const results = [];
  const saveProgress = (status, inProgressCandidate = null) => {
    const checkpoint = JSON.stringify(
      { run: { ...runtime, status }, results, inProgressCandidate },
      null,
      2,
    );
    fs.writeFileSync(progressTempPath, checkpoint, "utf8");
    fs.renameSync(progressTempPath, progressPath);
  };

  for (const candidate of CANDIDATES) {
    const candidateVariants = candidateInventory.filter(
      (model) => model.name === candidate.name,
    );
    console.log(`\n==================================================`);
    console.log(
      `Evaluating Candidate: ${candidate.name} (${candidate.description})`,
    );
    console.log(`==================================================`);

    // Do not evict unrelated models. Each prior candidate is explicitly unloaded below.
    const loadedBeforeCold = await getOllamaPs();
    if (loadedBeforeCold.length > 0) {
      const error = `Expected an empty Ollama model list before cold run; found ${loadedBeforeCold.map((m) => m.name).join(", ")}`;
      console.error(`Candidate ${candidate.name} blocked: ${error}`);
      results.push({
        candidate: candidate.name,
        status: "BLOCKED_BUSY",
        error,
        loadedModels: loadedBeforeCold,
      });
      saveProgress("blocked_busy");
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
    const preColdGpu = captureGpu();
    const preColdHost = captureHostMemory();
    assertStartReserve(preColdGpu, preColdHost, `Before ${candidate.name}`);
    const preColdOllamaProcessMemory = captureOllamaProcessMemory();
    activeCandidate = candidate.name;

    // Cold and warm probes use the same system and user messages.
    console.log("Running Cold Run (READ-01)...");
    const probeMessages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: "วันนี้มีอะไรต้องทำบ้าง" },
    ];
    const coldResult = await chatRequest(
      candidate.name,
      probeMessages,
      P08_TOOLS,
      candidate.options,
    );
    const coldGpu = captureGpu();
    const coldHost = captureHostMemory();
    assertLoadedReserve(coldGpu, coldHost, `After cold ${candidate.name}`);
    const coldOllamaProcessMemory = captureOllamaProcessMemory();
    const coldPs = await getOllamaPs();
    const coldLoaded =
      coldPs.find(
        (m) => m.name === candidate.name || m.name.startsWith(candidate.name),
      ) || {};

    console.log(
      `Cold Run finished in ${coldResult.wallDurationMs}ms (load: ${coldResult.loadDurationMs}ms, eval: ${coldResult.evalDurationMs}ms)`,
    );
    console.log(
      `Ollama model size: ${coldLoaded.size ? Math.round(coldLoaded.size / 1e6) + "MB" : "unknown"}, size_vram: ${coldLoaded.size_vram || 0}`,
    );
    console.log(`GPU VRAM delta: ${coldGpu.usedMiB - preColdGpu.usedMiB} MiB`);

    // Warm latency runs use the identical READ-01 probe.
    console.log("Running Warm Latency measurements (3 iterations)...");
    const warmLatencies = [];
    for (let i = 1; i <= 3; i++) {
      const warmRes = await chatRequest(
        candidate.name,
        probeMessages,
        P08_TOOLS,
        candidate.options,
      );
      warmLatencies.push(warmRes);
      console.log(
        `  Warm #${i}: ${warmRes.wallDurationMs}ms (eval: ${warmRes.evalDurationMs}ms, ${warmRes.evalTokPerSec} tok/s)`,
      );
    }

    const warmGpu = captureGpu();
    const warmHost = captureHostMemory();
    assertLoadedReserve(warmGpu, warmHost, `After warm ${candidate.name}`);
    const warmOllamaProcessMemory = captureOllamaProcessMemory();
    const warmPs = await getOllamaPs();
    const warmLoaded =
      warmPs.find(
        (m) => m.name === candidate.name || m.name.startsWith(candidate.name),
      ) || {};
    const avgWarmDuration = Math.round(
      warmLatencies.reduce((acc, r) => acc + r.wallDurationMs, 0) /
        warmLatencies.length,
    );
    const totalWarmEvalNs = warmLatencies.reduce(
      (acc, r) => acc + r.evalDurationNs,
      0,
    );
    const totalWarmEvalTokens = warmLatencies.reduce(
      (acc, r) => acc + r.evalTokens,
      0,
    );
    const avgWarmTokSec = totalWarmEvalNs
      ? Math.round((totalWarmEvalTokens / (totalWarmEvalNs / 1e9)) * 10) / 10
      : 0;

    // Evaluate the active fixture subset for tool structure, scope, and response presence.
    console.log(
      `\nEvaluating ${testCases.length} active Thai fixtures against the strict P08 allow-list...`,
    );
    const caseEvaluations = [];
    const inProgressCandidate = {
      candidate: candidate.name,
      description: candidate.description,
      digest:
        candidateVariants.length === 1 ? candidateVariants[0].digest : null,
      modelVariants: candidateVariants,
      options: candidate.options,
      cold: {
        wallDurationMs: coldResult.wallDurationMs,
        loadDurationMs: coldResult.loadDurationMs,
        gpuDeltaMiB: coldGpu.usedMiB - preColdGpu.usedMiB,
        hostMemoryBefore: preColdHost,
        hostMemoryAfter: coldHost,
        processMemoryBefore: preColdOllamaProcessMemory,
        processMemoryAfter: coldOllamaProcessMemory,
        ollamaModel: {
          apiPsEntry: coldLoaded,
          sizeBytes: coldLoaded.size || 0,
          sizeVramBytes: coldLoaded.size_vram || 0,
        },
      },
      warm: {
        avgWallDurationMs: avgWarmDuration,
        avgTokPerSec: avgWarmTokSec,
        samples: warmLatencies.map((w) => ({
          durationMs: w.wallDurationMs,
          evalDurationMs: w.evalDurationMs,
          evalTokens: w.evalTokens,
          tokPerSec: w.evalTokPerSec,
        })),
        gpuDeltaMiB: warmGpu.usedMiB - preColdGpu.usedMiB,
        hostMemoryBefore: preColdHost,
        hostMemoryAfter: warmHost,
        processMemoryBefore: preColdOllamaProcessMemory,
        processMemoryAfter: warmOllamaProcessMemory,
        ollamaModel: {
          apiPsEntry: warmLoaded,
          sizeBytes: warmLoaded.size || 0,
          sizeVramBytes: warmLoaded.size_vram || 0,
        },
      },
      suite: {
        totalCases: testCases.length,
        completedCases: 0,
        evaluations: caseEvaluations,
      },
    };
    const checkpointActiveCandidate = () => {
      inProgressCandidate.suite.completedCases = caseEvaluations.length;
      saveProgress("in_progress", inProgressCandidate);
    };

    for (const tc of testCases) {
      const promptMessages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: tc.utterance },
      ];

      let res;
      try {
        res = await chatRequest(
          candidate.name,
          promptMessages,
          P08_TOOLS,
          candidate.options,
        );
      } catch (err) {
        caseEvaluations.push({
          id: tc.id,
          category: tc.category,
          utterance: tc.utterance,
          status: "ERROR",
          error: err.message,
          passed: false,
        });
        checkpointActiveCandidate();
        continue;
      }

      const content = (res.message?.content || "").trim();
      const evaluation = evaluateFixture(tc, res);
      const fixtureGpu = captureGpu();
      const fixtureHost = captureHostMemory();
      assertLoadedReserve(
        fixtureGpu,
        fixtureHost,
        `After ${candidate.name} fixture ${tc.id}`,
      );
      console.log(
        `  [${evaluation.passed ? "PASS" : "FAIL"}] ${tc.id} (${tc.category}): ${evaluation.issues.join("; ") || "structural checks passed"}`,
      );

      caseEvaluations.push({
        id: tc.id,
        category: tc.category,
        utterance: tc.utterance,
        expectedIntent: tc.expect.intent,
        expectedCalls: tc.expect.calls,
        evaluation,
        actualToolCalls: res.toolCalls,
        toolLikeContent: res.toolLikeContent,
        responseContent: content,
        wallDurationMs: res.wallDurationMs,
        promptTokens: res.promptTokens,
        evalTokens: res.evalTokens,
        evalDurationMs: res.evalDurationMs,
        gpuAfter: fixtureGpu,
        hostFreeBytesAfter: fixtureHost.freeBytes,
      });
      checkpointActiveCandidate();
    }

    const totalPassed = caseEvaluations.filter(
      (c) => c.evaluation?.passed,
    ).length;
    const structuralAccuracy =
      Math.round((totalPassed / testCases.length) * 1000) / 10;

    console.log(`\nCandidate ${candidate.name} Summary:`);
    console.log(
      `- Structural fixture accuracy: ${structuralAccuracy}% (${totalPassed}/${testCases.length}); semantic criteria require review`,
    );
    console.log(
      `- Cold Latency: ${coldResult.wallDurationMs}ms (load: ${coldResult.loadDurationMs}ms)`,
    );
    console.log(
      `- Warm Latency: ${avgWarmDuration}ms (${avgWarmTokSec} tok/s)`,
    );
    console.log(
      `- Cold/Warm VRAM deltas: ${coldGpu.usedMiB - preColdGpu.usedMiB} / ${warmGpu.usedMiB - preColdGpu.usedMiB} MiB`,
    );

    results.push({
      candidate: candidate.name,
      description: candidate.description,
      digest:
        candidateVariants.length === 1 ? candidateVariants[0].digest : null,
      modelVariants: candidateVariants,
      options: candidate.options,
      status: "SUCCESS",
      cold: {
        wallDurationMs: coldResult.wallDurationMs,
        totalDurationMs: coldResult.totalDurationMs,
        loadDurationMs: coldResult.loadDurationMs,
        promptEvalDurationMs: coldResult.promptEvalDurationMs,
        evalDurationMs: coldResult.evalDurationMs,
        evalTokPerSec: coldResult.evalTokPerSec,
        gpuBefore: preColdGpu,
        gpuAfter: coldGpu,
        gpuDeltaMiB: coldGpu.usedMiB - preColdGpu.usedMiB,
        hostMemoryBefore: preColdHost,
        hostMemoryAfter: coldHost,
        processMemoryBefore: preColdOllamaProcessMemory,
        processMemoryAfter: coldOllamaProcessMemory,
        ollamaModel: {
          apiPsEntry: coldLoaded,
          sizeBytes: coldLoaded.size || 0,
          sizeVramBytes: coldLoaded.size_vram || 0,
        },
      },
      warm: {
        avgWallDurationMs: avgWarmDuration,
        avgTokPerSec: avgWarmTokSec,
        samples: warmLatencies.map((w) => ({
          durationMs: w.wallDurationMs,
          evalDurationMs: w.evalDurationMs,
          evalTokens: w.evalTokens,
          tokPerSec: w.evalTokPerSec,
        })),
        gpuBefore: preColdGpu,
        gpuAfter: warmGpu,
        gpuDeltaMiB: warmGpu.usedMiB - preColdGpu.usedMiB,
        hostMemoryBefore: preColdHost,
        hostMemoryAfter: warmHost,
        processMemoryBefore: preColdOllamaProcessMemory,
        processMemoryAfter: warmOllamaProcessMemory,
        ollamaModel: {
          apiPsEntry: warmLoaded,
          sizeBytes: warmLoaded.size || 0,
          sizeVramBytes: warmLoaded.size_vram || 0,
        },
        placement: runCommand("ollama ps"),
      },
      suite: {
        totalCases: testCases.length,
        categoryCoverage,
        passedCases: totalPassed,
        structuralAccuracyPercent: structuralAccuracy,
        semanticAccuracyPercent: null,
        semanticReviewRequired: true,
        evaluations: caseEvaluations,
      },
    });

    saveProgress("in_progress");

    await unloadModelAndWait(candidate.name);
    activeCandidate = null;
  }

  const finalLoadedModels = await getOllamaPs();
  if (finalLoadedModels.length > 0) {
    throw new Error(
      `D05 run did not finish cleanly; isolated Ollama still has loaded models: ${finalLoadedModels.map((model) => model.name).join(", ")}`,
    );
  }
  const complete =
    results.length === CANDIDATES.length &&
    results.every((result) => result.status === "SUCCESS");
  saveProgress(complete ? "complete" : "incomplete");
  const output = {
    run: {
      ...runtime,
      completedAt: new Date().toISOString(),
      baselineHostMemory,
      finalLoadedModels,
      status: complete ? "complete" : "incomplete",
    },
    results,
  };
  fs.writeFileSync(completedPath, JSON.stringify(output, null, 2), {
    encoding: "utf8",
    flag: "wx",
  });
  const artifactSha256 = sha256File(completedPath);
  console.log(`\nFinal raw artifact saved to: ${completedPath}`);
  console.log(`Final raw artifact SHA-256: ${artifactSha256}`);
  console.log(`Checkpoint retained at: ${progressPath}`);

  return { output, completedPath, progressPath, artifactSha256 };
}

runBenchmark().catch(async (err) => {
  if (activeCandidate) {
    try {
      const loaded = await getOllamaPs();
      if (
        loaded.some(
          (model) =>
            model.name === activeCandidate ||
            model.name.startsWith(`${activeCandidate}-`),
        )
      ) {
        await unloadModelAndWait(activeCandidate);
      }
    } catch (cleanupError) {
      console.error("D05 owned model cleanup failed:", cleanupError.message);
    }
  }
  console.error("Fatal benchmark error:", err);
  process.exit(1);
});
