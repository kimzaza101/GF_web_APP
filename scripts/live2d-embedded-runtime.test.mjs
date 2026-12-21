import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = "third_party/live2d/cubism-web-sdk-r5/Samples/TypeScript/Demo/src";
function load(name, dependencies = {}) {
  const source = ts.transpileModule(
    fs.readFileSync(path.join(root, `${name}.ts`), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  const exports = {};
  const require = (key) => dependencies[key] ?? {};
  new Function("require", "exports", source)(require, exports);
  return exports;
}

test("embedded rendering stays at 30 draws/s on 60, 90 and 120 Hz screens; pause/resume never duplicates loops", () => {
  const previous = {
    window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  try {
    globalThis.window = {};
    for (const hz of [60, 90, 120]) {
      let id = 0,
        draws = 0;
      const pending = new Map();
      globalThis.requestAnimationFrame = (callback) => {
        pending.set(++id, callback);
        return id;
      };
      globalThis.cancelAnimationFrame = (handle) => pending.delete(handle);
      const { LAppDelegate } = load("lappdelegate", {
        "@framework/live2dcubismframework": { Option: class {} },
        "./lapppal": { LAppPal: { updateTime() {} } },
      });
      const delegate = LAppDelegate.getInstance();
      delegate._subdelegates = [
        {
          update() {
            draws++;
          },
        },
      ];
      const step = (timestamp) => {
        const callbacks = [...pending.values()];
        pending.clear();
        callbacks.forEach((callback) => callback(timestamp));
      };
      delegate.run();
      delegate.run();
      for (let i = 0; i <= hz; i++) step((i * 1000) / hz);
      assert.equal(
        draws,
        31,
        `${hz} Hz has one initial frame and 30 elapsed-time frames`,
      );
      assert.equal(pending.size, 1);
      delegate.pause();
      assert.equal(pending.size, 0);
      step(5000);
      assert.equal(draws, 31);
      delegate.resume();
      delegate.resume();
      step(10000);
      assert.equal(draws, 32);
      assert.equal(pending.size, 1);
      delegate.pause();
    }
  } finally {
    Object.assign(globalThis, previous);
  }
});

test("embedded pointer coordinates use the canvas position; unrelated page clicks and cancelled scrolling do not tap the model", () => {
  const previous = globalThis.window;
  globalThis.window = { scrollX: 5, scrollY: 15 };
  try {
    const { LAppSubdelegate } = load("lappsubdelegate");
    const sub = Object.create(LAppSubdelegate.prototype);
    const calls = [];
    sub._canvas = { getBoundingClientRect: () => ({ left: 40, top: 200 }) };
    sub._view = {
      onTouchesBegan: (...value) => calls.push(["begin", ...value]),
      onTouchesMoved: (...value) => calls.push(["move", ...value]),
      onTouchesEnded: (...value) => calls.push(["end", ...value]),
    };
    sub._live2dManager = {
      onDrag: (...value) => calls.push(["drag", ...value]),
    };
    sub.onPointEnded(55, 235);
    assert.deepEqual(calls, []);
    sub.onPointBegan(55, 235);
    sub.onPointMoved(65, 245);
    sub.onTouchCancel(65, 245);
    sub.onPointEnded(65, 245);
    assert.deepEqual(calls, [
      ["begin", 10, 20],
      ["move", 20, 30],
      ["drag", 0, 0],
    ]);
  } finally {
    globalThis.window = previous;
  }
});

test("touch coordinates follow the actual render buffer when phone DPR exceeds the capped render scale", () => {
  const { LAppView } = load("lappview");
  const view = Object.create(LAppView.prototype);
  view._subdelegate = {
    getCanvas: () => ({
      width: 720,
      height: 360,
      clientWidth: 360,
      clientHeight: 180,
    }),
  };
  let point;
  view._touchManager = {
    touchesBegan: (x, y) => {
      point = [x, y];
    },
  };
  view.onTouchesBegan(100, 50);
  assert.deepEqual(point, [200, 100]);
});
