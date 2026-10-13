import {
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
  type KeyObject,
} from "node:crypto";
import type { Rev4RunGrant } from "@secretary/contracts";

const SIGNATURE_PATTERN = /^ed25519:([A-Za-z0-9_-]{86})$/u;
const SIGNATURE_DOMAIN = "gf-web-app/rev4/run-grant/ed25519/v2";
const MAX_PUBLIC_KEYRING_BYTES = 64 * 1024;
const MAX_PUBLIC_KEYRING_ENTRIES = 8;

export class Rev4GrantKeyConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Rev4GrantKeyConfigurationError";
  }
}

type UnsignedRunGrant = Omit<Rev4RunGrant, "keyId" | "signature">;

export function signRev4RunGrant(claims: UnsignedRunGrant): Rev4RunGrant {
  const keyId = requiredKeyId();
  const privateKey = loadEd25519Key(
    "REV4_GRANT_PRIVATE_KEY_PEM_B64",
    "private",
  );
  const activePublicKey = loadEd25519Key(
    "REV4_GRANT_PUBLIC_KEY_PEM_B64",
    "public",
  );
  if (!samePublicKey(createPublicKey(privateKey), activePublicKey)) {
    throw new Rev4GrantKeyConfigurationError(
      "The active Ed25519 signing and verification keys do not match.",
    );
  }
  // If overlap rotation is configured, fail at issuance rather than creating
  // a grant that the System's verifier cannot accept.
  loadGrantVerificationKey(keyId);
  const payload = { ...claims, keyId };
  const signature = signBytes(
    null,
    canonicalGrantPayload(payload),
    privateKey,
  ).toString("base64url");

  return { ...payload, signature: `ed25519:${signature}` };
}

export function verifyRev4RunGrantSignature(grant: Rev4RunGrant): boolean {
  if (!isValidKeyId(grant.keyId)) return false;
  const publicKey = loadGrantVerificationKey(grant.keyId);
  if (!publicKey) return false;

  const match = SIGNATURE_PATTERN.exec(grant.signature);
  if (!match) return false;

  const signature = Buffer.from(match[1], "base64url");
  if (signature.toString("base64url") !== match[1]) return false;

  return verifyBytes(
    null,
    canonicalGrantPayload({
      contractVersion: grant.contractVersion,
      issuer: grant.issuer,
      audience: grant.audience,
      runId: grant.runId,
      requestId: grant.requestId,
      ownerId: grant.ownerId,
      deviceId: grant.deviceId,
      epoch: grant.epoch,
      tools: grant.tools,
      serviceScopes: grant.serviceScopes,
      toolBudget: grant.toolBudget,
      issuedAt: grant.issuedAt,
      expiresAt: grant.expiresAt,
      jti: grant.jti,
      keyId: grant.keyId,
    }),
    publicKey,
    signature,
  );
}

function loadGrantVerificationKey(keyId: string): KeyObject | undefined {
  const keyring = process.env["REV4_GRANT_PUBLIC_KEYRING_JSON"]?.trim();
  if (!keyring) {
    if (keyId !== requiredKeyId()) return undefined;
    return loadEd25519Key("REV4_GRANT_PUBLIC_KEY_PEM_B64", "public");
  }

  if (Buffer.byteLength(keyring, "utf8") > MAX_PUBLIC_KEYRING_BYTES) {
    throw new Rev4GrantKeyConfigurationError(
      "REV4_GRANT_PUBLIC_KEYRING_JSON exceeds its size limit.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(keyring);
  } catch {
    throw new Rev4GrantKeyConfigurationError(
      "REV4_GRANT_PUBLIC_KEYRING_JSON is invalid JSON.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Rev4GrantKeyConfigurationError(
      "REV4_GRANT_PUBLIC_KEYRING_JSON must be a keyId-to-public-key object.",
    );
  }

  const entries = Object.entries(parsed);
  if (entries.length < 1 || entries.length > MAX_PUBLIC_KEYRING_ENTRIES) {
    throw new Rev4GrantKeyConfigurationError(
      `REV4_GRANT_PUBLIC_KEYRING_JSON must contain 1 to ${MAX_PUBLIC_KEYRING_ENTRIES} keys.`,
    );
  }

  const keys = new Map<string, KeyObject>();
  for (const [entryKeyId, encodedPublicKey] of entries) {
    if (!isValidKeyId(entryKeyId) || typeof encodedPublicKey !== "string") {
      throw new Rev4GrantKeyConfigurationError(
        "REV4_GRANT_PUBLIC_KEYRING_JSON contains an invalid entry.",
      );
    }
    keys.set(
      entryKeyId,
      loadEd25519KeyValue(
        encodedPublicKey,
        "REV4_GRANT_PUBLIC_KEYRING_JSON",
        "public",
      ),
    );
  }

  const activeKeyId = requiredKeyId();
  const configuredActivePublicKey = loadEd25519Key(
    "REV4_GRANT_PUBLIC_KEY_PEM_B64",
    "public",
  );
  const keyringActivePublicKey = keys.get(activeKeyId);
  if (
    !keyringActivePublicKey ||
    !samePublicKey(configuredActivePublicKey, keyringActivePublicKey)
  ) {
    throw new Rev4GrantKeyConfigurationError(
      "The public keyring must contain the active keyId and matching public key.",
    );
  }

  return keys.get(keyId);
}

function canonicalGrantPayload(grant: Omit<Rev4RunGrant, "signature">): Buffer {
  // A fixed-position array avoids depending on object key order across runtimes.
  return Buffer.from(
    JSON.stringify([
      SIGNATURE_DOMAIN,
      grant.contractVersion,
      grant.issuer,
      grant.audience,
      grant.runId,
      grant.requestId,
      grant.ownerId,
      grant.deviceId,
      grant.epoch,
      grant.tools,
      grant.serviceScopes,
      grant.toolBudget,
      grant.issuedAt,
      grant.expiresAt,
      grant.jti,
      grant.keyId,
    ]),
    "utf8",
  );
}

function requiredKeyId(): string {
  const keyId = process.env["REV4_GRANT_KEY_ID"]?.trim();
  if (!keyId || !isValidKeyId(keyId)) {
    throw new Rev4GrantKeyConfigurationError(
      "REV4_GRANT_KEY_ID must be configured with 1 to 128 characters.",
    );
  }
  return keyId;
}

function loadEd25519Key(
  name: "REV4_GRANT_PRIVATE_KEY_PEM_B64" | "REV4_GRANT_PUBLIC_KEY_PEM_B64",
  kind: "private" | "public",
): KeyObject {
  return loadEd25519KeyValue(process.env[name], name, kind);
}

function loadEd25519KeyValue(
  value: string | undefined,
  name: string,
  kind: "private" | "public",
): KeyObject {
  const encoded = value?.trim();
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) {
    throw new Rev4GrantKeyConfigurationError(`${name} is not configured.`);
  }

  let key: KeyObject;
  try {
    const pem = Buffer.from(encoded, "base64").toString("utf8");
    key = kind === "private" ? createPrivateKey(pem) : createPublicKey(pem);
  } catch {
    throw new Rev4GrantKeyConfigurationError(`${name} is invalid.`);
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Rev4GrantKeyConfigurationError(`${name} must be Ed25519.`);
  }
  return key;
}

function samePublicKey(left: KeyObject, right: KeyObject): boolean {
  return left
    .export({ format: "der", type: "spki" })
    .equals(right.export({ format: "der", type: "spki" }));
}

function isValidKeyId(keyId: string): boolean {
  return keyId.length > 0 && keyId.length <= 128 && keyId.trim() === keyId;
}
