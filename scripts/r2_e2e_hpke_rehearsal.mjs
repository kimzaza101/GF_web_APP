#!/usr/bin/env node
/**
 * Synthetic HPKE request/result relay rehearsal. No app API, Supabase,
 * production keys, device keystore, or user payload is opened by this script.
 */

import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VERSION = "r2-e2e-hpke-rehearsal-0.1";
const SUITE_NAME = "HPKE-v1-BASE-X25519-HKDF-SHA256-HKDF-SHA256-AES-256-GCM";
const MODULE_PATH = path.resolve(
  process.env.R2_HPKE_MODULE ||
    "D:/GF_web_APP/.cache/r2-hpke/node_modules/@hpke/core/esm/mod.js",
);
const DEFAULT_OUTPUT = path.resolve(
  "docs/evidence/R2/relay-hpke-rehearsal-20261009.json",
);
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const now = new Date("2026-10-09T07:20:00.000Z");

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function toB64Url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function fromB64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]*$/.test(value)) {
    throw new TypeError("invalid base64url field");
  }
  return Buffer.from(value, "base64url");
}

function contextBytes(context) {
  return enc.encode(canonical(context));
}

function infoBytes(context) {
  return enc.encode(`GF-web-app:relay:hpke:v1\0${canonical(context)}`);
}

function suiteMetadata() {
  return {
    kem: "DHKEM(X25519,HKDF-SHA256)",
    kdf: "HKDF-SHA256",
    aead: "AES-256-GCM",
    mode: "base",
  };
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function expectReject(name, operation, checks) {
  let rejected = false;
  try {
    await operation();
  } catch {
    rejected = true;
  }
  assert(rejected, `${name} should have been rejected`);
  checks[name] = true;
}

function expiryContext({
  runId,
  requestId,
  ownerId,
  direction,
  expiresAt,
  recipientDeviceId,
  recipientKeyId,
}) {
  return {
    schema: 1,
    run_id: runId,
    request_id: requestId,
    owner_id: ownerId,
    direction,
    expires_at: expiresAt,
    recipient_device_id: recipientDeviceId,
    recipient_key_id: recipientKeyId,
  };
}

async function seal(suite, recipientPublicKey, context, plaintext) {
  const sender = await suite.createSenderContext({
    recipientPublicKey,
    info: infoBytes(context),
  });
  const ciphertext = await sender.seal(
    enc.encode(plaintext),
    contextBytes(context),
  );
  return {
    version: 1,
    suite: suiteMetadata(),
    recipient_device_id: context.recipient_device_id,
    recipient_key_id: context.recipient_key_id,
    enc: toB64Url(sender.enc),
    ciphertext: toB64Url(ciphertext),
  };
}

async function open(
  suite,
  recipientPrivateKey,
  envelope,
  expectedContext,
  nowMs,
) {
  if (
    envelope.version !== 1 ||
    canonical(envelope.suite) !== canonical(suiteMetadata())
  ) {
    throw new Error("unsupported HPKE envelope profile");
  }
  if (
    envelope.recipient_device_id !== expectedContext.recipient_device_id ||
    envelope.recipient_key_id !== expectedContext.recipient_key_id
  ) {
    throw new Error("recipient key binding mismatch");
  }
  if (nowMs >= Date.parse(expectedContext.expires_at)) {
    throw new Error("relay object expired");
  }
  const recipient = await suite.createRecipientContext({
    recipientKey: recipientPrivateKey,
    enc: fromB64Url(envelope.enc),
    info: infoBytes(expectedContext),
  });
  const plaintext = await recipient.open(
    fromB64Url(envelope.ciphertext),
    contextBytes(expectedContext),
  );
  return dec.decode(plaintext);
}

async function authorizeAndOpen(
  suite,
  recipientPrivateKey,
  envelope,
  expectedContext,
  nowMs,
  registry,
) {
  const key = registry.get(expectedContext.recipient_key_id);
  if (!key?.active || key.deviceId !== expectedContext.recipient_device_id) {
    throw new Error("recipient device key is not active");
  }
  return open(suite, recipientPrivateKey, envelope, expectedContext, nowMs);
}

function artifactOutputPath() {
  const raw = process.argv[2] || DEFAULT_OUTPUT;
  const absolute = path.resolve(raw);
  if (!/^[D]:\\/i.test(absolute)) {
    throw new Error("evidence artifact must be written under D:\\");
  }
  if (fs.existsSync(absolute)) {
    throw new Error(
      `evidence artifact exists; refusing to overwrite: ${absolute}`,
    );
  }
  return absolute;
}

async function run(outputPath) {
  const { Aes256Gcm, CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } =
    await import(pathToFileURL(MODULE_PATH).href);
  const suite = new CipherSuite({
    kem: new DhkemX25519HkdfSha256(),
    kdf: new HkdfSha256(),
    aead: new Aes256Gcm(),
  });

  const pcDeviceId = "synthetic-pc-device-01";
  const phoneDeviceId = "synthetic-phone-device-01";
  const pcKeyId = "pc-key-v1";
  const phoneKeyV1Id = "phone-key-v1";
  const phoneKeyV2Id = "phone-key-v2";
  const pcKeys = await suite.kem.generateKeyPair();
  const phoneKeysV1 = await suite.kem.generateKeyPair();
  const phoneKeysV2 = await suite.kem.generateKeyPair();
  const strangerKeys = await suite.kem.generateKeyPair();
  const expiresAt = new Date(now.getTime() + 600_000).toISOString();
  const checks = {};

  const requestContext = expiryContext({
    runId: "synthetic-run-0001",
    requestId: "synthetic-request-0001",
    ownerId: "00000000-0000-4000-8000-000000000001",
    direction: "phone-to-pc-request",
    expiresAt,
    recipientDeviceId: pcDeviceId,
    recipientKeyId: pcKeyId,
  });
  const requestText = "synthetic private request marker; Thai agenda question";
  const requestEnvelope = await seal(
    suite,
    pcKeys.publicKey,
    requestContext,
    requestText,
  );
  const openedRequest = await open(
    suite,
    pcKeys.privateKey,
    requestEnvelope,
    requestContext,
    now.getTime(),
  );
  assert(
    openedRequest === requestText,
    "phone-to-PC request did not round-trip",
  );
  checks.request_roundtrip = true;

  const responseContext = expiryContext({
    ...requestContext,
    direction: "pc-to-phone-result",
    recipientDeviceId: phoneDeviceId,
    recipientKeyId: phoneKeyV1Id,
  });
  const responseText = "synthetic private assistant result marker";
  const responseEnvelope = await seal(
    suite,
    phoneKeysV1.publicKey,
    responseContext,
    responseText,
  );
  const openedResponse = await open(
    suite,
    phoneKeysV1.privateKey,
    responseEnvelope,
    responseContext,
    now.getTime(),
  );
  assert(
    openedResponse === responseText,
    "PC-to-phone result did not round-trip",
  );
  checks.response_roundtrip = true;

  const serializedEnvelope = JSON.stringify({
    requestEnvelope,
    responseEnvelope,
  });
  assert(
    !serializedEnvelope.includes(requestText),
    "request plaintext leaked in envelope",
  );
  assert(
    !serializedEnvelope.includes(responseText),
    "response plaintext leaked in envelope",
  );
  checks.ciphertext_contains_no_plaintext_marker = true;

  const changedContext = { ...requestContext, run_id: "synthetic-run-other" };
  await expectReject(
    "wrong_run_context_rejected",
    () =>
      open(
        suite,
        pcKeys.privateKey,
        requestEnvelope,
        changedContext,
        now.getTime(),
      ),
    checks,
  );
  const changedOwner = {
    ...requestContext,
    owner_id: "00000000-0000-4000-8000-000000000099",
  };
  await expectReject(
    "wrong_owner_context_rejected",
    () =>
      open(
        suite,
        pcKeys.privateKey,
        requestEnvelope,
        changedOwner,
        now.getTime(),
      ),
    checks,
  );
  const changedDirection = {
    ...requestContext,
    direction: "pc-to-phone-result",
  };
  await expectReject(
    "wrong_direction_context_rejected",
    () =>
      open(
        suite,
        pcKeys.privateKey,
        requestEnvelope,
        changedDirection,
        now.getTime(),
      ),
    checks,
  );
  await expectReject(
    "wrong_private_key_rejected",
    () =>
      open(
        suite,
        strangerKeys.privateKey,
        requestEnvelope,
        requestContext,
        now.getTime(),
      ),
    checks,
  );
  const tampered = {
    ...requestEnvelope,
    ciphertext: toB64Url(
      Buffer.from(fromB64Url(requestEnvelope.ciphertext)).map((byte, i) =>
        i === 0 ? byte ^ 1 : byte,
      ),
    ),
  };
  await expectReject(
    "tampered_ciphertext_rejected",
    () =>
      open(suite, pcKeys.privateKey, tampered, requestContext, now.getTime()),
    checks,
  );
  await expectReject(
    "expired_before_decrypt_rejected",
    () =>
      open(
        suite,
        pcKeys.privateKey,
        requestEnvelope,
        requestContext,
        Date.parse(expiresAt),
      ),
    checks,
  );

  const registry = new Map([
    [pcKeyId, { deviceId: pcDeviceId, active: true, generation: 1 }],
    [phoneKeyV1Id, { deviceId: phoneDeviceId, active: true, generation: 1 }],
  ]);
  registry.set(phoneKeyV1Id, {
    deviceId: phoneDeviceId,
    active: false,
    generation: 1,
  });
  registry.set(phoneKeyV2Id, {
    deviceId: phoneDeviceId,
    active: true,
    generation: 2,
  });
  const retiredRecord = registry.get(responseEnvelope.recipient_key_id);
  assert(!retiredRecord?.active, "rotated/revoked key remained active");
  await expectReject(
    "revoked_key_rejected",
    () =>
      authorizeAndOpen(
        suite,
        phoneKeysV1.privateKey,
        responseEnvelope,
        responseContext,
        now.getTime(),
        registry,
      ),
    checks,
  );

  const rotatedResponseContext = expiryContext({
    ...requestContext,
    direction: "pc-to-phone-result",
    recipientDeviceId: phoneDeviceId,
    recipientKeyId: phoneKeyV2Id,
  });
  const rotatedResponse = await seal(
    suite,
    phoneKeysV2.publicKey,
    rotatedResponseContext,
    "response after key rotation",
  );
  const allowedKey = registry.get(rotatedResponse.recipient_key_id);
  assert(allowedKey?.active, "new rotated key was not active");
  const rotatedPlaintext = await authorizeAndOpen(
    suite,
    phoneKeysV2.privateKey,
    rotatedResponse,
    rotatedResponseContext,
    now.getTime(),
    registry,
  );
  assert(
    rotatedPlaintext === "response after key rotation",
    "rotated key round-trip failed",
  );
  checks.rotated_key_roundtrip = true;

  const queueProjection = {
    run_id: requestContext.run_id,
    request_id: requestContext.request_id,
    expires_at: requestContext.expires_at,
    allowed_tools: ["get_today_agenda"],
    run_capability: "synthetic.short-lived.capability",
    payload_ref: `relay_${sha256(requestEnvelope.ciphertext).slice(0, 24)}`,
  };
  assert(
    canonical(Object.keys(queueProjection).sort()) ===
      canonical(
        [
          "run_id",
          "request_id",
          "expires_at",
          "allowed_tools",
          "run_capability",
          "payload_ref",
        ].sort(),
      ),
    "queue projection contains fields outside the metadata contract",
  );
  assert(
    queueProjection.allowed_tools.length === 1 &&
      queueProjection.allowed_tools[0] === "get_today_agenda",
    "queue projection widened the tool allow-list",
  );
  checks.queue_projection_matches_metadata_allowlist = true;
  assert(
    !JSON.stringify(queueProjection).includes(requestText),
    "queue metadata contains prompt text",
  );
  assert(
    !JSON.stringify(queueProjection).includes("authorization"),
    "queue metadata contains an auth header",
  );
  checks.queue_projection_is_metadata_only = true;

  const storedCiphertexts = new Map([
    [
      queueProjection.payload_ref,
      { envelope: requestEnvelope, expires_at: queueProjection.expires_at },
    ],
  ]);
  function purgeExpired(storage, currentMs) {
    let removed = 0;
    for (const [ref, value] of storage) {
      const expires = Date.parse(value.expires_at);
      if (currentMs >= expires) {
        storage.delete(ref);
        removed += 1;
      }
    }
    return removed;
  }
  const purged = purgeExpired(storedCiphertexts, Date.parse(expiresAt));
  assert(purged === 1 && storedCiphertexts.size === 0, "TTL purge failed");
  checks.synthetic_expiry_purge = true;

  let recoveryRoundtrip = false;
  try {
    const pkcs8 = await crypto.webcrypto.subtle.exportKey(
      "pkcs8",
      phoneKeysV2.privateKey,
    );
    const recoveryKey = await crypto.webcrypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const nonce = crypto.webcrypto.getRandomValues(new Uint8Array(12));
    const recoveryAad = enc.encode("synthetic-key-recovery-v1:phone-key-v2");
    const wrapped = await crypto.webcrypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: nonce,
        additionalData: recoveryAad,
        tagLength: 128,
      },
      recoveryKey,
      pkcs8,
    );
    const recoveredPkcs8 = await crypto.webcrypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: nonce,
        additionalData: recoveryAad,
        tagLength: 128,
      },
      recoveryKey,
      wrapped,
    );
    const recoveredPrivateKey = await crypto.webcrypto.subtle.importKey(
      "pkcs8",
      recoveredPkcs8,
      { name: "X25519" },
      true,
      ["deriveBits"],
    );
    recoveryRoundtrip =
      (await open(
        suite,
        recoveredPrivateKey,
        rotatedResponse,
        rotatedResponseContext,
        now.getTime(),
      )) === "response after key rotation";
  } catch {
    recoveryRoundtrip = false;
  }
  assert(recoveryRoundtrip, "synthetic key wrap/recovery round-trip failed");
  checks.synthetic_key_recovery_roundtrip = true;

  const output = {
    status: "measured-not-accepted",
    scope: "synthetic-hpke-envelope-and-policy-prototype-only",
    evaluator_version: VERSION,
    suite: SUITE_NAME,
    suite_parameters: suiteMetadata(),
    library: "@hpke/core@1.9.0",
    library_license: "MIT",
    runtime: {
      node: process.version,
      platform: process.platform,
      architecture: process.arch,
      runtime: "Node WebCrypto; no app/browser/native keystore",
    },
    context_fields_bound_in_hpke_info_and_aad: [
      "schema",
      "run_id",
      "request_id",
      "owner_id",
      "direction",
      "expires_at",
      "recipient_device_id",
      "recipient_key_id",
    ],
    cases_passed: Object.values(checks).filter(Boolean).length,
    cases_total: Object.keys(checks).length,
    checks,
    evidence: {
      request_envelope_sha256: sha256(JSON.stringify(requestEnvelope)),
      response_envelope_sha256: sha256(JSON.stringify(responseEnvelope)),
      rotated_response_sha256: sha256(JSON.stringify(rotatedResponse)),
      queue_metadata_sha256: sha256(JSON.stringify(queueProjection)),
      request_plaintext_in_artifact: false,
      response_plaintext_in_artifact: false,
      private_key_in_artifact: false,
      recovery_key_in_artifact: false,
    },
    limitations: [
      "No real phone or PC platform keystore, QR pairing, or user-confirmed pairing was exercised.",
      "Recovery key was generated in-process and is not evidence of a separately protected offline recovery copy.",
      "Rotation/revocation, TTL, and purge were local policy simulations, not a remote relay integration.",
      "No public HTTPS host, Supabase queue/storage, external network, app API, or production run capability was used.",
      "No Android WebView or native Android keystore interoperability was tested.",
    ],
    generated_at_utc: new Date().toISOString(),
  };
  const bytes = `${JSON.stringify(output, null, 2)}\n`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const fd = fs.openSync(outputPath, "wx");
  try {
    fs.writeFileSync(fd, bytes, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const artifactSha256 = sha256(fs.readFileSync(outputPath));
  const sidecar = `${artifactSha256}  ${path.basename(outputPath)}\n`;
  fs.writeFileSync(`${outputPath}.sha256`, sidecar, {
    flag: "wx",
    encoding: "utf8",
  });
  console.log(
    JSON.stringify(
      { ...output, artifact: outputPath, artifact_sha256: artifactSha256 },
      null,
      2,
    ),
  );
}

const outputPath = artifactOutputPath();
await run(outputPath);
