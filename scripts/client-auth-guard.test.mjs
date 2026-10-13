import assert from "node:assert/strict";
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
