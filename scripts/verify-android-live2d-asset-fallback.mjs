import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { CdpSession } from "../.cache/cdp-client.mjs";

const ADB = "E:\\AndroidSDK\\platform-tools\\adb.exe";

async function main() {
  console.log("1. Connecting to Android WebView CDP...");
  execSync(
    `"${ADB}" forward tcp:9222 localabstract:webview_devtools_remote_14563`,
  );

  const res = await fetch("http://127.0.0.1:9222/json");
  const targets = await res.json();
  const target = targets.find(
    (t) => t.url.includes("live2d") || t.type === "page",
  );
  if (!target)
    throw new Error(
      "Could not find Live2D target in Android WebView: " +
        JSON.stringify(targets),
    );

  console.log("   Connected to:", target.url);
  const cdp = new CdpSession(target.webSocketDebuggerUrl);
  await cdp.connect();

  console.log(
    "2. Checking baseline state on Android before fault injection...",
  );
  const baseline = await cdp.eval(`
    (() => {
      const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
      const items = Array.from(document.querySelectorAll(".diagnostics dl div")).map(d => ({
        label: d.querySelector("dt")?.innerText?.trim(),
        val: d.querySelector("dd")?.innerText?.trim()
      }));
      return {
        status: pill,
        items,
        canvasHidden: document.querySelector("canvas")?.hidden,
        hasFallback: !!document.querySelector(".stage-fallback")
      };
    })()
  `);
  console.log("   Baseline status:", JSON.stringify(baseline, null, 2));

  console.log(
    "3. Injecting asset failure (HTTP 404 for sparks.model3.json)...",
  );
  await cdp.eval(`
    (() => {
      window.__originalFetch = window.__originalFetch || window.fetch;
      window.fetch = async function(...args) {
        const url = String(args[0]);
        if (url.includes("sparks.model3.json")) {
          return new Response("Asset Not Found (Simulated 404)", {
            status: 404,
            statusText: "Not Found",
            headers: { "Content-Type": "text/plain" }
          });
        }
        return window.__originalFetch.apply(this, args);
      };
    })()
  `);

  console.log("4. Triggering route reload with asset failure active...");
  // Navigate back to Settings, then back to Live2D to trigger a fresh cold load with the failure
  await cdp.eval(`
    (() => {
      const backBtn = document.querySelector("ion-back-button button, ion-back-button");
      if (backBtn) backBtn.click();
      else window.history.back();
    })()
  `);
  await new Promise((r) => setTimeout(r, 2000));

  // Now click Live2D button in Settings
  await cdp.eval(`
    (() => {
      const btn = Array.from(document.querySelectorAll("ion-button")).find(b => b.innerText?.includes("LIVE2D") || b.innerText?.includes("Live2D"));
      if (btn) btn.click();
    })()
  `);
  await new Promise((r) => setTimeout(r, 3000));

  console.log("5. Checking Android fallback UI state...");
  let fallbackState = null;
  const startWait = Date.now();
  while (Date.now() - startWait < 15000) {
    fallbackState = await cdp.eval(`
      (() => {
        const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
        const fallback = document.querySelector(".stage-fallback");
        const fallbackText = fallback?.innerText?.trim();
        const failureNote = document.querySelector(".failure-note")?.innerText?.trim();
        const items = Array.from(document.querySelectorAll(".diagnostics dl div")).map(d => ({
          label: d.querySelector("dt")?.innerText?.trim(),
          val: d.querySelector("dd")?.innerText?.trim()
        }));
        return {
          status: pill,
          hasFallback: !!fallback,
          fallbackText,
          failureNote,
          items
        };
      })()
    `);
    if (
      fallbackState?.hasFallback &&
      fallbackState?.status === "ใช้ static fallback"
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  console.log(
    "   Fallback state detected:",
    JSON.stringify(fallbackState, null, 2),
  );
  if (!fallbackState?.hasFallback) {
    throw new Error(
      "Fallback UI was not displayed on Android: " +
        JSON.stringify(fallbackState),
    );
  }

  console.log(
    "6. Capturing Android Asset-Failure Fallback Screenshot via ADB...",
  );
  const fallbackPngPath = path.resolve(
    "docs/evidence/P05/android-live2d-asset-fallback.png",
  );
  execSync(`"${ADB}" shell screencap -p /sdcard/fallback.png`);
  execSync(`"${ADB}" pull /sdcard/fallback.png "${fallbackPngPath}"`);

  const fallbackStat = fs.statSync(fallbackPngPath);
  const fallbackBuffer = fs.readFileSync(fallbackPngPath);
  const fallbackSha = crypto
    .createHash("sha256")
    .update(fallbackBuffer)
    .digest("hex");
  console.log(`   Saved fallback screenshot: ${fallbackPngPath}`);
  console.log(`   Size: ${fallbackStat.size} bytes, SHA-256: ${fallbackSha}`);

  console.log(
    "7. Restoring original fetch and recovering Live2D on Android...",
  );
  await cdp.eval(`
    (() => {
      if (window.__originalFetch) {
        window.fetch = window.__originalFetch;
        delete window.__originalFetch;
      }
    })()
  `);

  // Navigate back to Settings then re-enter Live2D with restored assets
  await cdp.eval(`
    (() => {
      const backBtn = document.querySelector("ion-back-button button, ion-back-button");
      if (backBtn) backBtn.click();
      else window.history.back();
    })()
  `);
  await new Promise((r) => setTimeout(r, 2000));

  await cdp.eval(`
    (() => {
      const btn = Array.from(document.querySelectorAll("ion-button")).find(b => b.innerText?.includes("LIVE2D") || b.innerText?.includes("Live2D"));
      if (btn) btn.click();
    })()
  `);

  console.log("8. Waiting for model to recover and return to ready state...");
  let recoveredState = null;
  const startRecov = Date.now();
  while (Date.now() - startRecov < 35000) {
    recoveredState = await cdp.eval(`
      (() => {
        const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
        const items = Array.from(document.querySelectorAll(".diagnostics dl div")).map(d => ({
          label: d.querySelector("dt")?.innerText?.trim(),
          val: d.querySelector("dd")?.innerText?.trim()
        }));
        return {
          status: pill,
          items,
          hasFallback: !!document.querySelector(".stage-fallback")
        };
      })()
    `);
    if (recoveredState?.status === "พร้อมแสดงผล") {
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  console.log("   Recovered state:", JSON.stringify(recoveredState, null, 2));
  if (recoveredState?.status !== "พร้อมแสดงผล") {
    throw new Error(
      "Model failed to recover after asset restoration: " +
        JSON.stringify(recoveredState),
    );
  }

  console.log("9. Capturing Android post-recovery screenshot...");
  const recoveryPngPath = path.resolve(
    "docs/evidence/P05/android-live2d-recovered.png",
  );
  execSync(`"${ADB}" shell screencap -p /sdcard/recovery.png`);
  execSync(`"${ADB}" pull /sdcard/recovery.png "${recoveryPngPath}"`);
  const recovSha = crypto
    .createHash("sha256")
    .update(fs.readFileSync(recoveryPngPath))
    .digest("hex");

  console.log(
    "\n=================== ANDROID FALLBACK VERIFICATION SUMMARY ===================",
  );
  console.log(
    JSON.stringify(
      {
        fallbackEvidence: {
          path: "docs/evidence/P05/android-live2d-asset-fallback.png",
          size: fallbackStat.size,
          sha256: fallbackSha,
          statusPill: fallbackState.status,
          fallbackText: fallbackState.fallbackText,
          failureNote: fallbackState.failureNote,
        },
        recoveryEvidence: {
          path: "docs/evidence/P05/android-live2d-recovered.png",
          sha256: recovSha,
          statusPill: recoveredState.status,
          diagnostics: recoveredState.items,
        },
      },
      null,
      2,
    ),
  );

  cdp.close();
}

main().catch((err) => {
  console.error("FATAL ERROR:", err);
  process.exit(1);
});
