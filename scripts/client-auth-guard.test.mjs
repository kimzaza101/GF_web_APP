import assert from "node:assert/strict";
import { requiresPairedDeviceSession } from "../apps/client/src/app/core/device-session-route-policy.mjs";
import { canShowBusinessSettings } from "../apps/client/src/app/core/local-settings-policy.mjs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../apps/client/src/app/core/auth.guard.ts", import.meta.url),
  "utf8",
);

test("account verification preserves the session on transport failures and still rejects invalid authentication", async () => {
  const authSource = await readFile(
    new URL("../apps/client/src/app/core/auth.service.ts", import.meta.url),
    "utf8",
  );
  const persisted = {
    access_token: "fixture-token",
    user: { id: "fixture-owner" },
  };
  let failure = null;
  const client = {
    auth: {
      onAuthStateChange: () => undefined,
      getSession: async () => ({ data: { session: persisted }, error: null }),
      getUser: async () => ({ data: { user: persisted.user }, error: failure }),
    },
  };
  function signal(value) {
    const state = () => value;
    state.set = (next) => {
      value = next;
    };
    state.update = (update) => {
      value = update(value);
    };
    state.asReadonly = () => state;
    return state;
  }
  const modules = {
    "@angular/core": {
      Injectable: () => (value) => value,
      inject: () => ({
        supabaseUrl: "https://auth-fixture.invalid",
        supabasePublishableKey: "fixture",
      }),
      signal,
      computed: (compute) => compute,
    },
    "@capacitor/core": { Capacitor: { isNativePlatform: () => false } },
    "@supabase/supabase-js": { createClient: () => client },
    "./native-secure-storage": { nativeAuthStorage: {} },
    "./runtime-config": { RUNTIME_CONFIG: Symbol("config") },
  };
  const compiled = { exports: {} };
  const javascript = ts.transpileModule(authSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
    },
  }).outputText;
  new Function("require", "module", "exports", javascript)(
    (id) => modules[id] ?? {},
    compiled,
    compiled.exports,
  );
  const service = new compiled.exports.AuthService();
  await service.ready();
  for (const error of [
    Object.assign(new TypeError("offline"), { status: 0 }),
    Object.assign(new Error("Auth unavailable"), { status: 503 }),
  ]) {
    failure = error;
    await assert.rejects(service.getVerifiedUser(), (value) => value === error);
    assert.equal(service.session(), persisted);
  }
  for (const error of [
    { status: 401 },
    { status: 403 },
    { name: "AuthSessionMissingError", status: 400 },
  ]) {
    failure = error;
    assert.equal(await service.getVerifiedUser(), null);
  }
  failure = null;
  assert.deepEqual(await service.getVerifiedUser(), persisted.user);
});

test("device-session guard captures Router before awaiting session access", () => {
  const start = source.indexOf("export const requireDeviceSessionGuard");
  const end = source.indexOf("export const publicOnlyGuard", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const guard = source.slice(start, end);
  const routerInjection = guard.indexOf("const router = inject(Router)");
  const firstAwait = guard.indexOf("await ");

  assert.notEqual(routerInjection, -1);
  assert.notEqual(firstAwait, -1);
  assert.ok(routerInjection < firstAwait);
  assert.doesNotMatch(guard.slice(firstAwait), /inject\(Router\)/u);
});

test("app-shell guard retains a locally paired route when token refresh is offline", () => {
  const start = source.indexOf("export const requireAuthGuard");
  const end = source.indexOf("export const requireDeviceSessionGuard", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const guard = source.slice(start, end);
  const accessProbe = guard.indexOf("await deviceSessions.getAccessToken()");
  const catchBlock = guard.indexOf("} catch {", accessProbe);
  const pairedFallback = guard.indexOf(
    "if (deviceSessions.paired()) return true;",
    catchBlock,
  );
  const loginRedirect = guard.indexOf('router.createUrlTree(["/login"]');

  assert.notEqual(accessProbe, -1);
  assert.notEqual(catchBlock, -1);
  assert.ok(pairedFallback > catchBlock);
  assert.ok(loginRedirect > pairedFallback);
  assert.match(
    guard.slice(catchBlock, loginRedirect),
    /if \(deviceSessions\.paired\(\)\) return true;/u,
  );
});

test("public-only guard returns an offline paired client to the app shell", () => {
  const start = source.indexOf("export const publicOnlyGuard");
  assert.notEqual(start, -1);

  const guard = source.slice(start);
  const accessProbe = guard.indexOf("await deviceSessions.getAccessToken()");
  const catchBlock = guard.indexOf("} catch {", accessProbe);
  const pairedRedirect = guard.indexOf(
    'if (deviceSessions.paired()) return router.createUrlTree(["/home"]);',
    catchBlock,
  );
  const allowPublicRoute = guard.indexOf("return true;", pairedRedirect);

  assert.notEqual(accessProbe, -1);
  assert.notEqual(catchBlock, -1);
  assert.ok(pairedRedirect > catchBlock);
  assert.ok(allowPublicRoute > pairedRedirect);
});

test("compiled auth guards keep paired offline routes but reject unpaired routes", async () => {
  const tokens = {
    auth: Symbol("AuthService"),
    deviceSessions: Symbol("DeviceSessionService"),
    runtimeConfig: Symbol("RUNTIME_CONFIG"),
    router: Symbol("Router"),
  };
  const providers = new Map();
  const router = {
    createUrlTree: (segments, options) => ({ segments, options }),
  };
  const modules = {
    "@angular/core": {
      inject: (token) => {
        const value = providers.get(token);
        if (value === undefined) throw new Error("Missing test provider.");
        return value;
      },
    },
    "@angular/router": { Router: tokens.router },
    "./auth.service": { AuthService: tokens.auth },
    "./device-session.service": {
      DeviceSessionService: tokens.deviceSessions,
    },
    "./device-session-route-policy.mjs": {
      requiresPairedDeviceSession: () => true,
    },
    "./runtime-config": { RUNTIME_CONFIG: tokens.runtimeConfig },
  };
  const compiled = { exports: {} };
  const requireStub = (id) => modules[id] ?? {};
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "module", "exports", javascript)(
    requireStub,
    compiled,
    compiled.exports,
  );

  providers.set(tokens.router, router);
  providers.set(tokens.runtimeConfig, { systemDataBackend: "local" });
  providers.set(tokens.auth, { getVerifiedUser: async () => null });
  providers.set(tokens.deviceSessions, {
    canOpenCachedPages: async () => false,
    paired: () => true,
    getAccessToken: async () => {
      throw new TypeError("controlled offline refresh");
    },
  });

  assert.equal(
    await compiled.exports.requireAuthGuard({}, { url: "/chat" }),
    true,
  );
  assert.deepEqual(await compiled.exports.publicOnlyGuard(), {
    segments: ["/home"],
    options: undefined,
  });

  providers.set(tokens.deviceSessions, {
    canOpenCachedPages: async () => false,
    paired: () => false,
    getAccessToken: async () => {
      throw new TypeError("controlled offline refresh");
    },
  });
  assert.deepEqual(
    await compiled.exports.requireAuthGuard({}, { url: "/chat" }),
    {
      segments: ["/login"],
      options: { queryParams: { returnUrl: "/chat" } },
    },
  );
});

test("unpaired Client routes allow Settings bootstrap only in local mode", () => {
  assert.equal(requiresPairedDeviceSession("local", "/home"), true);
  assert.equal(requiresPairedDeviceSession("local", "/chat"), true);
  assert.equal(requiresPairedDeviceSession("local", "/settings"), false);
  assert.equal(
    requiresPairedDeviceSession("local", "/settings/pairing"),
    false,
  );
  assert.equal(requiresPairedDeviceSession("supabase", "/home"), false);
});

test("local Settings hides profile, reminders, and Live2D until pairing is restored", () => {
  assert.equal(canShowBusinessSettings("local", false, false), false);
  assert.equal(canShowBusinessSettings("local", true, false), false);
  assert.equal(canShowBusinessSettings("local", true, true), true);
  assert.equal(canShowBusinessSettings("supabase", false, false), true);
});
