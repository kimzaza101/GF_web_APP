import assert from "node:assert/strict";
import test from "node:test";

import {
  Rev4EventStreamError,
  Rev4EventStreamValidator,
} from "../apps/api/dist/assistant-runtime/rev4-event-stream.js";

const RUN_ID = "90000000-0000-4000-8000-000000000001";
const EPOCH = 1;

function makeEvent(type, data, seq) {
  return {
    contractVersion: "r4-ipc/0.1",
    runId: RUN_ID,
    epoch: EPOCH,
    seq,
    type,
    data,
  };
}

function acceptSequence(events) {
  const validator = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  for (const event of events) validator.accept(event);
  validator.assertComplete();
}

test("Rev4 stream validator accepts a complete text run", () => {
  acceptSequence([
    makeEvent("run.state", { state: "accepted" }, 1),
    makeEvent("run.state", { state: "running" }, 2),
    makeEvent("text.delta", { text: "สวัสดี" }, 3),
    makeEvent("text.final", { text: "สวัสดีครับ" }, 4),
    makeEvent("run.state", { state: "completed" }, 5),
  ]);
});

test("Rev4 stream validator rejects malformed, out-of-order, and cross-run events", () => {
  const invalidPayload = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  assert.throws(
    () => invalidPayload.accept(makeEvent("text.delta", { text: "" }, 1)),
    Rev4EventStreamError,
  );

  const wrongSequence = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  assert.throws(
    () =>
      wrongSequence.accept(makeEvent("run.state", { state: "accepted" }, 2)),
    Rev4EventStreamError,
  );

  const wrongRun = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  assert.throws(
    () =>
      wrongRun.accept({
        ...makeEvent("run.state", { state: "accepted" }, 1),
        runId: "90000000-0000-4000-8000-000000000099",
      }),
    Rev4EventStreamError,
  );
});

test("Rev4 stream validator rejects content after text.final and disabled capabilities", () => {
  const validator = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  validator.accept(makeEvent("run.state", { state: "accepted" }, 1));
  validator.accept(makeEvent("run.state", { state: "running" }, 2));
  validator.accept(makeEvent("text.final", { text: "done" }, 3));
  assert.throws(
    () => validator.accept(makeEvent("text.delta", { text: "late" }, 4)),
    Rev4EventStreamError,
  );

  const audioValidator = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  assert.throws(
    () =>
      audioValidator.accept(
        makeEvent(
          "audio.chunk",
          {
            audioObjectId: "90000000-0000-4000-8000-000000000002",
            chunkIndex: 0,
            mime: "audio/wav",
            sampleRate: 24000,
            durationMs: 100,
          },
          1,
        ),
      ),
    Rev4EventStreamError,
  );
});

test("Rev4 stream validator requires a valid error transition and terminal event", () => {
  const validFailure = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  validFailure.accept(makeEvent("run.state", { state: "accepted" }, 1));
  validFailure.accept(makeEvent("run.state", { state: "running" }, 2));
  validFailure.accept(
    makeEvent("run.error", { code: "MODEL_UNAVAILABLE", retryable: true }, 3),
  );
  validFailure.accept(makeEvent("run.state", { state: "failed" }, 4));
  validFailure.assertComplete();

  const incomplete = new Rev4EventStreamValidator(RUN_ID, EPOCH);
  incomplete.accept(makeEvent("run.state", { state: "accepted" }, 1));
  assert.throws(() => incomplete.assertComplete(), Rev4EventStreamError);
});
