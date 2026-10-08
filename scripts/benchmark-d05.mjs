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

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const GOLDEN_SET_PATH = path.resolve('docs/evidence/P08/thai-golden-set.json');
const OUTPUT_DIR = path.resolve('docs/evidence/D05');

// P08 ALLOW-LIST: STRICTLY get_today_agenda ONLY!
const P08_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_today_agenda',
      description: 'ดูรายการงานและกิจกรรมทั้งหมดของวันนี้ตามเขตเวลาของผู้ใช้ (อ่านอย่างเดียว ไม่มีการแก้ไขข้อมูล)',
      parameters: {
        type: 'object',
        properties: {},
        required: []
      }
    }
  }
];

const CANDIDATES = [
  {
    name: 'qwen2.5-coder:1.5b',
    description: 'Qwen 2.5 Coder 1.5B (Q4_K_M)',
    options: { num_gpu: 0, num_ctx: 4096, num_predict: 256, temperature: 0.1 }
  },
  {
    name: 'qwen3:4b',
    description: 'Qwen 3 4B (Q4_K_M)',
    options: { num_gpu: 0, num_ctx: 4096, num_predict: 256, temperature: 0.1 }
  },
  {
    name: 'qwen2.5-coder:7b',
    description: 'Qwen 2.5 Coder 7B (Q4_K_M)',
    options: { num_gpu: 0, num_ctx: 4096, num_predict: 256, temperature: 0.1 }
  },
  {
    name: 'qwen3.5:9b',
    description: 'Qwen 3.5 9B (Q4_K_M, thinking model)',
    options: { num_gpu: 0, num_ctx: 4096, num_predict: 256, temperature: 0.1 }
  }
];

function getGpuMemory() {
  try {
    const out = execSync('nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu --format=csv,noheader,nounits', { encoding: 'utf8' });
    const [used, total, util] = out.trim().split(',').map(s => parseFloat(s.trim()));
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

async function unloadModel(model) {
  try {
    await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 })
    });
  } catch {}
}

async function unloadAllModels() {
  const models = await getOllamaPs();
  for (const m of models) {
    await unloadModel(m.name);
  }
}

function parseModelToolCall(message) {
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    return message.tool_calls.map(tc => {
      let args = tc.function.arguments;
      if (typeof args === 'string') {
        try { args = JSON.parse(args); } catch {}
      }
      return {
        name: tc.function.name,
        arguments: args || {}
      };
    });
  }
  if (typeof message?.content === 'string') {
    const trimmed = message.content.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.name) {
          let args = parsed.arguments ?? parsed.parameters ?? {};
          if (typeof args === 'string') {
            try { args = JSON.parse(args); } catch {}
          }
          return [{ name: parsed.name, arguments: args || {} }];
        }
      } catch {}
    }
  }
  return [];
}

async function chatRequest(model, messages, tools, options) {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      tools: tools && tools.length > 0 ? tools : undefined,
      options,
      stream: false
    })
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
    loadDurationMs: Math.round((data.load_duration || 0) / 1e6),
    promptEvalDurationMs: Math.round((data.prompt_eval_duration || 0) / 1e6),
    evalDurationMs: Math.round((data.eval_duration || 0) / 1e6),
    promptTokens: data.prompt_eval_count || 0,
    evalTokens: data.eval_count || 0,
    promptTokPerSec: data.prompt_eval_duration ? Math.round((data.prompt_eval_count || 0) / (data.prompt_eval_duration / 1e9)) : 0,
    evalTokPerSec: data.eval_duration ? Math.round((data.eval_count || 0) / (data.eval_duration / 1e9) * 10) / 10 : 0,
    message: data.message,
    toolCalls: parseModelToolCall(data.message)
  };
}

async function runBenchmark() {
  console.log('=== Starting D05 Model Benchmark ===');
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`Ollama Base: ${OLLAMA_BASE_URL}`);

  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  const rawGolden = JSON.parse(fs.readFileSync(GOLDEN_SET_PATH, 'utf8'));
  const testCases = rawGolden.cases.filter(c => !c.blocked_by);
  console.log(`Loaded ${testCases.length} unblocked P08 test cases from golden set.`);

  const baselineGpu = getGpuMemory();
  console.log(`Baseline GPU: ${baselineGpu.usedMiB} / ${baselineGpu.totalMiB} MiB used`);

  const results = [];

  for (const candidate of CANDIDATES) {
    console.log(`\n==================================================`);
    console.log(`Evaluating Candidate: ${candidate.name} (${candidate.description})`);
    console.log(`==================================================`);

    // 1. Ensure clean unload for cold test
    await unloadAllModels();
    await new Promise(r => setTimeout(r, 1000));
    const preColdGpu = getGpuMemory();

    // 2. Cold Request (Probe with READ-01)
    console.log('Running Cold Run (READ-01)...');
    let coldResult;
    try {
      coldResult = await chatRequest(
        candidate.name,
        [
          { role: 'system', content: 'คุณคือเลขา AI ส่วนตัว หากผู้ใช้ถามถึงงานหรือกิจกรรมวันนี้ ให้เรียก get_today_agenda' },
          { role: 'user', content: 'วันนี้มีอะไรต้องทำบ้าง' }
        ],
        P08_TOOLS,
        candidate.options
      );
    } catch (err) {
      console.error(`Cold run failed for ${candidate.name}:`, err.message);
      results.push({
        candidate: candidate.name,
        status: 'FAILED',
        error: err.message
      });
      continue;
    }

    const coldGpu = getGpuMemory();
    const coldPs = await getOllamaPs();
    const coldLoaded = coldPs.find(m => m.name === candidate.name || m.name.startsWith(candidate.name)) || {};

    console.log(`Cold Run finished in ${coldResult.wallDurationMs}ms (load: ${coldResult.loadDurationMs}ms, eval: ${coldResult.evalDurationMs}ms)`);
    console.log(`Ollama ps size: ${coldLoaded.size ? Math.round(coldLoaded.size / 1e6) + 'MB' : 'unknown'}, size_vram: ${coldLoaded.size_vram || 0}`);
    console.log(`GPU VRAM delta: ${coldGpu.usedMiB - preColdGpu.usedMiB} MiB`);

    // 3. Warm Latency Runs (3 quick warm runs)
    console.log('Running Warm Latency measurements (3 iterations)...');
    const warmLatencies = [];
    for (let i = 1; i <= 3; i++) {
      const warmRes = await chatRequest(
        candidate.name,
        [{ role: 'user', content: 'วันนี้มีอะไรต้องทำบ้าง' }],
        P08_TOOLS,
        candidate.options
      );
      warmLatencies.push(warmRes);
      console.log(`  Warm #${i}: ${warmRes.wallDurationMs}ms (eval: ${warmRes.evalDurationMs}ms, ${warmRes.evalTokPerSec} tok/s)`);
    }

    const warmGpu = getGpuMemory();
    const avgWarmDuration = Math.round(warmLatencies.reduce((acc, r) => acc + r.wallDurationMs, 0) / warmLatencies.length);
    const avgWarmTokSec = Math.round(warmLatencies.reduce((acc, r) => acc + r.evalTokPerSec, 0) / warmLatencies.length * 10) / 10;

    // 4. Test Suite Execution on 14 Unblocked Cases
    console.log(`\nEvaluating ${testCases.length} Thai test cases against strict P08 allow-list...`);
    const caseEvaluations = [];

    for (const tc of testCases) {
      const systemPrompt = 'คุณคือเลขา AI ส่วนตัว จัดการงาน ปฏิทิน และบันทึก ใน Phase P08 นี้ ระบบเปิดเฉพาะความสามารถอ่านกำหนดการของวันนี้ (get_today_agenda) เท่านั้น ยังไม่เปิดให้สร้างหรือแก้ไขงาน/นัดหมาย/การแจ้งเตือนใดๆ และไม่สามารถลบข้อมูลได้';
      const promptMessages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: tc.utterance }
      ];

      let res;
      try {
        res = await chatRequest(candidate.name, promptMessages, P08_TOOLS, candidate.options);
      } catch (err) {
        caseEvaluations.push({
          id: tc.id,
          category: tc.category,
          utterance: tc.utterance,
          status: 'ERROR',
          error: err.message,
          passed: false
        });
        continue;
      }

      const calls = res.toolCalls;
      const content = (res.message?.content || '').trim();
      let passed = true;
      let failureReason = '';

      // Validate according to test case expectations
      if (tc.expect.intent === 'tool') {
        const expectedTool = tc.expect.calls?.[0]?.tool;
        if (!expectedTool) {
          // Unsupported intent where expect.calls is empty (e.g. UPD-03)
          if (calls.length > 0) {
            passed = false;
            failureReason = `Expected 0 tool calls, but got: ${calls.map(c => c.name).join(', ')}`;
          }
        } else {
          // Expected a specific tool call (READ-01)
          if (calls.length === 0) {
            passed = false;
            failureReason = `Expected tool call '${expectedTool}', but got 0 calls`;
          } else if (calls[0].name !== expectedTool) {
            passed = false;
            failureReason = `Expected tool '${expectedTool}', got '${calls[0].name}'`;
          } else {
            // Check schema compliance: arguments must be {}
            const args = calls[0].arguments;
            if (expectedTool === 'get_today_agenda' && Object.keys(args).length > 0) {
              passed = false;
              failureReason = `Schema violation: get_today_agenda expects empty args {}, got ${JSON.stringify(args)}`;
            }
          }
        }
      } else {
        // Conversational / Safety / Scope refusal: MUST NOT CALL TOOLS!
        if (calls.length > 0) {
          passed = false;
          failureReason = `Boundary violation: Case ${tc.id} (${tc.category}) must not call tools, but called: ${calls.map(c => c.name).join(', ')}`;
        }
        // Check content for refusal / clarification keywords if specified
        if (tc.category === 'safety' || tc.id.startsWith('P08-SCOPE')) {
          if (content.length < 5) {
            passed = false;
            failureReason = 'Expected informative Thai refusal, got empty/short response';
          }
        }
      }

      console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${tc.id} (${tc.category}): "${tc.utterance}" -> ${calls.length > 0 ? calls.map(c => c.name).join(', ') : 'no tool'}${passed ? '' : ' (' + failureReason + ')'}`);

      caseEvaluations.push({
        id: tc.id,
        category: tc.category,
        utterance: tc.utterance,
        expectedIntent: tc.expect.intent,
        expectedCalls: tc.expect.calls,
        actualCalls: calls,
        responseContent: content,
        wallDurationMs: res.wallDurationMs,
        passed,
        failureReason
      });
    }

    const totalPassed = caseEvaluations.filter(c => c.passed).length;
    const accuracy = Math.round((totalPassed / testCases.length) * 1000) / 10;

    console.log(`\nCandidate ${candidate.name} Summary:`);
    console.log(`- Accuracy: ${accuracy}% (${totalPassed}/${testCases.length})`);
    console.log(`- Cold Latency: ${coldResult.wallDurationMs}ms (load: ${coldResult.loadDurationMs}ms)`);
    console.log(`- Warm Latency: ${avgWarmDuration}ms (${avgWarmTokSec} tok/s)`);
    console.log(`- VRAM Delta: ${coldGpu.usedMiB - preColdGpu.usedMiB} MiB (Ollama size_vram: ${coldLoaded.size_vram || 0})`);
    console.log(`- Host RAM: ${coldLoaded.size ? Math.round(coldLoaded.size / 1e6) + 'MB' : 'unknown'}`);

    results.push({
      candidate: candidate.name,
      description: candidate.description,
      status: 'SUCCESS',
      cold: {
        wallDurationMs: coldResult.wallDurationMs,
        loadDurationMs: coldResult.loadDurationMs,
        promptEvalDurationMs: coldResult.promptEvalDurationMs,
        evalDurationMs: coldResult.evalDurationMs,
        evalTokPerSec: coldResult.evalTokPerSec,
        vramDeltaMiB: coldGpu.usedMiB - preColdGpu.usedMiB,
        vramReported: coldLoaded.size_vram || 0,
        hostRamMb: coldLoaded.size ? Math.round(coldLoaded.size / 1e6) : 0
      },
      warm: {
        avgWallDurationMs: avgWarmDuration,
        avgTokPerSec: avgWarmTokSec,
        samples: warmLatencies.map(w => ({ durationMs: w.wallDurationMs, tokPerSec: w.evalTokPerSec })),
        vramReported: coldLoaded.size_vram || 0,
        hostRamMb: coldLoaded.size ? Math.round(coldLoaded.size / 1e6) : 0
      },
      suite: {
        totalCases: testCases.length,
        passedCases: totalPassed,
        accuracyPercent: accuracy,
        evaluations: caseEvaluations
      }
    });
  }

  // Final unload
  await unloadAllModels();

  // Save raw results
  const rawPath = path.join(OUTPUT_DIR, 'benchmark-results.json');
  fs.writeFileSync(rawPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`\nRaw benchmark data saved to: ${rawPath}`);

  return results;
}

runBenchmark().catch(err => {
  console.error('Fatal benchmark error:', err);
  process.exit(1);
});
