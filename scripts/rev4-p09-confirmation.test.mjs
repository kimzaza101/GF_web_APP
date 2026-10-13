import assert from "node:assert/strict";
import test from "node:test";

import {
  computeWriteConfirmationActionHash,
  verifyWriteConfirmationActionHash,
} from "../apps/api/dist/local-data/write-confirmation-hash.js";

const baseBinding = Object.freeze({
  ownerId: "11111111-1111-4111-8111-111111111111",
  runId: "22222222-2222-4222-8222-222222222222",
  toolName: "tasks.update",
  args: Object.freeze({
    id: "33333333-3333-4333-8333-333333333333",
    expected_version: 4,
    patch: Object.freeze({ title: "ส่งรายงาน", priority: 2 }),
  }),
  expiresAt: "2026-10-10T12:05:00.000Z",
});

test("P09 confirmation action hash is stable across JSON object key order", () => {
  const reordered = {
    expiresAt: baseBinding.expiresAt,
    args: {
      patch: { priority: 2, title: "ส่งรายงาน" },
      expected_version: 4,
      id: "33333333-3333-4333-8333-333333333333",
    },
    toolName: baseBinding.toolName,
    runId: baseBinding.runId,
    ownerId: baseBinding.ownerId,
  };

  assert.equal(
    computeWriteConfirmationActionHash(baseBinding),
    computeWriteConfirmationActionHash(reordered),
  );
});

test("P09 confirmation action hash binds owner, run, tool, exact args/version, and expiry", () => {
  const original = computeWriteConfirmationActionHash(baseBinding);
  const variants = [
    { ...baseBinding, ownerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    { ...baseBinding, runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    { ...baseBinding, toolName: "tasks.complete" },
    { ...baseBinding, args: { ...baseBinding.args, expected_version: 5 } },
    { ...baseBinding, expiresAt: "2026-10-10T12:06:00.000Z" },
  ];

  for (const variant of variants) {
    assert.notEqual(computeWriteConfirmationActionHash(variant), original);
  }
});

test("P09 confirmation hash verification accepts exact match and fails closed", () => {
  const hash = computeWriteConfirmationActionHash(baseBinding);

  assert.equal(verifyWriteConfirmationActionHash(baseBinding, hash), true);
  assert.equal(
    verifyWriteConfirmationActionHash(baseBinding, "x".repeat(64)),
    false,
  );
  assert.equal(verifyWriteConfirmationActionHash(baseBinding, null), false);
  assert.equal(
    verifyWriteConfirmationActionHash(
      { ...baseBinding, runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
      hash,
    ),
    false,
  );
});

test("P09 confirmation hash rejects unsupported values and oversized bindings", () => {
  const cyclic = {};
  cyclic.self = cyclic;
  const invalid = [
    { ...baseBinding, args: { value: undefined } },
    { ...baseBinding, args: { value: Number.NaN } },
    { ...baseBinding, args: { value: 1n } },
    { ...baseBinding, args: { value: cyclic } },
    { ...baseBinding, args: { value: new Date() } },
    { ...baseBinding, args: { value: "x".repeat(17 * 1024) } },
    { ...baseBinding, expiresAt: "2026-10-10T12:05:00+07:00" },
  ];

  for (const binding of invalid) {
    assert.throws(() => computeWriteConfirmationActionHash(binding));
    assert.equal(
      verifyWriteConfirmationActionHash(binding, "0".repeat(64)),
      false,
    );
  }
});

test("P09 confirmation hash rejects hidden and accessor-backed action fields without evaluating getters", () => {
  let getterCalled = false;
  const accessorArgs = Object.defineProperty({}, "value", {
    enumerable: true,
    get() {
      getterCalled = true;
      return "should not be read";
    },
  });
  const hiddenArgs = {};
  Object.defineProperty(hiddenArgs, "expected_version", { value: 2 });

  assert.throws(() =>
    computeWriteConfirmationActionHash({ ...baseBinding, args: accessorArgs }),
  );
  assert.throws(() =>
    computeWriteConfirmationActionHash({ ...baseBinding, args: hiddenArgs }),
  );
  assert.equal(getterCalled, false);
});
