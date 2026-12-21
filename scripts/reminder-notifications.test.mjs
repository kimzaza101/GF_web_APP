import fs from "node:fs";
import ts from "typescript";
import test from "node:test";
import assert from "node:assert/strict";
function harness(exact = "granted") {
  let pending = [];
  const scheduled = [];
  const cancelled = [];
  const native = {
    checkPermissions: async () => ({ display: "granted" }),
    checkExactNotificationSetting: async () => ({ exact_alarm: exact }),
    changeExactNotificationSetting: async () => ({ exact_alarm: exact }),
    getPending: async () => ({ notifications: pending }),
    cancel: async (value) => {
      cancelled.push(...value.notifications);
    },
    schedule: async (value) => {
      scheduled.push(...value.notifications);
      return exact === "granted" ? {} : { warning: "inexact" };
    },
  };
  const signal = (value) =>
    Object.assign(() => value, {
      set: (next) => {
        value = next;
      },
    });
  const modules = {
    "@angular/core": { Injectable: () => (value) => value, signal },
    "@capacitor/core": {
      Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" },
    },
    "@capacitor/local-notifications": { LocalNotifications: native },
  };
  const source = fs.readFileSync(
    new URL(
      "../apps/client/src/app/core/reminder-notifications.service.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(
    (id) => modules[id],
    module,
    module.exports,
  );
  return {
    service: new module.exports.ReminderNotificationsService(),
    scheduled,
    cancelled,
    setPending: (value) => {
      pending = value;
    },
  };
}
const reminder = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Private appointment",
  status: "pending",
  remind_at: new Date(Date.now() + 3600000).toISOString(),
};
test("new reminders request exact delivery and report permission fallback without exposing private text", async () => {
  const h = harness("denied");
  assert.equal(await h.service.schedule(reminder), true);
  assert.equal(h.scheduled[0].isExactNotification, true);
  assert.equal(h.service.precisionWarning(), true);
  assert.equal(h.scheduled[0].body.includes(reminder.title), false);
});
test("reconciliation upgrades inexact schedules after permission grant and leaves unchanged exact schedules alone", async () => {
  const h = harness();
  h.setPending([
    {
      id: 7,
      schedule: { at: reminder.remind_at },
      extra: {
        kind: "gf-system-reminder",
        reminderId: reminder.id,
        exact: false,
      },
    },
  ]);
  await h.service.reconcile([reminder]);
  assert.equal(h.scheduled[0].isExactNotification, true);
  assert.deepEqual(h.cancelled, [{ id: 7 }]);
  h.setPending(h.scheduled);
  h.scheduled.length = 0;
  h.cancelled.length = 0;
  // Set a separate pending snapshot before clearing the call log.
  h.setPending([
    {
      id: 7,
      schedule: { at: reminder.remind_at },
      extra: {
        kind: "gf-system-reminder",
        reminderId: reminder.id,
        exact: true,
      },
    },
  ]);
  await h.service.reconcile([reminder]);
  assert.equal(h.scheduled.length, 0);
  assert.equal(h.cancelled.length, 0);
});
test("background reconciliation with denied precision permission uses inexact delivery without opening settings", async () => {
  const h = harness("denied");
  await h.service.reconcile([reminder]);
  assert.equal(h.scheduled[0].isExactNotification, false);
  assert.equal(h.service.precisionWarning(), true);
});
