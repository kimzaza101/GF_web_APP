import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { CdpSession } from "../.cache/cdp-client.mjs";

const SUPABASE_URL = "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";
const CLIENT_URL = "http://127.0.0.1:4200";

const supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function getOrCreateTestUser() {
  const email = `web_verify_${Date.now()}@example.test`;
  const password = "StrongPassword123!@#";
  const displayName = "Web Verification User";

  const { error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (signUpError) throw signUpError;

  // Verify via Mailpit
  await new Promise((r) => setTimeout(r, 1000));
  const messagesResponse = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const messages = await messagesResponse.json();
  const message = messages.messages.find((item) =>
    item.To.some((recipient) => recipient.Address === email),
  );
  if (!message) throw new Error(`No confirmation email found for ${email}`);

  const detailResponse = await fetch(
    `${MAILPIT_URL}/api/v1/message/${message.ID}`,
  );
  const detail = await detailResponse.json();
  const link = (detail.Text || detail.HTML || "").match(
    /https?:\/\/[^\s"']+/u,
  )?.[0];
  if (!link) throw new Error("No link in confirmation email");

  const parsedLink = new URL(link);
  const tokenHash = parsedLink.searchParams.get("token_hash");
  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: parsedLink.searchParams.get("type") ?? "signup",
    });
    if (error) throw error;
  } else {
    await fetch(link, { redirect: "manual" });
  }

  const { data: signInData, error: signInError } =
    await supabase.auth.signInWithPassword({
      email,
      password,
    });
  if (signInError) throw signInError;

  return { email, password, session: signInData.session };
}

async function main() {
  console.log("1. Creating / authenticating test user...");
  const authInfo = await getOrCreateTestUser();
  console.log("   Authenticated user:", authInfo.email);

  const chromePath =
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const userDataDir = path.resolve(".cache/chrome-web-evidence-data");
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  console.log("2. Launching Chrome with WebGL enabled...");
  const browser = spawn(
    chromePath,
    [
      "--headless=new",
      "--remote-debugging-port=9223",
      `--user-data-dir=${userDataDir}`,
      "--use-gl=angle",
      "--use-angle=default",
      "--enable-webgl",
      "--enable-webgl2",
      "--window-size=1280,960",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  await new Promise((r) => setTimeout(r, 2000));

  try {
    const res = await fetch("http://127.0.0.1:9223/json");
    const targets = await res.json();
    const pageTarget = targets.find((t) => t.type === "page");
    if (!pageTarget) throw new Error("No Chrome page target found");

    const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const consoleLogs = [];
    cdp.on("Runtime.consoleAPICalled", (params) => {
      const text = params.args
        ?.map((a) => a.value ?? a.description ?? "")
        .join(" ");
      consoleLogs.push({ type: params.type, text });
      if (params.type === "error") {
        console.warn("   [BROWSER ERROR]", text);
      }
    });

    console.log("3. Navigating to app login page...");
    await cdp.send("Page.navigate", {
      url: `${CLIENT_URL}/login?returnUrl=%2Fdebug%2Flive2d`,
    });
    await new Promise((r) => setTimeout(r, 2000));

    // Inject Supabase session with the exact storage key used by Supabase JS for 127.0.0.1
    const sessionJson = JSON.stringify(authInfo.session);
    await cdp.eval(`
      localStorage.setItem("sb-127-auth-token", ${JSON.stringify(sessionJson)});
      localStorage.setItem("sb-127.0.0.1-auth-token", ${JSON.stringify(sessionJson)});
      localStorage.setItem("sb-localhost-auth-token", ${JSON.stringify(sessionJson)});
    `);

    // Perform actual login form fill and submit
    console.log("   Submitting login form for authenticated session...");
    await cdp.eval(`
      (async () => {
        const emailEl = document.querySelector('ion-input[name="email"] input') || document.querySelector('input[type="email"]');
        const passEl = document.querySelector('ion-input[name="password"] input') || document.querySelector('input[type="password"]');
        if (emailEl && passEl) {
          emailEl.value = ${JSON.stringify(authInfo.email)};
          emailEl.dispatchEvent(new Event("input", { bubbles: true }));
          emailEl.dispatchEvent(new Event("change", { bubbles: true }));
          passEl.value = ${JSON.stringify(authInfo.password)};
          passEl.dispatchEvent(new Event("input", { bubbles: true }));
          passEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const submitBtn = Array.from(document.querySelectorAll("ion-button")).find(b => b.innerText?.includes("เข้าสู่ระบบ"));
        if (submitBtn) {
          submitBtn.click();
        } else {
          document.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true }));
        }
      })()
    `);
    await new Promise((r) => setTimeout(r, 2500));

    console.log("4. Navigating to authenticated /debug/live2d route...");
    await cdp.send("Page.navigate", { url: `${CLIENT_URL}/debug/live2d` });

    console.log("5. Waiting for Live2D model to reach ready state...");
    let isReady = false;
    let statusReadout = null;
    const startWait = Date.now();
    while (Date.now() - startWait < 30000) {
      statusReadout = await cdp.eval(`
        (() => {
          const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
          const items = Array.from(document.querySelectorAll(".diagnostics dl div")).map(d => ({
            label: d.querySelector("dt")?.innerText?.trim(),
            val: d.querySelector("dd")?.innerText?.trim()
          }));
          return {
            url: window.location.href,
            status: pill,
            items,
            hasCanvas: !!document.querySelector("canvas"),
            lastAction: document.querySelector(".last-action")?.innerText?.trim() || ""
          };
        })()
      `);
      if (statusReadout?.status === "พร้อมแสดงผล") {
        isReady = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!isReady) {
      throw new Error(
        "Live2D route did not reach ready state in 30s: " +
          JSON.stringify(statusReadout),
      );
    }
    console.log(
      "   Model is READY! Diagnostics:",
      JSON.stringify(statusReadout.items, null, 2),
    );

    console.log(
      "6. Interacting with controls (playing motion & expression)...",
    );
    await cdp.eval(`
      (() => {
        const motionSelect = document.querySelector("#motion-choice");
        if (motionSelect) {
          motionSelect.value = "HappyBounce";
          motionSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const playBtn = Array.from(document.querySelectorAll(".control-block ion-button"))
          .find(b => b.innerText?.includes("เล่น motion"));
        if (playBtn) playBtn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 1200));

    await cdp.eval(`
      (() => {
        const expSelect = document.querySelector("#expression-choice");
        if (expSelect) {
          expSelect.value = "03_angry";
          expSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const applyBtn = Array.from(document.querySelectorAll(".expression-block ion-button"))
          .find(b => b.innerText?.includes("ใช้ expression"));
        if (applyBtn) applyBtn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 1200));

    const postActionState = await cdp.eval(`
      document.querySelector(".last-action")?.innerText?.trim()
    `);
    console.log("   Last action confirmed:", postActionState);

    console.log("7. Capturing Web Authenticated Route Screenshot...");
    const screenshotRes = await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    const screenshotBuffer = Buffer.from(screenshotRes.data, "base64");
    const targetScreenshotPath = path.resolve(
      "docs/evidence/P05/web-live2d-debug.png",
    );
    fs.writeFileSync(targetScreenshotPath, screenshotBuffer);

    const screenshotSha256 = crypto
      .createHash("sha256")
      .update(screenshotBuffer)
      .digest("hex");
    console.log(`   Saved screenshot: ${targetScreenshotPath}`);
    console.log(
      `   Size: ${screenshotBuffer.length} bytes, SHA-256: ${screenshotSha256}`,
    );

    console.log("8. Verifying WebGL Resource Release on route exit...");
    // Check initial active runtime state
    const beforeRelease = await cdp.eval(`
      (() => {
        const canvas = document.querySelector("canvas");
        const gl = canvas?.getContext("webgl2");
        return {
          url: window.location.href,
          hasCanvas: !!canvas,
          canvasWidth: canvas?.width,
          canvasHeight: canvas?.height,
          glContextActive: !!gl && !gl.isContextLost()
        };
      })()
    `);
    console.log("   Active state before exit:", beforeRelease);

    // Navigate to /settings
    console.log("   Navigating away from /debug/live2d to /settings...");
    await cdp.send("Page.navigate", { url: `${CLIENT_URL}/settings` });
    await new Promise((r) => setTimeout(r, 2000));

    // Inspect that the Live2D canvas is unmounted and route changed
    const afterExit = await cdp.eval(`
      (() => {
        const live2dPage = document.querySelector("app-live2d-debug-page");
        const canvas = document.querySelector("app-live2d-debug-page canvas");
        const title = document.querySelector("ion-title")?.innerText?.trim();
        return {
          currentUrl: window.location.href,
          pageTitle: title,
          hasLive2DPage: !!live2dPage,
          hasLive2DCanvas: !!canvas
        };
      })()
    `);
    console.log("   State after exiting route:", afterExit);

    console.log("9. Verifying WebGL Re-entry by returning to /debug/live2d...");
    await cdp.send("Page.navigate", { url: `${CLIENT_URL}/debug/live2d` });

    let reEntryReady = false;
    let reEntryReadout = null;
    const reEntryStart = Date.now();
    while (Date.now() - reEntryStart < 30000) {
      reEntryReadout = await cdp.eval(`
        (() => {
          const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
          const items = Array.from(document.querySelectorAll(".diagnostics dl div")).map(d => ({
            label: d.querySelector("dt")?.innerText?.trim(),
            val: d.querySelector("dd")?.innerText?.trim()
          }));
          return {
            status: pill,
            items,
            hasCanvas: !!document.querySelector("canvas")
          };
        })()
      `);
      if (reEntryReadout?.status === "พร้อมแสดงผล") {
        reEntryReady = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!reEntryReady) {
      throw new Error(
        "Live2D re-entry failed: " + JSON.stringify(reEntryReadout),
      );
    }
    console.log(
      "   Re-entry SUCCESS! Model returned to READY state:",
      JSON.stringify(reEntryReadout.items, null, 2),
    );

    const finalReport = {
      user: authInfo.email,
      screenshot: {
        path: "docs/evidence/P05/web-live2d-debug.png",
        size: screenshotBuffer.length,
        sha256: screenshotSha256,
      },
      diagnosticsFirstEntry: statusReadout.items,
      diagnosticsReEntry: reEntryReadout.items,
      consoleErrors: consoleLogs.filter((l) => l.type === "error"),
    };

    console.log(
      "\n=================== WEB VERIFICATION SUMMARY ===================",
    );
    console.log(JSON.stringify(finalReport, null, 2));

    cdp.close();
  } finally {
    browser.kill();
  }
}

main().catch((err) => {
  console.error("FATAL ERROR:", err);
  process.exit(1);
});
