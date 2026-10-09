import {
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
  type KeyObject,
} from "node:crypto";
import type { Rev4RunGrant } from "@secretary/contracts";

const SIGNATURE_PATTERN = /^ed25519:([A-Za-z0-9_-]{86})$/u;
const SIGNATURE_DOMAIN = "gf-web-app/rev4/run-grant/ed25519/v1";

export class Rev4GrantKeyConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Rev4GrantKeyConfigurationError";
  }
}

type UnsignedRunGrant = Omit<Rev4RunGrant, "keyId" | "signature">;

export function signRev4RunGrant(claims: UnsignedRunGrant): Rev4RunGrant {
  const keyId = requiredKeyId();
  const payload = { ...claims, keyId };
  const signature = signBytes(
    null,
    canonicalGrantPayload(payload),
    loadEd25519Key("REV4_GRANT_PRIVATE_KEY_PEM_B64", "private"),
  ).toString("base64url");

  return { ...payload, signature: `ed25519:${signature}` };
}

export function verifyRev4RunGrantSignature(grant: Rev4RunGrant): boolean {
  const keyId = requiredKeyId();
  if (grant.keyId !== keyId) return false;

  const match = SIGNATURE_PATTERN.exec(grant.signature);
  if (!match) return false;

  const signature = Buffer.from(match[1], "base64url");
  if (signature.toString("base64url") !== match[1]) return false;

  return verifyBytes(
    null,
    canonicalGrantPayload({
      issuer: grant.issuer,
      audience: grant.audience,
      runId: grant.runId,
      requestId: grant.requestId,
      ownerId: grant.ownerId,
      deviceId: grant.deviceId,
      epoch: grant.epoch,
      tools: grant.tools,
      serviceScopes: grant.serviceScopes,
      issuedAt: grant.issuedAt,
      expiresAt: grant.expiresAt,
      jti: grant.jti,
      keyId: grant.keyId,
    }),
    loadEd25519Key("REV4_GRANT_PUBLIC_KEY_PEM_B64", "public"),
    signature,
  );
}

function canonicalGrantPayload(grant: Omit<Rev4RunGrant, "signature">): Buffer {
  // A fixed-position array avoids depending on object key order across runtimes.
  return Buffer.from(
    JSON.stringify([
      SIGNATURE_DOMAIN,
      grant.issuer,
      grant.audience,
      grant.runId,
      grant.requestId,
      grant.ownerId,
      grant.deviceId,
      grant.epoch,
      grant.tools,
      grant.serviceScopes,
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
  if (!keyId || keyId.length > 128) {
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
  const encoded = process.env[name]?.trim();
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
