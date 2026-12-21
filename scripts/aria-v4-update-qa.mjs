// Exercise actual Angular Service Worker version transitions on an isolated origin.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const output = path.resolve("docs/evidence/UI-V4/20261019/emulator");
const temporary = path.resolve(".cache/aria-v4-emulator-20261019");
const dist = path.resolve("apps/client/dist/client/browser");
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(temporary, { recursive: true });
process.env.TEMP = temporary;
process.env.TMP = temporary;
const originalIndex = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const originalManifest = JSON.parse(
  fs.readFileSync(path.join(dist, "ngsw.json"), "utf8"),
);
const sha1 = (value) => crypto.createHash("sha1").update(value).digest("hex");
let version = "A";
const config = () =>
  JSON.stringify({
    apiBaseUrl: `${origin}/qa-api`,
    supabaseUrl: `${origin}/qa-auth`,
    supabasePublishableKey: "ui-update-test-public-key",
    webAuthRedirectUrl: `${origin}/auth/callback`,
    nativeAuthRedirectUrl: "secretary://auth/callback",
    systemDataBackend: "local",
    systemMemoryEnabled: false,
    systemFileStorageEnabled: false,
    systemDocumentRagEnabled: false,
    systemAudioEnabled: false,
    remoteRelayEnabled: false,
    publicSignupEnabled: false,
  });
const index = () =>
  originalIndex.replace(
    /<title>[^<]*<\/title>/,
    `<title>ARIA update QA ${version}</title>`,
  );
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const pathname = decodeURIComponent(url.pathname);
  response.setHeader("cache-control", "no-store");
  if (pathname === "/ngsw.json") {
    const manifest = structuredClone(originalManifest);
    manifest.appData = { qaVersion: version };
    manifest.hashTable["/index.html"] = sha1(index());
    manifest.hashTable["/assets/runtime-config.json"] = sha1(config());
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(manifest));
    return;
  }
  if (pathname === "/assets/runtime-config.json") {
    response.setHeader("content-type", "application/json");
    response.end(config());
    return;
  }
  if (pathname.startsWith("/qa-")) {
    response.writeHead(401, { "content-type": "application/json" });
    response.end('{"message":"No session in update QA"}');
    return;
  }
  const filename = path.resolve(dist, "." + pathname);
  if (!filename.startsWith(dist + path.sep) && filename !== dist) {
    response.writeHead(403).end();
    return;
  }
  if (
    !fs.existsSync(filename) ||
    !fs.statSync(filename).isFile() ||
    pathname === "/index.html"
  ) {
    response.setHeader("content-type", "text/html");
    response.end(index());
    return;
  }
  const type =
    {
      ".js": "text/javascript",
      ".json": "application/json",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".woff2": "font/woff2",
    }[path.extname(filename)] || "application/octet-stream";
  response.setHeader("content-type", type);
  fs.createReadStream(filename).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import(
  pathToFileURL(
    path.join(process.env.ARIA_QA_PLAYWRIGHT_ROOT, "playwright/index.mjs"),
  ).href
);
let browser, page;
const results = {
  checkedAt: new Date().toISOString(),
  scope:
    "Actual Angular Service Worker on isolated loopback; no Owner session or production writes",
  checks: [],
  errors: [],
};
try {
  browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    env: { ...process.env, TEMP: temporary, TMP: temporary },
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  page = await context.newPage();
  await page.addInitScript(() => {
    window.updateQaEvents = [];
    navigator.serviceWorker.addEventListener("message", (event) => {
      window.updateQaEvents.push(event.data?.type);
    });
  });
  page.on("pageerror", (error) => results.errors.push(error.message));
  await page.goto(origin + "/login");
  await page.locator("input[type=email]").waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 60_000,
  });
  await page.waitForFunction(
    async () => {
      const state = await (await fetch("/ngsw/state")).text();
      return (
        state.includes("Driver state: NORMAL") && state.includes("=== Version")
      );
    },
    null,
    { timeout: 60_000 },
  );
  await page.reload();
  await page.locator("input[type=email]").waitFor();
  await page.waitForFunction(
    () => window.updateQaEvents.includes("NO_NEW_VERSION_DETECTED"),
    null,
    { timeout: 60_000 },
  );
  await page.locator("input[type=email]").fill("draft@example.test");
  await page.evaluate(() =>
    sessionStorage.setItem("update-qa-sentinel", "retained"),
  );
  version = "B";
  // Visibility is a real application update trigger; update events are not mocked.
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await page
    .locator(".update-notice")
    .waitFor({ state: "visible", timeout: 60_000 });
  assert.equal(await page.title(), "ARIA update QA A");
  assert.equal(
    await page.locator("input[type=email]").inputValue(),
    "draft@example.test",
  );
  await page.screenshot({
    path: path.join(output, "pwa-update-available.png"),
  });
  results.checks.push(
    "Real manifest A→B produces an update notice without reloading or clearing input",
  );
  await page.getByRole("button", { name: "ไว้ภายหลัง", exact: true }).click();
  await page.locator(".update-notice").waitFor({ state: "detached" });
  assert.equal(await page.title(), "ARIA update QA A");
  assert.equal(
    await page.locator("input[type=email]").inputValue(),
    "draft@example.test",
  );
  results.checks.push(
    "Deferring an update preserves the active document and draft",
  );
  version = "C";
  const second = await context.newPage();
  await second.goto(origin + "/login");
  await page
    .locator(".update-notice")
    .waitFor({ state: "visible", timeout: 60_000 });
  await page.getByRole("button", { name: "อัปเดตตอนนี้", exact: true }).click();
  await page.waitForFunction(() => document.title === "ARIA update QA C");
  await page.locator("input[type=email]").waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("update-qa-sentinel")),
    "retained",
  );
  results.checks.push(
    "A later version is offered after deferral; explicit update loads the newest shell and preserves sessionStorage",
  );
  await context.setOffline(true);
  await page.reload();
  await page.locator("input[type=email]").waitFor();
  assert.equal(await page.title(), "ARIA update QA C");
  results.checks.push(
    "Cached public shell still starts offline after update; no authenticated offline claim",
  );
  assert.deepEqual(results.errors, []);
  results.success = true;
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.success = false;
  results.failure = error.message;
  if (page) {
    results.workerState = await page
      .evaluate(async () => ({
        events: window.updateQaEvents,
        state: await (await fetch("/ngsw/state")).text(),
      }))
      .catch(() => null);
    await page
      .screenshot({ path: path.join(output, "pwa-update-failure.png") })
      .catch(() => {});
  }
  throw error;
} finally {
  fs.writeFileSync(
    path.join(output, "pwa-update-qa.json"),
    JSON.stringify(results, null, 2) + "\n",
  );
  await browser?.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
