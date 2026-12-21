import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const sourcePath = path.resolve("apps/client/src/app/pages/login.page.ts");
const sourceUrl = pathToFileURL(sourcePath).href;
const injectionKey = Symbol.for("w05-login-pairing-test-injections");
const moduleUrl = (source) =>
  `data:text/javascript,${encodeURIComponent(source)}`;
const ionicNames = [
  "IonButton",
  "IonCard",
  "IonCardContent",
  "IonCardHeader",
  "IonCardTitle",
  "IonContent",
  "IonHeader",
  "IonInput",
  "IonItem",
  "IonLabel",
  "IonNote",
  "IonTitle",
  "IonToolbar",
];
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === sourceUrl) {
      const mocks = {
        "@angular/core":
          "export const Component = () => value => value; export class ChangeDetectorRef {} export function inject(token) { return globalThis[Symbol.for('w05-login-pairing-test-injections')][typeof token === 'symbol' ? Symbol.keyFor(token) : token.name]; }",
        "@angular/forms": "export const FormsModule = {};",
        "@angular/router":
          "export class ActivatedRoute {} export class Router {} export const RouterLink = {};",
        "@ionic/angular": ionicNames
          .map((name) => `export const ${name} = {};`)
          .join("\n"),
        "../core/auth.service": "export class AuthService {}",
        "../core/device-session.service":
          "export class DeviceSessionService {}",
        "../core/runtime-config":
          "export const RUNTIME_CONFIG = Symbol.for('RuntimeConfig');",
      };
      if (mocks[specifier]) {
        return { url: moduleUrl(mocks[specifier]), shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === sourceUrl) {
      const source = ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
        },
      }).outputText;
      return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { LoginPageComponent } = await import(sourceUrl);
hooks.deregister();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 12 && !predicate(); attempt += 1) {
    await Promise.resolve();
  }
  assert.ok(predicate(), "Expected fixture operation did not begin.");
}

function fixture(
  t,
  {
    returnUrl = "/chat",
    alreadyPaired = false,
    initializationError = null,
  } = {},
) {
  const signIn = deferred();
  const ownerPair = deferred();
  const codePair = deferred();
  const calls = {
    signIn: 0,
    ownerPair: 0,
    codePair: [],
    navigation: [],
    markForCheck: 0,
  };
  globalThis[injectionKey] = {
    ChangeDetectorRef: {
      markForCheck: () => {
        calls.markForCheck += 1;
      },
    },
    RuntimeConfig: { publicSignupEnabled: false },
    AuthService: {
      signIn: async () => {
        calls.signIn += 1;
        await signIn.promise;
      },
    },
    DeviceSessionService: {
      initialize: async () => {
        if (initializationError) throw initializationError;
      },
      paired: () => alreadyPaired,
      pairCurrentOwner: async () => {
        calls.ownerPair += 1;
        await ownerPair.promise;
      },
      pair: async (code) => {
        calls.codePair.push(code);
        await codePair.promise;
      },
    },
    ActivatedRoute: {
      snapshot: {
        queryParamMap: {
          get: (name) => (name === "returnUrl" ? returnUrl : null),
        },
      },
    },
    Router: {
      navigateByUrl: async (url, options) => {
        calls.navigation.push({ url, options });
        return true;
      },
    },
  };
  t.after(() => delete globalThis[injectionKey]);
  const page = new LoginPageComponent();
  page.email = "fixture@example.invalid";
  page.password = "synthetic-fixture-password";
  page.pairingCode = " 123456 ";
  return { page, calls, signIn, ownerPair, codePair };
}

async function attemptDuplicateActions(page) {
  await Promise.all([
    page.submit(),
    page.pairDevice(),
    page.pairCurrentOwner(),
  ]);
}

test("login excludes duplicate login and pairing through automatic pairing", async (t) => {
  const { page, calls, signIn, ownerPair } = fixture(t);
  const pending = page.submit();
  assert.equal(page.busy, true);
  assert.equal(page.pairingBusy, false);
  page.pairingError = "Keep this fixture message while busy.";
  await attemptDuplicateActions(page);
  assert.equal(calls.signIn, 1);
  assert.equal(calls.ownerPair, 0);
  assert.deepEqual(calls.codePair, []);
  assert.equal(page.pairingError, "Keep this fixture message while busy.");

  signIn.resolve();
  await waitFor(() => calls.ownerPair === 1);
  assert.equal(page.busy, true);
  assert.equal(page.pairingBusy, true);
  assert.equal(calls.markForCheck, 1);
  await attemptDuplicateActions(page);
  assert.equal(calls.signIn, 1);
  assert.equal(calls.ownerPair, 1);
  assert.deepEqual(calls.codePair, []);

  ownerPair.resolve();
  await pending;
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 3);
  assert.deepEqual(calls.navigation, [
    { url: "/chat", options: { replaceUrl: true } },
  ]);
});

test("manual code pairing excludes other actions and preserves safe returnUrl", async (t) => {
  const { page, calls, codePair } = fixture(t, {
    returnUrl: "//other.invalid",
  });
  const pending = page.pairDevice();
  assert.equal(page.pairingBusy, true);
  await attemptDuplicateActions(page);
  assert.equal(calls.signIn, 0);
  assert.equal(calls.ownerPair, 0);
  assert.deepEqual(calls.codePair, ["123456"]);
  codePair.resolve();
  await pending;
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 1);
  assert.deepEqual(calls.navigation, [
    { url: "/home", options: { replaceUrl: true } },
  ]);
});

test("Owner pairing excludes repeated Owner, code and login actions", async (t) => {
  const { page, calls, ownerPair } = fixture(t, { returnUrl: null });
  const pending = page.pairCurrentOwner();
  assert.equal(page.pairingBusy, true);
  page.pairingError = "Preserve pending fixture feedback.";
  await attemptDuplicateActions(page);
  assert.equal(calls.signIn, 0);
  assert.equal(calls.ownerPair, 1);
  assert.deepEqual(calls.codePair, []);
  assert.equal(page.pairingError, "Preserve pending fixture feedback.");
  ownerPair.resolve();
  await pending;
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 1);
  assert.deepEqual(calls.navigation, [
    { url: "/home", options: { replaceUrl: true } },
  ]);
});

test("automatic pairing failure clears both states and preserves its error", async (t) => {
  const { page, calls, signIn, ownerPair } = fixture(t);
  const pending = page.submit();
  signIn.resolve();
  await waitFor(() => calls.ownerPair === 1);
  ownerPair.reject(new Error("Fixture pairing failure."));
  await pending;
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
  assert.equal(page.pairingError, "Fixture pairing failure.");
  assert.equal(calls.markForCheck, 3);
  assert.deepEqual(calls.navigation, []);
});

test("login failure clears busy and permits a subsequent Owner pairing", async (t) => {
  const { page, calls, signIn, ownerPair } = fixture(t);
  const pending = page.submit();
  signIn.reject(new Error("Fixture login failure."));
  await pending;
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
  assert.equal(page.error, "Fixture login failure.");
  assert.equal(calls.markForCheck, 1);
  assert.equal(calls.ownerPair, 0);
  ownerPair.resolve();
  await page.pairCurrentOwner();
  assert.equal(calls.ownerPair, 1);
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 2);
});

test("already paired login skips bootstrap and preserves requested navigation", async (t) => {
  const { page, calls, signIn } = fixture(t, { alreadyPaired: true });
  const pending = page.submit();
  signIn.resolve();
  await pending;
  assert.equal(calls.signIn, 1);
  assert.equal(calls.ownerPair, 0);
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 1);
  assert.deepEqual(calls.navigation, [
    { url: "/chat", options: { replaceUrl: true } },
  ]);
});

test("invalid input performs no login or pairing and leaves controls idle", async (t) => {
  const { page, calls } = fixture(t);
  page.email = "invalid";
  await page.submit();
  assert.equal(page.error, "กรุณากรอกอีเมลให้ถูกต้อง");
  page.pairingCode = "123";
  await page.pairDevice();
  assert.equal(page.pairingError, "กรุณากรอกรหัสจับคู่ 6 หลัก");
  assert.equal(calls.signIn, 0);
  assert.equal(calls.ownerPair, 0);
  assert.deepEqual(calls.codePair, []);
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
});

test("async initialization failure notifies zoneless rendering", async (t) => {
  const { page, calls } = fixture(t, {
    initializationError: new Error("Fixture initialization failure."),
  });
  await waitFor(() => page.pairingError === "Fixture initialization failure.");
  assert.equal(calls.markForCheck, 1);
  assert.equal(page.busy, false);
  assert.equal(page.pairingBusy, false);
});

test("manual pairing failure notifies zoneless rendering and clears busy", async (t) => {
  const { page, calls, codePair } = fixture(t);
  const pending = page.pairDevice();
  codePair.reject(new Error("Fixture code rejection."));
  await pending;
  assert.equal(page.pairingError, "Fixture code rejection.");
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 1);
  assert.deepEqual(calls.navigation, []);
});

test("Owner pairing failure notifies zoneless rendering and clears busy", async (t) => {
  const { page, calls, ownerPair } = fixture(t);
  const pending = page.pairCurrentOwner();
  ownerPair.reject(new Error("Fixture Owner rejection."));
  await pending;
  assert.equal(page.pairingError, "Fixture Owner rejection.");
  assert.equal(page.pairingBusy, false);
  assert.equal(calls.markForCheck, 1);
  assert.deepEqual(calls.navigation, []);
});
