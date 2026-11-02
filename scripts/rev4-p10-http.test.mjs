import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  ownerHeaders,
  pgSkip,
  useOwnerAuth,
  useTestOwners,
} from "./rev4-test-db.mjs";

const [owner1, owner2] = useTestOwners(
  crypto.randomUUID(),
  crypto.randomUUID(),
);

test(
  "P10 System HTTP: authenticated owner-scoped reminder lifecycle",
  { skip: pgSkip },
  async () => {
    useOwnerAuth(owner1);
    const { AppModule } = await import("../apps/api/dist/app.module.js");

    const { TasksRepository } =
      await import("../apps/api/dist/local-data/tasks.repository.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === "object");
      const api = `http://127.0.0.1:${address.port}/reminders`;
      const headers1 = await ownerHeaders(owner1);
      // Only OWNER_USER_ID may use the System; any other account is rejected.
      const headers2 = await ownerHeaders(owner2);

      assert.equal((await fetch(api)).status, 401);
      assert.equal(
        (
          await fetch(api, {
            method: "POST",
            headers: headers1,
            body: JSON.stringify({
              title: "invalid owner injection",
              remind_at: new Date(Date.now() + 60_000).toISOString(),
              user_id: owner2,
            }),
          })
        ).status,
        400,
      );
      assert.equal(
        (await fetch(`${api}?status=unknown`, { headers: headers1 })).status,
        400,
      );
      assert.equal(
        (await fetch(`${api}?unexpected=1`, { headers: headers1 })).status,
        400,
      );

      const missingTargetPair = await fetch(api, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          title: "missing target id",
          remind_at: new Date(Date.now() + 60_000).toISOString(),
          target_type: "task",
        }),
      });
      assert.equal(missingTargetPair.status, 400);

      const invalidDate = await fetch(api, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({ title: "invalid date", remind_at: "next week" }),
      });
      assert.equal(invalidDate.status, 400);

      const task = await app
        .get(TasksRepository)
        .create(owner1, { title: "งานส่วนตัว" });
      const ownedTarget = await fetch(api, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          title: "เตือนงานส่วนตัว",
          remind_at: new Date(Date.now() + 90_000).toISOString(),
          target_type: "task",
          target_id: task.id,
        }),
      });
      assert.equal(ownedTarget.status, 201);
      const targetReminder = await ownedTarget.json();
      assert.equal(targetReminder.target_id, task.id);

      const foreignTarget = await fetch(api, {
        method: "POST",
        headers: headers2,
        body: JSON.stringify({
          title: "cross-owner target",
          remind_at: new Date(Date.now() + 90_000).toISOString(),
          target_type: "task",
          target_id: task.id,
        }),
      });
      assert.equal(foreignTarget.status, 401);

      const dueAt = new Date(Date.now() - 1_000).toISOString();
      const dueResponse = await fetch(api, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({ title: "ถึงเวลาแล้ว", remind_at: dueAt }),
      });
      assert.equal(dueResponse.status, 201);
      const dueReminder = await dueResponse.json();
      assert.match(dueReminder.remind_at, /Z$/u);
      assert.deepEqual(Object.keys(dueReminder).sort(), [
        "created_at",
        "id",
        "remind_at",
        "status",
        "target_id",
        "target_type",
        "title",
        "updated_at",
        "user_id",
      ]);

      const dueList = await fetch(`${api}/due`, { headers: headers1 });
      assert.equal(dueList.status, 200);
      assert.ok(
        (await dueList.json()).some((item) => item.id === dueReminder.id),
      );

      const foreignRead = await fetch(`${api}/${dueReminder.id}`, {
        headers: headers2,
      });
      assert.equal(foreignRead.status, 401);
      const foreignFire = await fetch(`${api}/${dueReminder.id}/fired`, {
        method: "POST",
        headers: headers2,
      });
      assert.equal(foreignFire.status, 401);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const firedResponse = await fetch(`${api}/${dueReminder.id}/fired`, {
          method: "POST",
          headers: headers1,
        });
        assert.equal(firedResponse.status, 201);
        assert.equal((await firedResponse.json()).status, "fired");
      }
      const dueAfterFired = await fetch(`${api}/due`, { headers: headers1 });
      assert.equal(
        (await dueAfterFired.json()).some((item) => item.id === dueReminder.id),
        false,
      );

      const cancel1 = await fetch(`${api}/${targetReminder.id}/cancel`, {
        method: "POST",
        headers: headers1,
      });
      assert.equal(cancel1.status, 201);
      assert.equal((await cancel1.json()).status, "cancelled");
      const cancel2 = await fetch(`${api}/${targetReminder.id}/cancel`, {
        method: "POST",
        headers: headers1,
      });
      assert.equal(cancel2.status, 201);
      assert.equal((await cancel2.json()).status, "cancelled");
    } finally {
      await app.close();
    }
  },
);
