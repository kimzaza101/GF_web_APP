import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer } from "node:net";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  resolveCalendarQuestion,
  shiftCalendarDate,
} from "@secretary/contracts";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";
import { createGatewayApp } from "../infra/home-ai-gateway/src/app.mjs";
import { loadConfig } from "../infra/home-ai-gateway/src/config.mjs";
import { HttpSystemPort } from "../infra/home-ai-gateway/src/rev4/http-system-port.mjs";
import { FakeModelProvider } from "../infra/home-ai-gateway/src/rev4/model-provider.mjs";
import { dispatchSystemRelayRequest } from "../infra/home-ai-worker/src/relay-protocol.mjs";

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test(
  "calendar question crosses authenticated API, Gateway and signed System read with run-bound device data",
  { timeout: 30000 },
  async () => {
    useIsolatedRev4Database("calendar-query");
    const systemToken = crypto.randomBytes(32).toString("base64url");
    const gatewayToken = crypto.randomBytes(32).toString("base64url");
    const keys = crypto.generateKeyPairSync("ed25519");
    const apiPort = await freePort(),
      gatewayPort = await freePort();
    Object.assign(process.env, {
      SYSTEM_INTERNAL_TOKEN: systemToken,
      AI_GATEWAY_TOKEN: gatewayToken,
      AI_GATEWAY_URL: `http://127.0.0.1:${gatewayPort}`,
      REV4_GRANT_KEY_ID: "calendar-query-test",
      REV4_GRANT_PRIVATE_KEY_PEM_B64: Buffer.from(
        keys.privateKey.export({ type: "pkcs8", format: "pem" }),
      ).toString("base64"),
      REV4_GRANT_PUBLIC_KEY_PEM_B64: Buffer.from(
        keys.publicKey.export({ type: "spki", format: "pem" }),
      ).toString("base64"),
      LOCAL_AUDIO_ENABLED: "false",
      LOCAL_MEMORY_ENABLED: "false",
      LOCAL_VECTOR_MEMORY_ENABLED: "false",
      LOCAL_MEMORY_AUTO_STORE_ENABLED: "false",
      LOCAL_FILE_STORAGE_ENABLED: "false",
      LOCAL_DOCUMENT_RAG_ENABLED: "false",
      SYSTEM_READONLY_PLUGINS_ENABLED: "false",
    });
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    let gateway;
    try {
      await app.listen(apiPort, "127.0.0.1");
      const api = `http://127.0.0.1:${apiPort}`;
      const { LocalSessionService } =
        await import("../apps/api/dist/local-auth/local-session.service.js");
      const { ProfilesRepository } =
        await import("../apps/api/dist/local-data/profiles.repository.js");
      const { LocalDatabase } =
        await import("../apps/api/dist/local-data/database.js");
      const { Rev4RunsService } =
        await import("../apps/api/dist/assistant-runtime/rev4-runs.service.js");
      const ownerId = crypto.randomUUID(),
        deviceId = crypto.randomUUID();
      app.get(ProfilesRepository).upsert(ownerId, {
        display_name: "Calendar test",
        timezone: "Asia/Bangkok",
        locale: "th-TH",
      });
      const model = new FakeModelProvider();
      let modelCalls = 0;
      for (const method of ["planTool", "planSteps"]) {
        model[method] = async () => {
          modelCalls++;
          throw Error("Calendar reads must be deterministic");
        };
      }
      model.streamText = async function* () {
        modelCalls++;
        throw Error("Calendar replies must use the receipt");
      };
      const port = new HttpSystemPort({
        systemBaseUrl: api,
        token: systemToken,
      });
      const receipts = [];
      const execute = port.executeTool.bind(port);
      port.executeTool = async (...args) => {
        if (receipts.length === 0) {
          const [proposal, grant] = args;
          assert.equal(
            app
              .get(Rev4RunsService)
              .calendarContext(
                grant.runId,
                ownerId,
                crypto.randomUUID(),
                grant.epoch,
              ),
            null,
          );
          assert.equal(
            app
              .get(Rev4RunsService)
              .calendarContext(
                grant.runId,
                crypto.randomUUID(),
                deviceId,
                grant.epoch,
              ),
            null,
          );
          assert.equal(
            app
              .get(Rev4RunsService)
              .calendarContext(grant.runId, ownerId, deviceId, grant.epoch + 1),
            null,
          );
          const tampered = await execute(
            {
              ...proposal,
              arguments: {
                ...proposal.arguments,
                start_date: shiftCalendarDate(proposal.arguments.start_date, 1),
              },
            },
            grant,
          );
          assert.equal(tampered.status, "rejected");
          assert.equal(tampered.errorCode, "INVALID_ARGUMENTS");
        }
        const receipt = await execute(...args);
        if (receipts.length === 0)
          assert.deepEqual(
            await execute(...args),
            receipt,
            "an exact retry reuses its receipt and tool budget",
          );
        receipts.push(receipt);
        return receipt;
      };
      gateway = createGatewayApp(
        loadConfig({
          GATEWAY_TOKEN: gatewayToken,
          HOST: "127.0.0.1",
          PORT: String(gatewayPort),
        }),
        { modelProvider: model, systemPort: port },
      );
      await new Promise((resolve) =>
        gateway.server.listen(gatewayPort, "127.0.0.1", resolve),
      );
      const pairing = app.get(LocalSessionService).createPairingCode(ownerId);
      const paired = await fetch(api + "/device-sessions/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: pairing, deviceId }),
      });
      assert.equal(paired.status, 201);
      const session = await paired.json();
      const headers = {
        authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json",
      };
      const created = await fetch(api + "/conversations", {
        method: "POST",
        headers,
        body: "{}",
      });
      assert.equal(created.status, 201);
      const conversation = await created.json();
      const messagePath = `/conversations/${conversation.id}/messages`;
      const text = "สัปดาห์นี้มีวันหยุดอะไรมั้ย";
      const query = resolveCalendarQuestion(text, new Date(), "Asia/Bangkok");
      const snapshot = {
        start_date: query.start_date,
        end_date_exclusive: query.end_date_exclusive,
        timezone: "Asia/Bangkok",
        captured_at: new Date().toISOString(),
        status: "complete",
        truncated: false,
        items: [
          {
            title: "Synthetic holiday",
            calendar: "วันหยุดในไทย",
            start_date: shiftCalendarDate(query.start_date, 4),
            end_date: shiftCalendarDate(query.start_date, 5),
          },
        ],
      };
      async function submit(extra = {}, id = crypto.randomUUID()) {
        const forwarded = await dispatchSystemRelayRequest(
          {
            version: 1,
            method: "POST",
            path: messagePath,
            authorization: session.accessToken,
            headers: { "Idempotency-Key": id },
            body: JSON.stringify({ text, ...extra }),
          },
          { systemBaseUrl: api },
        );
        const response = new Response(forwarded.body, {
          status: forwarded.status,
        });
        return { response, run: await response.json(), id };
      }
      async function wait(run) {
        const until = Date.now() + 8000;
        let status;
        do {
          const response = await fetch(`${api}/runs/${run.runId}`, { headers });
          status = await response.json();
          if (["completed", "failed", "cancelled"].includes(status.state))
            break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        } while (Date.now() < until);
        assert.equal(status.state, "completed", JSON.stringify(status));
        const stream = await fetch(`${api}/runs/${run.runId}/events`, {
          headers,
        });
        const events = [
          ...(await stream.text()).matchAll(/^data: (.+)$/gmu),
        ].map((match) => JSON.parse(match[1]));
        return events.find((event) => event.type === "text.final")?.data.text;
      }
      const good = await submit({ calendarSnapshot: snapshot });
      assert.equal(good.response.status, 201);
      assert.match(await wait(good.run), /Synthetic holiday/);
      assert.equal(receipts.at(-1).data.device_status, "complete");
      assert.equal(receipts.at(-1).executorKey, "calendar.range.read");
      const replay = await submit(
        { calendarSnapshot: { ...snapshot, items: [] } },
        good.id,
      );
      assert.equal(replay.run.runId, good.run.runId);
      assert.equal(replay.run.replayed, true);
      assert.equal(
        app
          .get(Rev4RunsService)
          .calendarContext(good.run.runId, ownerId, deviceId, 1),
        null,
      );
      const missing = await submit();
      assert.equal(missing.response.status, 201);
      assert.match(
        await wait(missing.run),
        /ยังอ่านข้อมูลปฏิทินมือถือได้ไม่ครบ/,
      );
      assert.equal(
        receipts.at(-1).data.items.length,
        0,
        "one run's native data must not leak into the next run",
      );
      const stale = await submit({
        calendarSnapshot: {
          ...snapshot,
          captured_at: new Date(Date.now() - 300000).toISOString(),
        },
      });
      assert.match(await wait(stale.run), /ไม่ครบ/);
      assert.equal(receipts.at(-1).data.device_status, "stale");
      const malformed = await submit({
        calendarSnapshot: {
          ...snapshot,
          items: [{ ...snapshot.items[0], end_date: "invalid" }],
        },
      });
      assert.equal(malformed.response.status, 400);
      const db = app.get(LocalDatabase).db;
      assert.equal(
        db
          .prepare("SELECT COUNT(*) AS count FROM events WHERE user_id = ?")
          .get(ownerId).count,
        0,
        "native observations are never canonical events",
      );
      assert.equal(modelCalls, 0);
    } finally {
      if (gateway?.server.listening)
        await new Promise((resolve) => {
          gateway.server.close(resolve);
          gateway.server.closeAllConnections?.();
        });
      await app.close();
    }
  },
);
