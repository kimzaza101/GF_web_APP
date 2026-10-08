import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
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
  const email = `lipsync_test_${Date.now()}@example.test`;
  const password = "StrongPassword123!@#";
  const displayName = "LipSync Test User";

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
  console.log("=== LIVE2D LIP-SYNC INTEGRATION TEST ===");
  console.log("1. Authenticating test user...");
  const authInfo = await getOrCreateTestUser();
  console.log("   User:", authInfo.email);

  const chromePath =
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const userDataDir = path.resolve(".cache/chrome-lipsync-data");
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  console.log("2. Launching headless Chrome with WebGL enabled...");
  const browser = spawn(
    chromePath,
    [
      "--headless=new",
      "--remote-debugging-port=9224",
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
    const res = await fetch("http://127.0.0.1:9224/json");
    const targets = await res.json();
    const pageTarget = targets.find((t) => t.type === "page");
    if (!pageTarget) throw new Error("No Chrome page target found");

    const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    cdp.on("Runtime.consoleAPICalled", (params) => {
      const text = params.args
        ?.map((a) => a.value ?? a.description ?? "")
        .join(" ");
      if (params.type === "error") {
        console.warn("   [BROWSER ERROR]", text);
      }
    });

    console.log("3. Navigating to login page...");
    await cdp.send("Page.navigate", {
      url: `${CLIENT_URL}/login?returnUrl=%2Fdebug%2Flive2d`,
    });
    await new Promise((r) => setTimeout(r, 2000));

    // Inject session into storage
    const sessionJson = JSON.stringify(authInfo.session);
    await cdp.eval(`
      localStorage.setItem("sb-127-auth-token", ${JSON.stringify(sessionJson)});
      localStorage.setItem("sb-127.0.0.1-auth-token", ${JSON.stringify(sessionJson)});
      localStorage.setItem("sb-localhost-auth-token", ${JSON.stringify(sessionJson)});
    `);

    // Submit credentials
    console.log("   Submitting credentials...");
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

    console.log("4. Navigating to /debug/live2d...");
    await cdp.send("Page.navigate", { url: `${CLIENT_URL}/debug/live2d` });

    console.log("5. Waiting for Live2D model to reach ready state...");
    let isReady = false;
    let statusReadout = null;
    const startWait = Date.now();
    while (Date.now() - startWait < 30000) {
      statusReadout = await cdp.eval(`
        (() => {
          const pill = document.querySelector(".runtime-pill")?.innerText?.trim();
          const lipSyncBlock = !!document.querySelector(".lipsync-block");
          const lipSyncSlider = !!document.querySelector("#lipsync-range");
          return {
            status: pill,
            hasLipSyncBlock: lipSyncBlock,
            hasLipSyncSlider: lipSyncSlider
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
        "Model did not reach ready state: " + JSON.stringify(statusReadout),
      );
    }
    console.log(
      "   Model is READY! Lip-sync UI present:",
      statusReadout.hasLipSyncBlock,
    );

    // 6. Test Model Parameter inspection helper
    console.log("6. Inspecting Cubism Model LipSync setup in WebGL runtime...");
    const modelInfo = await cdp.eval(`
      (() => {
        const app = window.LAppDelegate ? window.LAppDelegate.getInstance() : window.__LAppDelegateInstance;
        const sub = app ? app.getSubdelegate(0) : null;
        const manager = sub ? sub.getLive2DManager() : null;
        const model = manager ? manager.getActiveModel() : null;
        if (!model) return { error: "No active model found via getSubdelegate(0).getLive2DManager().getActiveModel()" };

        const cubismModel = model._model;
        const lipSyncIds = model._lipSyncIds
          ? model._lipSyncIds.map((id) => (id?.getString ? id.getString() : String(id)))
          : [];
        const isSpeaking = model.isSpeaking();
        const currentLipSyncVal = model.getLipSyncValue();

        let paramMouthOpenIndex = -1;
        let paramMouthOpenVal = null;
        if (cubismModel) {
          const count = cubismModel.getParameterCount();
          for (let i = 0; i < count; i++) {
            const id = cubismModel.getParameterId(i)?.getString();
            if (id === "ParamMouthOpenY") {
              paramMouthOpenIndex = i;
              paramMouthOpenVal = cubismModel.getParameterValueByIndex(i);
              break;
            }
          }
        }

        return {
          modelLoaded: true,
          lipSyncIds,
          isSpeaking,
          currentLipSyncVal,
          paramMouthOpenIndex,
          paramMouthOpenVal
        };
      })()
    `);

    console.log(
      "   Cubism Model LipSync Info:",
      JSON.stringify(modelInfo, null, 2),
    );
    if (modelInfo.error) {
      throw new Error(`Failed model inspection: ${modelInfo.error}`);
    }
    if (modelInfo.paramMouthOpenIndex === -1) {
      throw new Error(
        "ParamMouthOpenY parameter not found in Live2D Sparks model!",
      );
    }
    console.log(
      `   ParamMouthOpenY parameter found at index ${modelInfo.paramMouthOpenIndex}`,
    );
    console.log(
      `   Configured LipSync IDs in runtime: ${JSON.stringify(modelInfo.lipSyncIds)}`,
    );

    // Helper to sample mouth open value
    const inspectMouth = async () => {
      return await cdp.eval(`
        (() => {
          const app = window.LAppDelegate ? window.LAppDelegate.getInstance() : window.__LAppDelegateInstance;
          const ctrl = window.__characterController;
          const model = app ? app.getSubdelegate(0)?.getLive2DManager()?.getActiveModel() : null;
          let rawVal = -1;
          if (model && model._model) {
            const count = model._model.getParameterCount();
            for (let i = 0; i < count; i++) {
              if (model._model.getParameterId(i)?.getString() === "ParamMouthOpenY") {
                rawVal = model._model.getParameterValueByIndex(i);
                break;
              }
            }
          }
          const textReadout = document.querySelector(".lipsync-readout strong")?.innerText?.trim();
          return {
            rawParamMouthOpenY: rawVal,
            modelMouthOpen: model ? model.getMouthOpenValue() : -1,
            storedLipSyncValue: model ? model.getLipSyncValue() : -1,
            controllerMouthOpen: ctrl ? ctrl.getMouthOpenValue() : -1,
            uiReadout: textReadout
          };
        })()
      `);
    };

    // 7. Test setting LipSync to 0.5 via Slider
    console.log("7. Testing Lip-Sync Slider -> 0.5 (50% mouth open)...");
    await cdp.eval(`
      (() => {
        const slider = document.querySelector("#lipsync-range");
        slider.value = "0.5";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      })()
    `);

    // Give 250ms for requestAnimationFrame render loop to execute _model.update()
    await new Promise((r) => setTimeout(r, 250));

    const checkHalf = await inspectMouth();
    console.log("   Result at 0.5:", JSON.stringify(checkHalf));
    if (Math.abs(checkHalf.rawParamMouthOpenY - 0.5) > 0.05) {
      throw new Error(
        `Expected ParamMouthOpenY ~0.5, got ${checkHalf.rawParamMouthOpenY}`,
      );
    }

    // 8. Test Preset 1.0 (Full mouth open)
    console.log("8. Testing Preset 1.0 (100% mouth open)...");
    await cdp.eval(`
      (() => {
        const buttons = Array.from(document.querySelectorAll(".lipsync-block .preset-row ion-button"));
        const btnFull = buttons.find(b => b.innerText?.includes("เต็ม") || b.innerText?.includes("1.0"));
        if (btnFull) btnFull.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 250));

    const checkFull = await inspectMouth();
    console.log("   Result at 1.0:", JSON.stringify(checkFull));
    if (Math.abs(checkFull.rawParamMouthOpenY - 1.0) > 0.05) {
      throw new Error(
        `Expected ParamMouthOpenY ~1.0, got ${checkFull.rawParamMouthOpenY}`,
      );
    }

    // Capture screenshot of mouth open 1.0
    const shotOpen = await cdp.send("Page.captureScreenshot", {
      format: "png",
    });
    const evidenceDir = path.resolve("test-evidence");
    if (!fs.existsSync(evidenceDir))
      fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(
      path.join(evidenceDir, "live2d-lipsync-open.png"),
      Buffer.from(shotOpen.data, "base64"),
    );
    console.log("   Saved screenshot: test-evidence/live2d-lipsync-open.png");

    // 9. Test Preset 0.0 (Close mouth)
    console.log("9. Testing Preset 0.0 (Closed mouth)...");
    await cdp.eval(`
      (() => {
        const buttons = Array.from(document.querySelectorAll(".lipsync-block .preset-row ion-button"));
        const btnClose = buttons.find(b => b.innerText?.includes("ปิด") || b.innerText?.includes("0.0"));
        if (btnClose) btnClose.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 250));

    const checkZero = await inspectMouth();
    console.log("   Result at 0.0:", JSON.stringify(checkZero));
    if (checkZero.rawParamMouthOpenY > 0.05) {
      throw new Error(
        `Expected ParamMouthOpenY ~0.0, got ${checkZero.rawParamMouthOpenY}`,
      );
    }

    // 10. Test Speech Simulation (Oscillating Sine Wave)
    console.log("10. Testing Speech Simulation (Oscillating Sine wave)...");
    await cdp.eval(`
      (() => {
        const simBtn = Array.from(document.querySelectorAll(".lipsync-block ion-button"))
          .find(b => b.innerText?.includes("จำลองพูด"));
        if (simBtn) simBtn.click();
      })()
    `);

    // Sample across multiple intervals
    const samples = [];
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const s = await inspectMouth();
      samples.push({
        t: i,
        mouth: s.rawParamMouthOpenY,
        stored: s.storedLipSyncValue,
      });
    }
    console.log(
      "   Sine wave samples during speech simulation:",
      JSON.stringify(samples),
    );

    // Verify dynamic variation occurred
    const maxVal = Math.max(...samples.map((s) => s.mouth));
    const minVal = Math.min(...samples.map((s) => s.mouth));
    if (maxVal <= 0.05 || maxVal === minVal) {
      throw new Error(
        `Simulation did not produce oscillating mouth movement. min: ${minVal}, max: ${maxVal}`,
      );
    }
    console.log(
      `   Speech simulation verified! Mouth dynamically moved between ${minVal.toFixed(2)} and ${maxVal.toFixed(2)}.`,
    );

    // Stop simulation
    console.log("11. Stopping speech simulation...");
    await cdp.eval(`
      (() => {
        const simBtn = Array.from(document.querySelectorAll(".lipsync-block ion-button"))
          .find(b => b.innerText?.includes("หยุดจำลองพูด"));
        if (simBtn) simBtn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 250));

    const finalCheck = await inspectMouth();
    console.log("   Final check after stop:", JSON.stringify(finalCheck));
    if (finalCheck.rawParamMouthOpenY > 0.05) {
      throw new Error(
        `Speech simulation did not cleanly reset mouth state: ${JSON.stringify(finalCheck)}`,
      );
    }

    console.log("\n>>> ALL LIVE2D LIP-SYNC TESTS PASSED SUCCESSFULLY! <<<");
  } finally {
    browser.kill();
  }
}

main().catch((err) => {
  console.error("FATAL ERROR in test-live2d-lipsync:", err);
  process.exitCode = 1;
});
