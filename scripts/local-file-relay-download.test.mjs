import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { downloadRelayFile } from "../apps/client/src/app/core/local-file-download.mjs";
import { isLargeRelayResponseRead } from "../apps/client/src/app/core/relay-response-policy.mjs";
import {
  generateRelayKeyPair,
  sealRelayPayload,
  openRelayJson,
  RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
} from "../apps/client/src/app/core/relay-crypto.mjs";
import { executeRelayJob } from "../infra/home-ai-worker/src/relay-worker.mjs";
import { dispatchSystemRelayRequest } from "../infra/home-ai-worker/src/relay-protocol.mjs";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("file-relay-download");
const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const id = crypto.randomUUID(),
  chunkBytes = 512 * 1024;
function fakeFile(bytes, alter = (value) => value) {
  return async (path) => {
    if (path.endsWith("download-manifest"))
      return alter({
        version: 1,
        file_id: id,
        file_name: "fixture.bin",
        total_bytes: bytes.length,
        chunk_bytes: chunkBytes,
        chunk_count: Math.ceil(bytes.length / chunkBytes),
        sha256: hash(bytes),
      });
    const index = Number(path.split("/").at(-1)),
      offset = index * chunkBytes,
      content = bytes.subarray(offset, offset + chunkBytes);
    return alter({
      version: 1,
      file_id: id,
      chunk_index: index,
      offset_bytes: offset,
      total_bytes: bytes.length,
      content_base64: content.toString("base64"),
      sha256: hash(content),
    });
  };
}
test("relay file assembler preserves max-size binary and empty files", async () => {
  for (const size of [0, 4 * 1024 * 1024]) {
    const bytes = crypto.randomBytes(size),
      progress = [];
    const blob = await downloadRelayFile(id, fakeFile(bytes), (n) =>
      progress.push(n),
    );
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
    assert.equal(blob.type, "application/octet-stream");
    assert.equal(progress.at(-1), 1);
  }
});
for (const field of [
  "file_id",
  "chunk_index",
  "offset_bytes",
  "total_bytes",
  "sha256",
  "content_base64",
]) {
  test(`relay download rejects changed ${field} before exporting`, async () => {
    const bytes = Buffer.from([0, 1, 2, 128, 255]);
    const replacements = {
      file_id: crypto.randomUUID(),
      chunk_index: 1,
      offset_bytes: 1,
      total_bytes: 6,
      sha256: "a".repeat(64),
      content_base64: "AAAA",
    };
    await assert.rejects(
      downloadRelayFile(
        id,
        fakeFile(bytes, (value) =>
          "chunk_index" in value
            ? { ...value, [field]: replacements[field] }
            : value,
        ),
      ),
    );
  });
}
test("relay download rejects a changed whole-file hash and invalid manifest sizes", async () => {
  for (const patch of [
    { sha256: "a".repeat(64) },
    { total_bytes: 4 * 1024 * 1024 + 1 },
    { chunk_count: 8 },
  ])
    await assert.rejects(
      downloadRelayFile(
        id,
        fakeFile(Buffer.from("fixture"), (value) =>
          "chunk_index" in value ? value : { ...value, ...patch },
        ),
      ),
    );
});
test("large response scope permits only exact GET audio/file chunk routes", async () => {
  const route = `/system-data/v1/files/${id}/download-chunks/0`;
  assert.equal(isLargeRelayResponseRead("GET", route), true);
  for (const path of [
    route + "?x=1",
    route + "/extra",
    route.replace(/0$/, "8"),
    `/system-data/v1/files/${id}/download-manifest`,
  ])
    assert.equal(isLargeRelayResponseRead("GET", path), false);
  assert.equal(isLargeRelayResponseRead("POST", route), false);
  for (const path of [route, route.replace(/0$/, "8")]) {
    const read = () =>
      dispatchSystemRelayRequest(
        {
          version: 1,
          method: "GET",
          path,
          authorization: null,
          headers: {},
          body: null,
        },
        {
          fetchImpl: async () =>
            new Response(JSON.stringify({ data: "a".repeat(700 * 1024) }), {
              headers: { "content-type": "application/json" },
            }),
        },
      );
    if (path === route) assert.equal((await read()).status, 200);
    else await assert.rejects(read(), /too large/i);
  }
});

test("real paired HTTP file reads cross encrypted worker and remain owner-scoped", async () => {
  process.env.LOCAL_FILE_STORAGE_ENABLED = "true";
  process.env.LOCAL_DOCUMENT_RAG_ENABLED = "false";
  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { LocalFileRepository } =
    await import("../apps/api/dist/local-data/local-file.repository.js");
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await app.listen(0, "127.0.0.1");
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
    const sessions = app.get(LocalSessionService),
      ownerId = crypto.randomUUID(),
      otherOwner = crypto.randomUUID(),
      deviceId = crypto.randomUUID();
    const pair = (owner) =>
      sessions.redeemPairingCode(
        sessions.createPairingCode(owner),
        crypto.randomUUID(),
        "127.0.0.1",
        owner,
      );
    const token = pair(ownerId).accessToken,
      otherToken = pair(otherOwner).accessToken;
    const bytes = crypto.randomBytes(chunkBytes + 17),
      file = app
        .get(LocalFileRepository)
        .create(ownerId, "relay-fixture.bin", bytes);
    const pc = await generateRelayKeyPair(),
      client = await generateRelayKeyPair(),
      pcId = crypto.randomUUID();
    const config = {
      relayPcDeviceId: pcId,
      relayPcKeyId: "test-pc",
      relayPcPublicKey: pc.publicKey,
      relayPcPrivateKey: pc.privateKey,
    };
    const json = async (path, init) => {
      const requestId = crypto.randomUUID(),
        expiresAt = new Date(Date.now() + 60000).toISOString();
      const context = {
        schema: 1,
        request_id: requestId,
        owner_id: ownerId,
        direction: "phone-to-pc-request",
        expires_at: expiresAt,
        recipient_device_id: pcId,
        recipient_key_id: "test-pc",
      };
      const envelope = await sealRelayPayload(
        pc.publicKey,
        context,
        JSON.stringify({
          version: 1,
          method: "GET",
          path,
          authorization: token,
          headers: {},
          body: null,
        }),
      );
      let completion;
      const result = await executeRelayJob(
        {
          request_id: requestId,
          owner_id: ownerId,
          device_id: deviceId,
          client_key_id: "test-client",
          client_public_key: client.publicKey,
          pc_key_id: "test-pc",
          expires_at: expiresAt,
          attempt_count: 1,
          lease_token: crypto.randomUUID(),
          request_envelope: envelope,
        },
        config,
        {
          dispatch: (input, signal) =>
            dispatchSystemRelayRequest(input, {
              systemBaseUrl: base,
              signal: AbortSignal.any([signal, init.signal]),
            }),
          completeJob: async (value) => {
            completion = value;
            return { status: "succeeded" };
          },
        },
      );
      assert.equal(result.status, "succeeded");
      const response = await openRelayJson(
        client.privateKey,
        completion.p_response_envelope,
        {
          ...context,
          direction: "pc-to-phone-result",
          recipient_device_id: deviceId,
          recipient_key_id: "test-client",
        },
        isLargeRelayResponseRead("GET", path)
          ? RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS
          : 120 * 1024,
      );
      assert.equal(response.status, 200);
      return JSON.parse(response.body);
    };
    const blob = await downloadRelayFile(file.id, json);
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
    for (const suffix of ["download-manifest", "download-chunks/0"]) {
      const url = `${base}/system-data/v1/files/${file.id}/${suffix}`;
      assert.equal((await fetch(url)).status, 401);
      assert.equal(
        (
          await fetch(url, {
            headers: { authorization: `Bearer ${otherToken}` },
          })
        ).status,
        404,
      );
    }
    for (const index of ["8", "-1", "00", "1.0"]) {
      const r = await fetch(
        `${base}/system-data/v1/files/${file.id}/download-chunks/${index}`,
        { headers: { authorization: `Bearer ${token}` } },
      );
      assert.equal(r.status, 400);
    }
    app.get(LocalFileRepository).delete(ownerId, file.id);
    assert.equal(
      (
        await fetch(
          `${base}/system-data/v1/files/${file.id}/download-manifest`,
          { headers: { authorization: `Bearer ${token}` } },
        )
      ).status,
      404,
    );
  } finally {
    await app.close();
  }
});
