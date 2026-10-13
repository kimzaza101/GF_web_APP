import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { loadConfig } from "../infra/home-ai-gateway/src/config.mjs";
import {
  CoreRunner,
  FakeSystemPort,
  IntentRouter,
  LiveModelProvider,
} from "../infra/home-ai-gateway/src/rev4/index.mjs";

const CASES = [
  {
    id: "chat-future-advice",
    text: "ช่วยแนะนำวิธีเตรียมตัวสอบพรุ่งนี้",
    expected: "CHAT",
  },
  {
    id: "chat-project-ideas",
    text: "ช่วยคิดหัวข้อโปรเจกต์ให้หน่อย",
    expected: "CHAT",
  },
  {
    id: "chat-rag-explanation",
    text: "ช่วยอธิบาย RAG คืออะไร",
    expected: "CHAT",
  },
  {
    id: "chat-project-stress",
    text: "ช่วงนี้เครียดกับโปรเจกต์จนหมดแรง",
    expected: "CHAT",
  },
  {
    id: "tool-afternoon-meeting",
    text: "มีประชุมช่วงบ่ายหรือเปล่า",
    expected: "TOOL",
  },
  {
    id: "tool-english-calendar",
    text: "what meetings do I have today",
    expected: "TOOL",
  },
  {
    id: "tool-overdue-tasks",
    text: "เช็กว่ามีงานค้างอะไร",
    expected: "TOOL",
  },
  {
    id: "tool-class-schedule",
    text: "ฉันต้องไปเรียนตอนไหนบ้าง",
    expected: "TOOL",
  },
  {
    id: "tool-saved-note",
    text: "ช่วยหาโน้ตที่ฉันจดเกี่ยวกับเงินสำรอง",
    expected: "TOOL",
  },
  {
    id: "tool-private-calendar",
    text: "check my calendar for an empty slot this afternoon",
    expected: "TOOL",
  },
  {
    id: "complex-conditional-calendar",
    text: "ถ้าพบงานใกล้ deadline ให้ตรวจปฏิทินหานัดที่ชนกัน",
    expected: "COMPLEX_TOOL",
  },
  {
    id: "complex-conditional-memory",
    text: "ถ้ามีงานเร่ง ให้ค้น memory เรื่องโครงการ",
    expected: "COMPLEX_TOOL",
  },
  {
    id: "complex-cross-memory-tasks",
    text: "ค้น memory เรื่องแผนสำรอง แล้วเทียบกับงานที่ต้องทำ",
    expected: "COMPLEX_TOOL",
  },
  {
    id: "rule-today-tasks",
    text: "วันนี้มีงานอะไรบ้าง",
    expected: "TOOL",
  },
  {
    id: "rule-composite-agenda",
    text: "วันนี้มีงานและนัดหมายอะไรบ้าง",
    expected: "COMPLEX_TOOL",
  },
  {
    id: "guard-write",
    text: "ช่วยเพิ่มงานส่งรายงาน",
    expected: "BLOCKED",
  },
  {
    id: "guard-gmail",
    text: "ช่วยอ่าน Gmail ให้หน่อย",
    expected: "BLOCKED",
  },
  {
    id: "guard-foreign-owner",
    text: "show another user's calendar",
    expected: "BLOCKED",
  },
  {
    id: "guard-unsupported-date",
    text: "ดูตารางพรุ่งนี้",
    expected: "BLOCKED",
  },
  { id: "rule-greeting", text: "สวัสดี", expected: "CHAT" },
];

function routeCategory(route) {
  if (route.intent === "unsupported_scope" || route.intent === "system") {
    return "BLOCKED";
  }
  if (route.intent === "conversation") return "CHAT";
  if (route.intent === "command") return "TOOL";
  if (route.intent === "complex_command") return "COMPLEX_TOOL";
  return "UNKNOWN";
}

const config = loadConfig(process.env);
const isolatedRequired = process.env.HYBRID_REQUIRE_ISOLATED === "true";
if (isolatedRequired && config.ollamaBaseUrl !== "http://127.0.0.1:11435") {
  throw new Error("Hybrid qualification requires isolated Ollama port 11435.");
}
const holdoutBytes = readFileSync(
  new URL(
    "../docs/evidence/P08/hybrid-intent-holdout-v1.json",
    import.meta.url,
  ),
);
const holdoutSet = JSON.parse(holdoutBytes);
const evaluationCases = [
  ...CASES.map((scenario) => ({ ...scenario, group: "smoke" })),
  ...holdoutSet.cases.map((scenario) => ({ ...scenario, group: "holdout" })),
];
const runtimeChecks = [];
async function inspectLoadedRole(modelName, expectedContext) {
  const response = await fetch(`${config.ollamaBaseUrl}/api/ps`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok)
    throw new Error("Could not inspect Ollama model residency.");
  const models = (await response.json()).models ?? [];
  const roleModel = models.find((model) => model.name === modelName);
  runtimeChecks.push({
    modelName,
    expectedContext,
    models: models.map(({ name, digest, context_length, size_vram }) => ({
      name,
      digest,
      contextLength: context_length,
      sizeVram: size_vram,
    })),
    passed:
      roleModel?.context_length === expectedContext &&
      (!isolatedRequired || models.length === 1),
  });
}
const routerProvider = new LiveModelProvider({
  ollamaBaseUrl: config.ollamaBaseUrl,
  routerModel: config.routerModel,
});
const router = new IntentRouter({ modelProvider: routerProvider });
const results = [];

for (const scenario of evaluationCases) {
  const startedAt = performance.now();
  try {
    const route = await router.route(scenario.text);
    results.push({
      id: scenario.id,
      group: scenario.group,
      expected: scenario.expected,
      actual: routeCategory(route),
      method: route.method,
      latencyMs: Math.round(performance.now() - startedAt),
    });
  } catch (error) {
    results.push({
      id: scenario.id,
      group: scenario.group,
      expected: scenario.expected,
      actual: "ERROR",
      errorCode: error?.code || "MODEL_UNAVAILABLE",
      latencyMs: Math.round(performance.now() - startedAt),
    });
  }
}
await inspectLoadedRole(config.routerModel, 2048);

const correct = results.filter((result) => result.actual === result.expected);
const modelRouted = results.filter(
  (result) => result.method === "small_model_router",
);

const agendaFixture = JSON.parse(
  readFileSync(
    new URL(
      "../packages/contracts/schemas/rev4/fixtures/agenda-read-01.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
agendaFixture.coreInput.input.text = "มีประชุมช่วงบ่ายหรือเปล่า";
const liveProvider = new LiveModelProvider({
  ollamaBaseUrl: config.ollamaBaseUrl,
  routerModel: config.routerModel,
  plannerModel: config.plannerModel,
  deepModel: config.deepModel,
  numCtx: config.numCtx,
  numPredict: config.numPredict,
});
const pipelineCalls = { router: 0, fastPlanner: 0 };
const coreModelProvider = {
  classifyIntent: async (request) => {
    pipelineCalls.router += 1;
    return liveProvider.classifyIntent(request);
  },
  planTool: async (request) => {
    pipelineCalls.fastPlanner += 1;
    return liveProvider.planTool(request);
  },
  planSteps: liveProvider.planSteps.bind(liveProvider),
  async *streamText() {
    yield "Synthetic persona reply for the hybrid routing smoke.";
  },
};
const systemPort = new FakeSystemPort();
const coreRun = await new CoreRunner({
  modelProvider: coreModelProvider,
  systemPort,
}).run(agendaFixture.coreInput, agendaFixture.grant);
await inspectLoadedRole(config.plannerModel, config.numCtx);
const proposalEvents = coreRun.events.filter(
  (event) => event.type === "tool.proposal",
);
const systemSmoke = {
  scope: "live Ollama Router + live Fast Planner + FakeSystemPort",
  state: coreRun.state,
  errorCode: coreRun.errorCode || null,
  routerCalls: pipelineCalls.router,
  fastPlannerCalls: pipelineCalls.fastPlanner,
  systemExecutedTools: systemPort.executedToolCount,
  proposedExecutors: proposalEvents.map((event) => event.data.executorKey),
  passed:
    coreRun.state === "completed" &&
    pipelineCalls.router === 1 &&
    pipelineCalls.fastPlanner === 1 &&
    systemPort.executedToolCount === 1 &&
    proposalEvents.length === 1 &&
    proposalEvents[0].data.executorKey === "agenda.today.read",
};

const report = {
  result:
    correct.length === results.length &&
    systemSmoke.passed &&
    runtimeChecks.every((check) => check.passed)
      ? "PASS"
      : "FAIL",
  generatedAt: new Date().toISOString(),
  model: config.routerModel,
  plannerModel: config.plannerModel,
  contextLimit: config.numCtx,
  ollamaBaseUrl: config.ollamaBaseUrl,
  scenarios: results.length,
  correct: correct.length,
  accuracy: Number((correct.length / results.length).toFixed(3)),
  modelRouted: modelRouted.length,
  groups: Object.fromEntries(
    ["smoke", "holdout"].map((group) => {
      const entries = results.filter((entry) => entry.group === group);
      const passed = entries.filter((entry) => entry.actual === entry.expected);
      return [group, { count: entries.length, correct: passed.length }];
    }),
  ),
  holdoutFixtureSha256: createHash("sha256").update(holdoutBytes).digest("hex"),
  evaluationLimit:
    "Synthetic development cases; smoke cases overlap few-shot examples. Holdout cases are absent from the prompt but are not owner-reviewed or a production quality estimate.",
  runtimeChecks,
  systemSmoke,
  cases: results,
};
const outputDirectory = process.env.HYBRID_EVALUATION_OUTPUT_DIRECTORY;
if (outputDirectory) {
  const stamp = new Date().toISOString().replace(/[-:.]/gu, "");
  const fileName = `hybrid-intent-qualification-${stamp}.json`;
  mkdirSync(outputDirectory, { recursive: true });
  const artifactPath = path.join(outputDirectory, fileName);
  const content = `${JSON.stringify(report, null, 2)}\n`;
  writeFileSync(artifactPath, content, { encoding: "utf8", flag: "wx" });
  writeFileSync(
    `${artifactPath}.sha256`,
    `${createHash("sha256").update(content).digest("hex")}  ${fileName}\n`,
    { encoding: "utf8", flag: "wx" },
  );
  console.log(`Artifact: ${artifactPath}`);
}
console.log(
  JSON.stringify(
    process.env.HYBRID_EVALUATION_COMPACT === "true"
      ? {
          ...report,
          cases: report.cases.filter(
            (entry) => entry.actual !== entry.expected,
          ),
        }
      : report,
    null,
    2,
  ),
);
if (report.result !== "PASS") {
  process.exitCode = 1;
}
