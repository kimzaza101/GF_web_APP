import assert from "node:assert/strict";
import { requiresPairedDeviceSession } from "../apps/client/src/app/core/device-session-route-policy.mjs";
import { canShowBusinessSettings } from "../apps/client/src/app/core/local-settings-policy.mjs";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(
  new URL("../apps/client/src/app/core/auth.guard.ts", import.meta.url),
  "utf8",
);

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
