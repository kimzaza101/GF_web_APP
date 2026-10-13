import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  RELAY_HPKE_SUITE,
  generateRelayKeyPair,
  openRelayJson,
  sealRelayPayload,
} from "../apps/client/src/app/core/relay-crypto.mjs";
import { validateSystemRelayRequest } from "../infra/home-ai-worker/src/relay-protocol.mjs";

const ownerId = "00000000-0000-4000-8000-000000000001";
const phoneDeviceId = "00000000-0000-4000-8000-000000000002";
const pcDeviceId = "00000000-0000-4000-8000-000000000003";
const requestId = "00000000-0000-4000-8000-000000000004";
const expiresAt = new Date(Date.now() + 60_000).toISOString();

function context(direction, recipientDeviceId, recipientKeyId) {
  return {
    schema: 1,
    request_id: requestId,
    owner_id: ownerId,
    direction,
    expires_at: expiresAt,
    recipient_device_id: recipientDeviceId,
    recipient_key_id: recipientKeyId,
  };
}

function flipBase64UrlByte(value) {
  const first = value[0] === "A" ? "B" : "A";
  return `${first}${value.slice(1)}`;
}

test("relay request and result envelopes round-trip across the shared HPKE codec", async () => {
  const pcKeys = await generateRelayKeyPair();
  const phoneKeys = await generateRelayKeyPair();
  const requestContext = context("phone-to-pc-request", pcDeviceId, "pc-v1");
  const resultContext = context(
    "pc-to-phone-result",
    phoneDeviceId,
    "phone-v1",
  );
  const request = {
    version: 1,
    operation: "system.request",
    method: "POST",
    path: "/api/device-sessions/pair",
    body: { deviceId: phoneDeviceId, code: "synthetic" },
  };
  const result = { status: 200, body: { deviceId: phoneDeviceId } };

  const requestEnvelope = await sealRelayPayload(
    pcKeys.publicKey,
    requestContext,
    JSON.stringify(request),
  );
  const resultEnvelope = await sealRelayPayload(
    phoneKeys.publicKey,
    resultContext,
    JSON.stringify(result),
  );

  assert.deepEqual(Object.keys(requestEnvelope).sort(), [
    "ciphertext",
    "enc",
    "recipient_key_id",
    "suite",
    "version",
  ]);
  assert.deepEqual(requestEnvelope.suite, RELAY_HPKE_SUITE);
  assert.equal(requestEnvelope.recipient_key_id, "pc-v1");
  assert.equal(resultEnvelope.recipient_key_id, "phone-v1");
  assert.equal(JSON.stringify(requestEnvelope).includes("synthetic"), false);
  assert.deepEqual(
    await openRelayJson(pcKeys.privateKey, requestEnvelope, requestContext),
    request,
  );
  assert.deepEqual(
    await openRelayJson(phoneKeys.privateKey, resultEnvelope, resultContext),
    result,
  );
});

test("relay authentication fails when recipient, owner, direction, or ciphertext changes", async () => {
  const pcKeys = await generateRelayKeyPair();
  const requestContext = context("phone-to-pc-request", pcDeviceId, "pc-v1");
  const envelope = await sealRelayPayload(
    pcKeys.publicKey,
    requestContext,
    "private marker",
  );

  await assert.rejects(
    openRelayJson(
      pcKeys.privateKey,
      envelope,
      context("phone-to-pc-request", phoneDeviceId, "pc-v1"),
    ),
  );
  await assert.rejects(
    openRelayJson(pcKeys.privateKey, envelope, {
      ...requestContext,
      owner_id: "00000000-0000-4000-8000-000000000099",
    }),
  );
  await assert.rejects(
    openRelayJson(
      pcKeys.privateKey,
      envelope,
      context("pc-to-phone-result", pcDeviceId, "pc-v1"),
    ),
  );
  await assert.rejects(
    openRelayJson(
      pcKeys.privateKey,
      { ...envelope, ciphertext: flipBase64UrlByte(envelope.ciphertext) },
      requestContext,
    ),
  );
  await assert.rejects(
    openRelayJson(
      pcKeys.privateKey,
      { ...envelope, extra: true },
      requestContext,
    ),
  );
});

test("relay payloads reject expired contexts before decryption", async () => {
  const pcKeys = await generateRelayKeyPair();
  const requestContext = context("phone-to-pc-request", pcDeviceId, "pc-v1");
  const envelope = await sealRelayPayload(
    pcKeys.publicKey,
    requestContext,
    "expired marker",
  );

  await assert.rejects(
    openRelayJson(pcKeys.privateKey, envelope, requestContext),
    /expired/i,
  );
});

test("a full 32 KiB file chunk fits the encrypted relay job and worker JSON limits", async () => {
  const pcKeys = await generateRelayKeyPair();
  const chunk = Buffer.alloc(32 * 1024, 0x5a);
  const contentBase64 = chunk.toString("base64");
  const chunkRequest = {
    version: 1,
    method: "PUT",
    path: "/system-data/v1/files/uploads/00000000-0000-4000-8000-000000000005/chunks/0",
    authorization: "a".repeat(64),
    headers: {},
    body: JSON.stringify({
      content_base64: contentBase64,
      sha256: createHash("sha256").update(chunk).digest("hex"),
    }),
  };
  const requestContext = context("phone-to-pc-request", pcDeviceId, "pc-v1");
  const envelope = await sealRelayPayload(
    pcKeys.publicKey,
    requestContext,
    JSON.stringify(chunkRequest),
  );
  const relayJob = {
    version: 1,
    requestId,
    deviceId: phoneDeviceId,
    clientKeyId: "client-v1",
    pcKeyId: "pc-v1",
    expiresAt,
    envelope,
  };

  assert.ok(Buffer.byteLength(JSON.stringify(relayJob), "utf8") < 80 * 1024);
  const opened = await openRelayJson(
    pcKeys.privateKey,
    envelope,
    requestContext,
  );
  const validated = validateSystemRelayRequest(opened);
  assert.equal(validated.method, "PUT");
  assert.equal(JSON.parse(validated.body).content_base64, contentBase64);
});
