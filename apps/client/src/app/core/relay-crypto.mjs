import {
  Aes256Gcm,
  CipherSuite,
  DhkemX25519HkdfSha256,
  HkdfSha256,
} from "@hpke/core";

export const RELAY_HPKE_SUITE = Object.freeze({
  kem: "DHKEM(X25519,HKDF-SHA256)",
  kdf: "HKDF-SHA256",
  aead: "AES-256-GCM",
  mode: "base",
});

const RELAY_HPKE_INFO_PREFIX = "GF-web-app:relay:hpke:v1\0";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const MAX_CIPHERTEXT_CHARS = 120 * 1024;
const MAX_AUDIO_RESPONSE_CIPHERTEXT_CHARS = 1024 * 1024;
export const RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS =
  MAX_AUDIO_RESPONSE_CIPHERTEXT_CHARS;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});

/**
 * @typedef {object} RelayContext
 * @property {1} schema
 * @property {string} request_id
 * @property {string} owner_id
 * @property {"phone-to-pc-request"|"pc-to-phone-result"} direction
 * @property {string} expires_at
 * @property {string} recipient_device_id
 * @property {string} recipient_key_id
 */

/** @typedef {{ version: 1, suite: typeof RELAY_HPKE_SUITE, recipient_key_id: string, enc: string, ciphertext: string }} RelayEnvelope */

export function canonicalRelayJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalRelayJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalRelayJson(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined)
    throw new TypeError("Unsupported relay JSON value.");
  return result;
}

/** @returns {Promise<{publicKey: string, privateKey: string}>} */
export async function generateRelayKeyPair() {
  const keyPair = await suite.kem.generateKeyPair();
  const [publicKey, privateKey] = await Promise.all([
    suite.kem.serializePublicKey(keyPair.publicKey),
    suite.kem.serializePrivateKey(keyPair.privateKey),
  ]);
  return {
    publicKey: encodeBase64Url(new Uint8Array(publicKey)),
    privateKey: encodeBase64Url(new Uint8Array(privateKey)),
  };
}

/**
 * Creates one single-message HPKE sender context per relay job. Never call
 * seal more than once on a context: each request/result gets fresh HPKE state.
 * @param {string} recipientPublicKey
 * @param {RelayContext} context
 * @param {string|Uint8Array} plaintext
 * @returns {Promise<RelayEnvelope>}
 */
export async function sealRelayPayload(
  recipientPublicKey,
  context,
  plaintext,
  maxCiphertextChars = MAX_CIPHERTEXT_CHARS,
) {
  validateContext(context);
  const recipientKey = await suite.kem.deserializePublicKey(
    decodeBase64Url(recipientPublicKey, 43),
  );
  const sender = await suite.createSenderContext({
    recipientPublicKey: recipientKey,
    info: infoBytes(context),
  });
  const message =
    typeof plaintext === "string" ? encoder.encode(plaintext) : plaintext;
  if (!(message instanceof Uint8Array)) {
    throw new TypeError("Relay plaintext must be UTF-8 text or Uint8Array.");
  }
  const ciphertext = await sender.seal(message, contextBytes(context));
  const envelope = {
    version: 1,
    suite: { ...RELAY_HPKE_SUITE },
    recipient_key_id: context.recipient_key_id,
    enc: encodeBase64Url(new Uint8Array(sender.enc)),
    ciphertext: encodeBase64Url(new Uint8Array(ciphertext)),
  };
  validateRelayEnvelope(envelope, context.recipient_key_id, maxCiphertextChars);
  return envelope;
}

/**
 * @param {string} recipientPrivateKey
 * @param {RelayEnvelope} envelope
 * @param {RelayContext} context
 * @param {number} [nowMs]
 * @returns {Promise<Uint8Array>}
 */
export async function openRelayPayload(
  recipientPrivateKey,
  envelope,
  context,
  nowMs = Date.now(),
  maxCiphertextChars = MAX_CIPHERTEXT_CHARS,
) {
  validateContext(context);
  validateRelayEnvelope(envelope, context.recipient_key_id, maxCiphertextChars);
  if (!Number.isFinite(nowMs) || nowMs >= Date.parse(context.expires_at)) {
    throw new Error("Relay object expired.");
  }
  const recipientKey = await suite.kem.deserializePrivateKey(
    decodeBase64Url(recipientPrivateKey, 43),
  );
  const recipient = await suite.createRecipientContext({
    recipientKey,
    enc: decodeBase64Url(envelope.enc, 256),
    info: infoBytes(context),
  });
  return new Uint8Array(
    await recipient.open(
      decodeBase64Url(envelope.ciphertext, maxCiphertextChars),
      contextBytes(context),
    ),
  );
}

export async function openRelayJson(
  recipientPrivateKey,
  envelope,
  context,
  maxCiphertextChars = MAX_CIPHERTEXT_CHARS,
) {
  const plaintext = await openRelayPayload(
    recipientPrivateKey,
    envelope,
    context,
    Date.now(),
    maxCiphertextChars,
  );
  return JSON.parse(decoder.decode(plaintext));
}

function validateContext(context) {
  if (
    !context ||
    typeof context !== "object" ||
    context.schema !== 1 ||
    !UUID_PATTERN.test(context.request_id) ||
    !UUID_PATTERN.test(context.owner_id) ||
    !UUID_PATTERN.test(context.recipient_device_id) ||
    !KEY_ID_PATTERN.test(context.recipient_key_id) ||
    !["phone-to-pc-request", "pc-to-phone-result"].includes(
      context.direction,
    ) ||
    typeof context.expires_at !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(context.expires_at) ||
    !Number.isFinite(Date.parse(context.expires_at))
  ) {
    throw new TypeError("Invalid relay HPKE context.");
  }
}

function validateRelayEnvelope(
  envelope,
  expectedKeyId,
  maxCiphertextChars = MAX_CIPHERTEXT_CHARS,
) {
  if (
    !Number.isSafeInteger(maxCiphertextChars) ||
    maxCiphertextChars < 1 ||
    maxCiphertextChars > MAX_AUDIO_RESPONSE_CIPHERTEXT_CHARS
  ) {
    throw new TypeError("Invalid relay HPKE ciphertext limit.");
  }
  if (
    !envelope ||
    typeof envelope !== "object" ||
    Array.isArray(envelope) ||
    Object.keys(envelope).length !== 5 ||
    envelope.version !== 1 ||
    !envelope.suite ||
    canonicalRelayJson(envelope.suite) !==
      canonicalRelayJson(RELAY_HPKE_SUITE) ||
    envelope.recipient_key_id !== expectedKeyId ||
    typeof envelope.enc !== "string" ||
    !BASE64URL_PATTERN.test(envelope.enc) ||
    envelope.enc.length > 256 ||
    typeof envelope.ciphertext !== "string" ||
    !BASE64URL_PATTERN.test(envelope.ciphertext) ||
    envelope.ciphertext.length > maxCiphertextChars
  ) {
    throw new TypeError("Invalid relay HPKE envelope.");
  }
}

function infoBytes(context) {
  return encoder.encode(
    `${RELAY_HPKE_INFO_PREFIX}${canonicalRelayJson(context)}`,
  );
}

function contextBytes(context) {
  return encoder.encode(canonicalRelayJson(context));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

function decodeBase64Url(value, maxLength) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > maxLength ||
    !BASE64URL_PATTERN.test(value) ||
    value.length % 4 === 1
  ) {
    throw new TypeError("Invalid base64url relay field.");
  }
  const base64 = value.replace(/-/gu, "+").replace(/_/gu, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const result = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    result[index] = binary.charCodeAt(index);
  }
  return result;
}
