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
  process.env.D05_OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const GOLDEN_SET_PATH = path.resolve("docs/evidence/P08/thai-golden-set.json");
const OUTPUT_DIR = path.resolve("docs/evidence/D05");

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

const CANDIDATES = [
  {
    name: "qwen2.5-coder:1.5b",
    description: "Qwen 2.5 Coder 1.5B (Q4_K_M)",
    options: { num_ctx: 4096, num_predict: 256, temperature: 0.1 },
  },
  {
    name: "qwen3:4b",
    description: "Qwen 3 4B (Q4_K_M)",
    options: { num_ctx: 4096, num_predict: 256, temperature: 0.1 },
  },
  {
    name: "qwen2.5-coder:7b",
    description: "Qwen 2.5 Coder 7B (Q4_K_M)",
    options: { num_ctx: 4096, num_predict: 256, temperature: 0.1 },
  },
  {
    name: "qwen3.5:9b",
    description: "Qwen 3.5 9B (Q4_K_M, thinking model)",
    options: { num_ctx: 4096, num_predict: 256, temperature: 0.1 },
  },
];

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
  console.log(`Time: ${startedAt}`);
  console.log(`Ollama Base: ${OLLAMA_BASE_URL}`);

  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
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
  console.log(
    "Workload: 4 candidates × (1 cold + 3 warm + 14 fixture requests) = 72 model requests.",
  );

  const baselineGpu = getGpuMemory();
  const baselineHostMemory = captureHostMemory();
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
    }));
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
      nvidiaSmi: runCommand(
        "nvidia-smi --query-gpu=name,memory.total,memory.used,utilization.gpu,driver_version --format=csv,noheader",
      ),
    },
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
  const saveProgress = (status) => {
    fs.writeFileSync(
      progressPath,
      JSON.stringify({ run: { ...runtime, status }, results }, null, 2),
      "utf8",
    );
  };

  for (const candidate of CANDIDATES) {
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
        continue;
      }

      const content = (res.message?.content || "").trim();
      const evaluation = evaluateFixture(tc, res);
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
      });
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
        candidateInventory.find((m) => m.name === candidate.name)?.digest ||
        null,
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
        ollamaModel: {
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
        ollamaModel: {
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

    if (candidate.name !== CANDIDATES.at(-1).name) {
      await unloadModelAndWait(candidate.name);
    } else {
      console.log(
        "Leaving the final candidate resident until Ollama keep_alive expires; no final unload request will run.",
      );
    }
  }

  const complete =
    results.length === CANDIDATES.length &&
    results.every((result) => result.status === "SUCCESS");
  const output = {
    run: {
      ...runtime,
      completedAt: new Date().toISOString(),
      baselineHostMemory,
      status: complete ? "complete" : "incomplete",
    },
    results,
  };
  saveProgress(complete ? "complete" : "incomplete");
  const outputPath = complete ? completedPath : progressPath;
  if (complete) fs.renameSync(progressPath, completedPath);
  console.log(`\nRaw benchmark data saved to: ${outputPath}`);

  return output;
}

runBenchmark().catch((err) => {
  console.error("Fatal benchmark error:", err);
  process.exit(1);
});
