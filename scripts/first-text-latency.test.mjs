import assert from "node:assert/strict";
import test from "node:test";

import {
  dispatchFirstTextLatency,
  FIRST_TEXT_LATENCY_EVENT,
  FirstTextLatencyTracker,
} from "../apps/client/src/app/core/first-text-latency.mjs";

test("first-text latency is isolated by run and recorded once", () => {
  const tracker = new FirstTextLatencyTracker();
  assert.equal(tracker.start("run-a", 100), true);
  assert.equal(tracker.start("run-b", 150), true);
  assert.equal(tracker.recordFirstText("run-a", 275), 175);
  assert.equal(tracker.recordFirstText("run-a", 300), null);
  assert.equal(tracker.recordFirstText("run-b", 250), 100);
});

test("resumed runs and invalid monotonic timestamps produce no measurement", () => {
  const tracker = new FirstTextLatencyTracker();
  assert.equal(tracker.recordFirstText("resumed-run", 500), null);
  assert.equal(tracker.start("bad-start", Number.NaN), false);
  assert.equal(tracker.start("negative-start", -1), false);
  assert.equal(tracker.start("run", 100), true);
  assert.equal(tracker.recordFirstText("run", 99), null);
  assert.equal(tracker.recordFirstText("run", 125), 25);
});

test("cancelled or abandoned runs can be forgotten without telemetry", () => {
  const tracker = new FirstTextLatencyTracker();
  tracker.start("cancelled-run", 100);
  tracker.forget("cancelled-run");
  assert.equal(tracker.recordFirstText("cancelled-run", 200), null);
  tracker.start("other-run", 300);
  tracker.clear();
  assert.equal(tracker.recordFirstText("other-run", 400), null);
});

test("local browser event identifies streamed versus final-only text without message text", () => {
  const target = new EventTarget();
  const details = [];
  target.addEventListener(FIRST_TEXT_LATENCY_EVENT, (event) => {
    details.push(event.detail);
  });
  assert.equal(
    dispatchFirstTextLatency(target, "run-a", 175, "text.delta"),
    true,
  );
  assert.equal(
    dispatchFirstTextLatency(target, "run-b", 225, "text.final"),
    true,
  );
  assert.deepEqual(details, [
    { runId: "run-a", durationMs: 175, source: "text.delta" },
    { runId: "run-b", durationMs: 225, source: "text.final" },
  ]);
  assert.equal("text" in details[0], false);
  assert.equal(
    dispatchFirstTextLatency(target, "run-c", 175, "text.partial"),
    false,
  );
  assert.equal(
    dispatchFirstTextLatency(target, "run-c", -1, "text.delta"),
    false,
  );
});
