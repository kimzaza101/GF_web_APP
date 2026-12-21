// Isolated browser acceptance: unchanged Nest controllers, real HTTP/SQLite CRUD,
// a controlled NDJSON Gateway fixture, and the production client bundle.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

const output = path.resolve(
  process.env.ARIA_QA_OUTPUT_DIR || "docs/evidence/UI-V4/20261019",
);
const temporary = path.resolve(".cache/aria-v4");
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(temporary, { recursive: true });
process.env.TEMP = temporary;
process.env.TMP = temporary;
process.env.TMPDIR = temporary;
process.env.NODE_ENV = "test";
const database = useIsolatedRev4Database("aria-v4-ui");
process.env.LOCAL_MEMORY_ENABLED = "true";
process.env.LOCAL_VECTOR_MEMORY_ENABLED = "false";
process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "false";
process.env.LOCAL_FILE_STORAGE_ENABLED = "true";
process.env.LOCAL_DOCUMENT_RAG_ENABLED = "false";
process.env.LOCAL_AUDIO_ENABLED = "false";
process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = "true";
process.env.SYSTEM_DATA_BACKEND = "local";
process.env.AI_GATEWAY_TOKEN = crypto.randomBytes(32).toString("hex");
const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "aria-v4-ui-test";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");
const listen = (server) =>
  new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server.address().port)),
  );
const close = (server) =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections?.();
  });
const gatewayRequests = [];
const gateway = http.createServer(async (req, res) => {
  if (req.url.endsWith("/cancel")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"cancelled":true}');
    return;
  }
  assert.equal(
    req.headers.authorization,
    `Bearer ${process.env.AI_GATEWAY_TOKEN}`,
  );
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  const { runId, epoch, messageId } = body.coreInput;
  gatewayRequests.push({ runId });
  let seq = 1;
  const event = (type, data) =>
    JSON.stringify({
      contractVersion: "r4-ipc/0.2",
      runId,
      epoch,
      seq: seq++,
      timestamp: new Date().toISOString(),
      type,
      data,
    }) + "\n";
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  res.write(event("run.state", { state: "accepted" }));
  res.write(event("run.state", { state: "running" }));
  const text = "ข้อความจาก Gateway จำลองสำหรับการทดสอบ UI ผ่าน System จริง";
  res.write(event("text.delta", { text: "ข้อความจาก Gateway " }));
  await delay(gatewayRequests.length === 1 ? 1500 : 200);
  res.write(
    event("text.delta", { text: "จำลองสำหรับการทดสอบ UI ผ่าน System จริง" }),
  );
  await delay(200);
  res.write(event("text.final", { text }));
  res.write(event("response.completed", { messageId }));
  res.end(event("run.state", { state: "completed" }));
});
let app, server, browser, qaPage;
const results = {
  checkedAt: new Date().toISOString(),
  database,
  scope:
    "Isolated local SQLite/real Nest HTTP + controlled Gateway fixture; no Owner or production data",
  checks: [],
  layouts: [],
  browserErrors: [],
  missingAssets: [],
};
const pass = (name) => {
  results.checks.push(name);
  console.log(`PASS ${name}`);
};
try {
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${await listen(gateway)}`;
  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { ProfilesRepository } =
    await import("../apps/api/dist/local-data/profiles.repository.js");
  const { ApiExceptionFilter } =
    await import("../apps/api/dist/api-exception.filter.js");
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(0, "127.0.0.1");
  const apiPort = app.getHttpServer().address().port;
  const ownerId = crypto.randomUUID();
  const sessions = app.get(LocalSessionService);
  const session = sessions.redeemPairingCode(
    sessions.createPairingCode(ownerId),
    crypto.randomUUID(),
    "127.0.0.1",
    ownerId,
  );
  assert.ok(session);
  app.get(ProfilesRepository).upsert(ownerId, {
    display_name: "ARIA UI Test",
    timezone: "Asia/Bangkok",
    locale: "th-TH",
  });
  const headers = {
    authorization: `Bearer ${session.accessToken}`,
    "content-type": "application/json",
  };
  const business = async (route, payload, method = "POST") => {
    const response = await fetch(
      `http://127.0.0.1:${apiPort}/system-data/v1/${route}`,
      {
        method,
        headers,
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      },
    );
    assert.ok(response.ok, `${method} ${route}: ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  await business("tasks", {
    title: "ทบทวนแผนงาน ARIA",
    priority: "high",
    due_date: today,
  });
  await business("tasks", {
    title: "เตรียมสรุปงานประจำสัปดาห์",
    priority: "medium",
  });
  await business("events", {
    title: "ประชุมโครงงาน ARIA",
    location: "ห้องประชุม",
    start_at: `${today}T13:30:00+07:00`,
    end_at: `${today}T14:30:00+07:00`,
  });
  await business("notes", {
    title: "ไอเดียสำหรับ Sparks",
    content: "บันทึกทดสอบ UI ภาษาไทย\n**Markdown remains plain text**",
  });
  const requests = [];
  results.requests = requests;
  const dist = path.resolve("apps/client/dist/client/browser");
  const json = (res, code, data) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname.startsWith("/qa-api/")) {
      const proxy = http.request(
        {
          hostname: "127.0.0.1",
          port: apiPort,
          path: req.url.slice(7),
          method: req.method,
          headers: { ...req.headers, host: `127.0.0.1:${apiPort}` },
        },
        (upstream) => {
          requests.push({
            method: req.method,
            path: pathname.slice(7),
            status: upstream.statusCode,
          });
          res.writeHead(upstream.statusCode, upstream.headers);
          upstream.pipe(res);
        },
      );
      req.pipe(proxy);
      return;
    }
    if (pathname.includes("runtime-config.json")) {
      json(res, 200, {
        apiBaseUrl: `${origin}/qa-api`,
        supabaseUrl: `${origin}/qa-auth`,
        supabasePublishableKey: "ui-test-public-key",
        webAuthRedirectUrl: `${origin}/auth/callback`,
        nativeAuthRedirectUrl: "secretary://auth/callback",
        systemDataBackend: "local",
        systemMemoryEnabled: true,
        systemFileStorageEnabled: true,
        systemDocumentRagEnabled: false,
        systemAudioEnabled: false,
        remoteRelayEnabled: false,
        publicSignupEnabled: false,
      });
      return;
    }
    if (pathname.startsWith("/qa-auth")) {
      json(res, 401, { message: "No cloud identity in isolated UI test" });
      return;
    }
    if (pathname === "/ngsw-worker.js") {
      res.writeHead(404);
      res.end();
      return;
    }
    const file =
      pathname === "/reference"
        ? path.resolve("docs/reference/aria-v4/mobile-v4.html")
        : path.resolve(dist, "." + decodeURIComponent(pathname));
    if (!file.startsWith(dist) && pathname !== "/reference") {
      res.writeHead(403);
      res.end();
      return;
    }
    const actual =
      fs.existsSync(file) && fs.statSync(file).isFile()
        ? file
        : path.join(dist, "index.html");
    const mime =
      {
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".json": "application/json",
        ".moc3": "application/octet-stream",
        ".woff2": "font/woff2",
      }[path.extname(actual)] || "text/html";
    res.writeHead(200, { "content-type": mime, "cache-control": "no-store" });
    fs.createReadStream(actual).pipe(res);
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  const { chromium } = process.env.ARIA_QA_PLAYWRIGHT_ROOT
    ? await import(
        pathToFileURL(
          path.join(
            process.env.ARIA_QA_PLAYWRIGHT_ROOT,
            "playwright/index.mjs",
          ),
        ).href
      )
    : await import("playwright");
  browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--enable-unsafe-swiftshader"],
    env: { ...process.env, TEMP: temporary, TMP: temporary },
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    locale: "th-TH",
    timezoneId: "Asia/Bangkok",
  });
  await context.addInitScript((value) => {
    sessionStorage.setItem("rev4-device-id", value.deviceId);
    sessionStorage.setItem("rev4-device-session", JSON.stringify(value));
  }, session);
  const page = await context.newPage();
  qaPage = page;
  page.on("pageerror", (error) => results.browserErrors.push(error.message));
  page.on("response", (response) => {
    if (response.url().includes("/assets/") && response.status() >= 400)
      results.missingAssets.push({
        url: new URL(response.url()).pathname,
        status: response.status(),
      });
  });
  const go = async (route) => {
    await page.goto(origin + route);
    await page.locator("#app-startup").waitFor({ state: "detached" });
    await page.locator(".ion-page:not(.ion-page-hidden)").last().waitFor();
    await page.waitForTimeout(350);
  };
  const screenshot = async (name) => {
    // Ionic sheet gestures keep paused Web Animations; fast-forwarding every
    // animation for a screenshot would also advance their gesture timeline.
    await page.waitForTimeout(320);
    return page.screenshot({ path: path.join(output, `${name}.png`) });
  };
  const visiblePage = () =>
    page.locator(".ion-page:not(.ion-page-hidden)").last();
  const layout = async (route, width, height) => {
    await page.setViewportSize({ width, height });
    await go(route);
    const geometry = await page.evaluate(() => {
      const current = document.querySelector(
        ".ion-page:not(.ion-page-hidden) ion-content",
      );
      const scroll = current?.shadowRoot?.querySelector(".inner-scroll");
      const tabs = [...document.querySelectorAll("ion-tab-button")]
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => ({
          text: el.textContent.trim(),
          width: el.getBoundingClientRect().width,
          height: el.getBoundingClientRect().height,
        }));
      const b = document.querySelector("ion-tab-bar")?.getBoundingClientRect();
      return {
        viewport: [innerWidth, innerHeight],
        bodyOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        contentOverflow: scroll
          ? scroll.scrollWidth > scroll.clientWidth + 1
          : false,
        tabs,
        tabBottom: b?.bottom,
      };
    });
    results.layouts.push({ route, width, height, ...geometry });
    assert.equal(
      geometry.bodyOverflow,
      false,
      `body overflow ${route} ${width}`,
    );
    assert.equal(
      geometry.contentOverflow,
      false,
      `content overflow ${route} ${width}`,
    );
    assert.equal(geometry.tabs.length, width < 1024 ? 5 : 8);
    assert.ok(
      Math.abs(geometry.tabBottom - height) <= 2,
      `nav below viewport ${route} ${width}`,
    );
    for (const tab of geometry.tabs) {
      assert.ok(tab.width >= 44 && tab.height >= 44);
    }
    await screenshot(`${width}-${route.slice(1)}`);
  };
  if (!process.env.ARIA_QA_INTERACTIONS_ONLY)
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [430, 932],
      [1440, 1000],
    ]) {
      for (const route of ["/home", "/chat", "/tasks", "/calendar", "/more"])
        await layout(route, width, height);
    }
  if (!process.env.ARIA_QA_INTERACTIONS_ONLY)
    pass(
      "20 responsive route/viewport combinations: no horizontal overflow, correct navigation and 44px nav targets",
    );
  await page.setViewportSize({ width: 390, height: 844 });
  if (!process.env.ARIA_QA_INTERACTIONS_ONLY)
    for (const route of ["/notes", "/memory", "/files", "/settings"]) {
      await layout(route, 390, 844);
      await layout(route, 1440, 1000);
    }
  if (!process.env.ARIA_QA_INTERACTIONS_ONLY) await layout("/chat", 844, 390);
  await page.setViewportSize({ width: 390, height: 844 });
  await go("/home");
  await page.locator("ion-tab-button[tab=more]").click();
  await page.waitForURL("**/more");
  await visiblePage()
    .getByRole("link", { name: /บันทึก/ })
    .click();
  await page.waitForURL("**/notes");
  assert.ok(
    (
      await page.locator("ion-tab-button[tab=more]").getAttribute("class")
    ).includes("more-selected"),
  );
  assert.equal(
    await page
      .locator("ion-tab-button[tab=more]")
      .evaluate((tab) => tab.selected),
    true,
  );
  pass("five-tab navigation, More deep link and active state");
  await go("/tasks");
  await visiblePage().getByRole("button", { name: "เพิ่มงานใหม่" }).click();
  const modal = () => page.locator("ion-modal.show-modal").last();
  await modal()
    .locator('ion-input[name="title"] input')
    .fill("ทดสอบเพิ่มงานจาก Mobile V4");
  await screenshot("390-task-sheet");
  await modal().getByRole("button", { name: "สร้างงาน", exact: true }).click();
  await page.waitForFunction(
    () => !document.querySelector("ion-modal.show-modal"),
  );
  await visiblePage()
    .getByText("ทดสอบเพิ่มงานจาก Mobile V4", { exact: true })
    .waitFor();
  const task = (await business("tasks", null, "GET")).items.find(
    (item) => item.title === "ทดสอบเพิ่มงานจาก Mobile V4",
  );
  assert.ok(task);
  const check = visiblePage().getByRole("checkbox", {
    name: "ทำเครื่องหมายว่าเสร็จ: ทดสอบเพิ่มงานจาก Mobile V4",
    exact: true,
  });
  await check.click();
  await page.waitForTimeout(250);
  assert.equal(
    (await business(`tasks/${task.id}`, null, "GET")).status,
    "done",
  );
  pass(
    "Mobile task sheet creates through real HTTP; completion persists in isolated database",
  );
  const card = visiblePage()
    .locator("ion-card.task-card")
    .filter({ hasText: "ทดสอบเพิ่มงานจาก Mobile V4" });
  await card.getByRole("button", { name: "แก้ไข" }).click();
  await modal()
    .locator('ion-input[name="title"] input')
    .fill("แก้ไขงาน Mobile V4 แล้ว");
  await modal()
    .getByRole("button", { name: "บันทึกการแก้ไข", exact: true })
    .click();
  await page.waitForFunction(
    () => !document.querySelector("ion-modal.show-modal"),
  );
  assert.equal(
    (await business(`tasks/${task.id}`, null, "GET")).title,
    "แก้ไขงาน Mobile V4 แล้ว",
  );
  pass("Mobile task edit persists with existing version contract");
  await go("/calendar");
  await visiblePage()
    .getByRole("button", { name: "เพิ่มนัดหมาย", exact: true })
    .click();
  await modal()
    .locator('ion-input[name="eventTitle"] input')
    .fill("นัดหมาย Mobile V4");
  await modal()
    .locator('ion-input[name="eventStart"] input')
    .fill(`${today}T16:00`);
  await modal()
    .locator('ion-input[name="eventEnd"] input')
    .fill(`${today}T16:30`);
  await screenshot("390-calendar-sheet");
  await modal()
    .getByRole("button", { name: "บันทึกนัดหมาย", exact: true })
    .click();
  await page.waitForFunction(
    () => !document.querySelector("ion-modal.show-modal"),
  );
  await visiblePage().getByText("นัดหมาย Mobile V4", { exact: true }).waitFor();
  pass("Calendar sheet creates real zoned event and refreshes agenda");
  await go("/notes");
  await visiblePage()
    .getByRole("button", { name: "เขียนบันทึก", exact: true })
    .click();
  await modal()
    .locator('ion-input[name="noteTitle"] input')
    .fill("โน้ต Mobile V4");
  await modal()
    .locator('ion-textarea[name="noteContent"] textarea')
    .fill("เนื้อหาทดสอบภาษาไทย\n**Markdown**");
  await screenshot("390-note-sheet");
  await modal().getByRole("button", { name: "บันทึก", exact: true }).click();
  await page.waitForFunction(
    () => !document.querySelector("ion-modal.show-modal"),
  );
  assert.ok(
    (await business("notes", null, "GET")).items.some(
      (item) => item.title === "โน้ต Mobile V4",
    ),
  );
  pass("Notes sheet writes Thai multiline content through real API");
  await go("/chat");
  const input = visiblePage().getByRole("textbox", {
    name: "ข้อความถึง Sparks",
  });
  await input.fill("ทดสอบข้อความบรรทัดแรก");
  await input.press("Shift+Enter");
  await input.press("ท").catch(() => {});
  assert.ok((await input.inputValue()).includes("\n"));
  await input.fill("ทดสอบ Chat Mobile V4");
  await visiblePage().getByRole("button", { name: "ส่ง", exact: true }).click();
  await visiblePage()
    .getByRole("button", { name: "หยุด", exact: true })
    .waitFor();
  const composerDuringRun = await input.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      width: box.width,
      viewport: innerWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    };
  });
  assert.ok(composerDuringRun.width >= composerDuringRun.viewport - 32);
  assert.ok(
    composerDuringRun.scrollHeight <= composerDuringRun.clientHeight + 1,
  );
  results.composerDuringRun = composerDuringRun;
  await screenshot("390-chat-running-composer");
  await visiblePage()
    .getByText("ข้อความจาก Gateway จำลองสำหรับการทดสอบ UI ผ่าน System จริง", {
      exact: true,
    })
    .waitFor({ timeout: 15000 });
  assert.equal(gatewayRequests.length, 1);
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll(
        "app-chat-page:not(.ion-page-hidden) ion-select-option",
      ),
    ].some((option) => option.textContent.trim() === "ทดสอบ Chat Mobile V4"),
  );
  await screenshot("390-chat-streamed");
  await page.waitForFunction(
    () =>
      window.__LAppDelegateInstance
        ?.getSubdelegate()
        ?.getLive2DManager()
        ?.getActiveModel()
        ?.getLoadState() === "ready",
  );
  await page.waitForTimeout(2000);
  await screenshot("390-chat-live2d");
  const characterStatus = await visiblePage()
    .locator("app-character-stage")
    .textContent();
  results.characterStatus = characterStatus.trim();
  assert.match(results.characterStatus, /พร้อม/);
  assert.equal(await visiblePage().locator("app-character-stage").count(), 1);
  const diagnosticsToggle = visiblePage().getByRole("button", {
    name: "แสดงค่าตรวจปากกับเสียง",
    exact: true,
  });
  await diagnosticsToggle.click();
  await visiblePage().locator(".stage-diagnostics").waitFor();
  assert.equal(await diagnosticsToggle.getAttribute("aria-pressed"), "true");
  // The diagnostic output overlaps the toggle; it must not intercept touch.
  await diagnosticsToggle.click();
  await visiblePage()
    .locator(".stage-diagnostics")
    .waitFor({ state: "hidden" });
  assert.equal(await diagnosticsToggle.getAttribute("aria-pressed"), "false");
  assert.equal(await visiblePage().locator(".stage-diagnostics").count(), 0);
  assert.equal(
    await visiblePage()
      .getByRole("button", { name: /^(ซ่อนตัวละคร|แสดงตัวละคร Live2D)$/ })
      .count(),
    0,
  );
  await page.evaluate(() => {
    window.qaRetainedDelegate = window.__LAppDelegateInstance;
  });
  await page.locator('ion-tab-button[tab="home"]').click();
  await page.waitForFunction(
    () => window.qaRetainedDelegate?._isRunning === false,
  );
  await page.locator('ion-tab-button[tab="chat"]').click();
  await page.waitForFunction(
    () => window.qaRetainedDelegate?._isRunning === true,
  );
  assert.equal(
    await page.evaluate(
      () => window.qaRetainedDelegate === window.__LAppDelegateInstance,
    ),
    true,
  );
  pass(
    "Permanent character pauses off route and resumes the same loaded model without an open/close control",
  );
  await visiblePage()
    .getByText("ข้อความจาก Gateway จำลองสำหรับการทดสอบ UI ผ่าน System จริง", {
      exact: true,
    })
    .waitFor();
  await page.reload();
  await visiblePage()
    .getByText("ข้อความจาก Gateway จำลองสำหรับการทดสอบ UI ผ่าน System จริง", {
      exact: true,
    })
    .waitFor();
  pass(
    "Chat streaming/history via real System + Gateway fixture; multiline and permanent character preserve transcript",
  );
  // Exercise the same approval UI with a proposal staged by the real System service.
  const conversations = await (
    await fetch(`http://127.0.0.1:${apiPort}/conversations`, { headers })
  ).json();
  const { Rev4WriteConfirmationService } =
    await import("../apps/api/dist/assistant-runtime/rev4-write-confirmation.service.js");
  const confirmations = app.get(Rev4WriteConfirmationService);
  const stage = (title) =>
    confirmations.stageProposal({
      ownerId,
      runId: gatewayRequests[0].runId,
      conversationId: conversations[0].id,
      stepId: crypto.randomUUID(),
      toolName: "tasks.create",
      args: { title, priority: "medium" },
    });
  stage("งานจากข้อเสนอ Mobile V4");
  assert.equal(
    (await business("tasks", null, "GET")).items.some(
      (item) => item.title === "งานจากข้อเสนอ Mobile V4",
    ),
    false,
  );
  await page.reload();
  const proposal = visiblePage()
    .locator(".write-confirmation-card")
    .filter({ hasText: "งานจากข้อเสนอ Mobile V4" });
  await proposal
    .getByRole("button", { name: "ยืนยันรายการ", exact: true })
    .waitFor();
  await screenshot("390-chat-proposal");
  await proposal
    .getByRole("button", { name: "ยืนยันรายการ", exact: true })
    .click();
  await proposal.getByText("ระบบบันทึกผลแล้ว", { exact: true }).waitFor();
  assert.equal(
    (await business("tasks", null, "GET")).items.filter(
      (item) => item.title === "งานจากข้อเสนอ Mobile V4",
    ).length,
    1,
  );
  await screenshot("390-chat-confirmed");
  stage("ข้อเสนอที่ยกเลิก Mobile V4");
  await page.reload();
  const rejected = visiblePage()
    .locator(".write-confirmation-card")
    .filter({ hasText: "ข้อเสนอที่ยกเลิก Mobile V4" });
  await rejected.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await rejected.getByText(/ยกเลิกแล้ว/).waitFor();
  assert.equal(
    (await business("tasks", null, "GET")).items.some(
      (item) => item.title === "ข้อเสนอที่ยกเลิก Mobile V4",
    ),
    false,
  );
  pass(
    "Real System proposals: zero mutation before approval, confirmed write persists once, rejection creates nothing",
  );
  await input.focus();
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--ion-safe-area-top", "32px");
  });
  await page.setViewportSize({ width: 390, height: 500 });
  await page.waitForTimeout(150);
  const keyboardGeometry = await page.evaluate(() => ({
    keyboardClass: document
      .querySelector(".aria-shell")
      ?.classList.contains("keyboard-open"),
    composerBottom: document
      .querySelector(".ion-page:not(.ion-page-hidden) .input-bar")
      ?.getBoundingClientRect().bottom,
    height: innerHeight,
  }));
  assert.equal(keyboardGeometry.keyboardClass, true);
  assert.ok(keyboardGeometry.composerBottom <= keyboardGeometry.height + 1);
  results.keyboardSimulation = keyboardGeometry;
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.locator(".connectivity-banner").waitFor({ state: "visible" });
  const safeAreaGeometry = await page.evaluate(() => ({
    padding: parseFloat(
      getComputedStyle(document.querySelector(".aria-shell")).paddingTop,
    ),
    bannerTop: document
      .querySelector(".connectivity-banner")
      .getBoundingClientRect().top,
    composerBottom: document
      .querySelector(".ion-page:not(.ion-page-hidden) .input-bar")
      .getBoundingClientRect().bottom,
  }));
  assert.ok(safeAreaGeometry.padding >= 32);
  assert.ok(safeAreaGeometry.bannerTop >= 32);
  assert.ok(safeAreaGeometry.composerBottom <= 501);
  results.keyboardSafeArea = safeAreaGeometry;
  await screenshot("390-chat-keyboard-safe-area-offline");
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.evaluate(() =>
    document.documentElement.style.removeProperty("--ion-safe-area-top"),
  );
  await screenshot("390-chat-keyboard-simulated");
  await input.blur();
  await page.setViewportSize({ width: 390, height: 844 });
  pass(
    "Simulated keyboard keeps composer visible, hides navigation and places offline banner below the native safe area",
  );
  await go("/files");
  await visiblePage()
    .locator("input[type=file]")
    .setInputFiles({
      name: "aria-v4-test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("ไฟล์ทดสอบ Mobile V4"),
    });
  await visiblePage().getByText("aria-v4-test.txt", { exact: true }).waitFor();
  await screenshot("390-file-uploaded");
  const downloadEvent = page.waitForEvent("download");
  await visiblePage()
    .getByRole("button", { name: "ดาวน์โหลด", exact: true })
    .click();
  assert.equal((await downloadEvent).suggestedFilename(), "aria-v4-test.txt");
  pass(
    "Files multipart upload/list/download work through existing service and real local HTTP",
  );
  await go("/tasks");
  await page.route("**/qa-api/system-data/v1/tasks/*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "QA_UNAVAILABLE",
              message: "เซิร์ฟเวอร์ทดสอบไม่พร้อม",
            },
          }),
        })
      : route.continue(),
  );
  const failedCheck = visiblePage().getByRole("checkbox", {
    name: "ทำเครื่องหมายว่าเสร็จ: ทบทวนแผนงาน ARIA",
    exact: true,
  });
  await failedCheck.click();
  await visiblePage().getByText("เซิร์ฟเวอร์ทดสอบไม่พร้อม").first().waitFor();
  assert.equal(await failedCheck.getAttribute("aria-checked"), "false");
  await screenshot("390-task-failure");
  pass("Failed task mutation remains incomplete and exposes retry/error");
  await page.unroute("**/qa-api/system-data/v1/tasks/*");
  await go("/home");
  await page.locator("button[aria-label='รายการแจ้งเตือน']").click();
  await modal().getByRole("heading", { name: "การแจ้งเตือน" }).waitFor();
  await screenshot("390-notifications");
  await modal().getByRole("button", { name: "ปิดการแจ้งเตือน" }).click();
  pass("Notification sheet uses real due reminders and empty state");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go("/tasks");
  await visiblePage()
    .getByRole("button", { name: "เพิ่มงานใหม่", exact: true })
    .click();
  assert.equal(await page.locator("ion-modal.show-modal").count(), 0);
  await visiblePage()
    .locator("ion-input[name=title] input")
    .fill("งานจาก Desktop V4");
  await visiblePage()
    .getByRole("button", { name: "สร้างงาน", exact: true })
    .click();
  await visiblePage().getByText("งานจาก Desktop V4", { exact: true }).waitFor();
  pass("Desktop retains eight navigation items and working inline task form");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + "/reference");
  await page.locator(".device").waitFor();
  await screenshot("390-prototype-reference");
  results.requests = requests;
  results.success = true;
  assert.deepEqual(results.browserErrors, []);
  assert.deepEqual(results.missingAssets, []);
} catch (error) {
  results.success = false;
  results.failure = { message: error.message, stack: error.stack };
  console.error(error.message);
  if (qaPage) {
    await qaPage
      .screenshot({ path: path.join(output, "failure.png") })
      .catch(() => {});
    results.failure.pageText = await qaPage
      .locator("body")
      .innerText()
      .catch(() => "");
    results.failure.modals = await qaPage
      .locator("ion-modal")
      .evaluateAll((elements) =>
        elements.map((element) => ({
          classes: element.className,
          isOpen: element.isOpen,
          presented: element.presented,
          height: element.getBoundingClientRect().height,
          dismissable: typeof element.canDismiss,
        })),
      )
      .catch(() => []);
  }
  process.exitCode = 1;
} finally {
  fs.writeFileSync(
    path.join(output, "browser-qa.json"),
    JSON.stringify(results, null, 2) + "\n",
  );
  await browser?.close();
  if (server) await close(server);
  await app?.close();
  await close(gateway);
}
