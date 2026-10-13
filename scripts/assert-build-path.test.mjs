import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { assertBuildPath } from "./assert-build-path.mjs";

function withEnvironment(updates, callback) {
  const previous = new Map(
    Object.keys(updates).map((key) => [key, process.env[key]]),
  );

  for (const [key, value] of Object.entries(updates)) {
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function assertHostedWorkspaceBoundary(environment) {
  withEnvironment(environment, () => {
    const root = path.resolve(
      process.cwd(),
      ".cache",
      "assert-build-path-fixture",
    );
    const inside = path.join(root, "apps", "client");
    const outside = path.resolve(root, "..", "outside-workspace");

    assert.doesNotThrow(() => assertBuildPath(inside, "Build output", root));
    assert.throws(
      () => assertBuildPath(outside, "Build output", root),
      /inside the Vercel project root/u,
    );
  });
}

test("Vercel builds stay inside the project root", () => {
  assertHostedWorkspaceBoundary({
    VERCEL: "1",
    CI: null,
    GITHUB_ACTIONS: null,
  });
});

test("GitHub Actions builds stay inside the project root without VERCEL", () => {
  assertHostedWorkspaceBoundary({
    VERCEL: null,
    CI: null,
    GITHUB_ACTIONS: "true",
  });
});

test(
  "local Windows builds still require D:",
  { skip: process.platform !== "win32" },
  () => {
    withEnvironment({ VERCEL: null, CI: null, GITHUB_ACTIONS: null }, () => {
      assert.doesNotThrow(() =>
        assertBuildPath("D:\\repo\\apps\\client", "Build output", "D:\\repo"),
      );
      assert.throws(
        () => assertBuildPath("C:\\build", "Build output", "D:\\repo"),
        /must stay on D:/u,
      );
    });
  },
);
