import {
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign as signBytes,
  verify as verifyBytes,
} from "node:crypto";
import type { Rev4RunGrant } from "@secretary/contracts";
import {
  getRev4GrantKeyringForRuntime,
  resolveRev4GrantProjectRoot,
  Rev4GrantKeyStoreError,
  type Rev4GrantKeyring,
} from "./rev4-grant-key-store.js";

const SIGNATURE_PATTERN = /^ed25519:([A-Za-z0-9_-]{86})$/u;
const SIGNATURE_DOMAIN = "gf-web-app/rev4/run-grant/ed25519/v2";
const GRANT_KEY_PROJECT_ROOT = resolveRev4GrantProjectRoot();

export class Rev4GrantKeyConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Rev4GrantKeyConfigurationError";
  }
}

type UnsignedRunGrant = Omit<Rev4RunGrant, "keyId" | "signature">;

export function signRev4RunGrant(claims: UnsignedRunGrant): Rev4RunGrant {
  const keyring = loadGrantKeyring();
  const privateKey = createPrivateKey(keyring.active.privateKeyPem);
  const keyId = keyring.active.keyId;
  if (!loadGrantVerificationKey(keyId, keyring)) {
    throw new Rev4GrantKeyConfigurationError(
      "The active Ed25519 public key is unavailable in the System keyring.",
    );
  }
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
  const keyring = loadGrantKeyring();
  const publicKey = loadGrantVerificationKey(grant.keyId, keyring);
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

function loadGrantVerificationKey(
  keyId: string,
  keyring: Rev4GrantKeyring,
): KeyObject | undefined {
  const record = keyring.publicKeys[keyId];
  if (!record) return undefined;
  if (
    record.validUntil !== null &&
    Date.parse(record.validUntil) <= Date.now()
  ) {
    return undefined;
  }
  try {
    const key = createPublicKey(record.publicKeyPem);
    if (key.asymmetricKeyType !== "ed25519") return undefined;
    return key;
  } catch {
    throw new Rev4GrantKeyConfigurationError(
      "A stored System grant verification key is invalid.",
    );
  }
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

function loadGrantKeyring(): Rev4GrantKeyring {
  try {
    return getRev4GrantKeyringForRuntime(GRANT_KEY_PROJECT_ROOT);
  } catch (error) {
    if (error instanceof Rev4GrantKeyStoreError) {
      throw new Rev4GrantKeyConfigurationError(error.message);
    }
    throw error;
  }
}

function isValidKeyId(keyId: string): boolean {
  return keyId.length > 0 && keyId.length <= 128 && keyId.trim() === keyId;
}
