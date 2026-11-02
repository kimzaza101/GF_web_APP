import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STORE_VERSION = 1;
const STORE_PREFIX = "GF-REV4-GRANT-KEYRING-V1:";
const STORE_MAX_BYTES = 64 * 1024;
const MAX_PUBLIC_KEYS = 8;
export const REV4_GRANT_KEY_OVERLAP_MS = 10 * 60 * 1000 + 30 * 1000;

export interface Rev4GrantPublicKeyRecord {
  publicKeyPem: string;
  validUntil: string | null;
}

export interface Rev4GrantKeyring {
  schemaVersion: 1;
  updatedAt: string;
  active: {
    keyId: string;
    privateKeyPem: string;
    publicKeyPem: string;
    createdAt: string;
  };
  publicKeys: Record<string, Rev4GrantPublicKeyRecord>;
}

export class Rev4GrantKeyStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Rev4GrantKeyStoreError";
  }
}

let cachedProtectedKeyring:
  { filePath: string; digest: string; keyring: Rev4GrantKeyring } | undefined;

export function getRev4GrantKeyStorePath(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = env.REV4_GRANT_KEY_STORE_PATH?.trim();
  const filePath = path.resolve(
    projectRoot,
    configured ||
      path.join(".local-data", "pc-system", "rev4-run-grant-keyring.dpapi"),
  );
  const dataRoot = path.resolve(projectRoot, ".local-data");
  const relative = path.relative(dataRoot, filePath);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative) ||
    path.parse(filePath).root.toLowerCase() !==
      path.parse(projectRoot).root.toLowerCase()
  ) {
    throw new Rev4GrantKeyStoreError(
      "REV4_GRANT_KEY_STORE_PATH must point to a file inside this workspace's D: .local-data directory.",
    );
  }
  return filePath;
}

export function createInitialRev4GrantKeyring(
  now = new Date(),
): Rev4GrantKeyring {
  assertValidDate(now);
  const pair = generateKeyPairSync("ed25519");
  const privateKeyPem = pair.privateKey.export({
    type: "pkcs8",
    format: "pem",
  }) as string;
  const publicKeyPem = pair.publicKey.export({
    type: "spki",
    format: "pem",
  }) as string;
  const keyId = createKeyId(now);
  return {
    schemaVersion: STORE_VERSION,
    updatedAt: now.toISOString(),
    active: {
      keyId,
      privateKeyPem,
      publicKeyPem,
      createdAt: now.toISOString(),
    },
    publicKeys: { [keyId]: { publicKeyPem, validUntil: null } },
  };
}

export function createRev4GrantKeyringFromEnvironment(
  env: NodeJS.ProcessEnv,
  now = new Date(),
): Rev4GrantKeyring | undefined {
  const activeKeyId = env.REV4_GRANT_KEY_ID?.trim();
  const privateEncoded = env.REV4_GRANT_PRIVATE_KEY_PEM_B64?.trim();
  const publicEncoded = env.REV4_GRANT_PUBLIC_KEY_PEM_B64?.trim();
  const hasAny = Boolean(activeKeyId || privateEncoded || publicEncoded);
  if (!hasAny) return undefined;
  if (!activeKeyId || !privateEncoded || !publicEncoded) {
    throw new Rev4GrantKeyStoreError(
      "Legacy grant key migration needs the active key ID and both active PEM values; no protected key file was written.",
    );
  }
  if (!isValidKeyId(activeKeyId)) {
    throw new Rev4GrantKeyStoreError(
      "The legacy active grant key ID is invalid.",
    );
  }

  const privateKeyPem = decodeLegacyPem(privateEncoded, "private");
  const publicKeyPem = decodeLegacyPem(publicEncoded, "public");
  assertMatchingPair(privateKeyPem, publicKeyPem);
  const publicKeys: Record<string, Rev4GrantPublicKeyRecord> = {};
  const encodedRing = env.REV4_GRANT_PUBLIC_KEYRING_JSON?.trim();
  if (encodedRing) {
    if (Buffer.byteLength(encodedRing, "utf8") > STORE_MAX_BYTES) {
      throw new Rev4GrantKeyStoreError(
        "The legacy public keyring is too large.",
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(encodedRing);
    } catch {
      throw new Rev4GrantKeyStoreError(
        "The legacy public keyring is invalid JSON.",
      );
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Rev4GrantKeyStoreError(
        "The legacy public keyring must be a key ID to public PEM object.",
      );
    }
    for (const [keyId, value] of Object.entries(parsed)) {
      if (!isValidKeyId(keyId) || typeof value !== "string") {
        throw new Rev4GrantKeyStoreError(
          "The legacy public keyring has an invalid entry.",
        );
      }
      publicKeys[keyId] = {
        publicKeyPem: decodeLegacyPem(value, "public"),
        validUntil:
          keyId === activeKeyId
            ? null
            : new Date(now.getTime() + REV4_GRANT_KEY_OVERLAP_MS).toISOString(),
      };
    }
  }
  publicKeys[activeKeyId] = { publicKeyPem, validUntil: null };
  if (Object.keys(publicKeys).length > MAX_PUBLIC_KEYS) {
    throw new Rev4GrantKeyStoreError(
      `The protected grant keyring cannot contain more than ${MAX_PUBLIC_KEYS} public keys.`,
    );
  }
  return validateRev4GrantKeyring({
    schemaVersion: STORE_VERSION,
    updatedAt: now.toISOString(),
    active: {
      keyId: activeKeyId,
      privateKeyPem,
      publicKeyPem,
      createdAt: now.toISOString(),
    },
    publicKeys,
  });
}

export function rotateRev4GrantKeyring(
  current: Rev4GrantKeyring,
  now = new Date(),
): Rev4GrantKeyring {
  assertValidDate(now);
  const validated = validateRev4GrantKeyring(current);
  const publicKeys: Record<string, Rev4GrantPublicKeyRecord> = {};
  for (const [keyId, record] of Object.entries(validated.publicKeys)) {
    if (
      record.validUntil === null ||
      Date.parse(record.validUntil) > now.getTime()
    ) {
      publicKeys[keyId] = { ...record };
    }
  }
  if (Object.keys(publicKeys).length >= MAX_PUBLIC_KEYS) {
    throw new Rev4GrantKeyStoreError(
      "The public key overlap limit is full. Revoke a compromised key or wait for an expired overlap before rotating.",
    );
  }

  const next = createInitialRev4GrantKeyring(now);
  const previousActive = publicKeys[validated.active.keyId];
  if (!previousActive) {
    throw new Rev4GrantKeyStoreError(
      "The active public key is missing from the keyring.",
    );
  }
  previousActive.validUntil = new Date(
    now.getTime() + REV4_GRANT_KEY_OVERLAP_MS,
  ).toISOString();
  publicKeys[next.active.keyId] = { ...next.publicKeys[next.active.keyId] };
  return validateRev4GrantKeyring({
    ...next,
    publicKeys,
  });
}

export function revokeRev4GrantPublicKey(
  current: Rev4GrantKeyring,
  keyId: string,
  now = new Date(),
): Rev4GrantKeyring {
  assertValidDate(now);
  const validated = validateRev4GrantKeyring(current);
  if (keyId === validated.active.keyId) {
    throw new Rev4GrantKeyStoreError(
      "The active grant key cannot be revoked in place; rotate first, then revoke the old key ID.",
    );
  }
  if (!validated.publicKeys[keyId]) {
    throw new Rev4GrantKeyStoreError(
      "The requested grant key ID is not in the public keyring.",
    );
  }
  const publicKeys = { ...validated.publicKeys };
  delete publicKeys[keyId];
  return validateRev4GrantKeyring({
    ...validated,
    updatedAt: now.toISOString(),
    publicKeys,
  });
}

export function validateRev4GrantKeyring(value: unknown): Rev4GrantKeyring {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Rev4GrantKeyStoreError(
      "The protected grant keyring must be an object.",
    );
  }
  const candidate = value as Partial<Rev4GrantKeyring>;
  if (
    candidate.schemaVersion !== STORE_VERSION ||
    typeof candidate.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(candidate.updatedAt)) ||
    !candidate.active ||
    typeof candidate.active !== "object" ||
    !candidate.publicKeys ||
    typeof candidate.publicKeys !== "object" ||
    Array.isArray(candidate.publicKeys)
  ) {
    throw new Rev4GrantKeyStoreError(
      "The protected grant keyring has an unsupported shape.",
    );
  }
  const active = candidate.active;
  if (
    !isValidKeyId(active.keyId) ||
    typeof active.privateKeyPem !== "string" ||
    typeof active.publicKeyPem !== "string" ||
    typeof active.createdAt !== "string" ||
    !Number.isFinite(Date.parse(active.createdAt))
  ) {
    throw new Rev4GrantKeyStoreError(
      "The protected active grant key is malformed.",
    );
  }
  assertMatchingPair(active.privateKeyPem, active.publicKeyPem);

  const publicEntries = Object.entries(candidate.publicKeys);
  if (publicEntries.length < 1 || publicEntries.length > MAX_PUBLIC_KEYS) {
    throw new Rev4GrantKeyStoreError(
      `The protected grant keyring must contain 1 to ${MAX_PUBLIC_KEYS} public keys.`,
    );
  }
  const publicKeys: Record<string, Rev4GrantPublicKeyRecord> = {};
  for (const [keyId, rawRecord] of publicEntries) {
    if (
      !isValidKeyId(keyId) ||
      !rawRecord ||
      typeof rawRecord !== "object" ||
      typeof rawRecord.publicKeyPem !== "string" ||
      !(
        rawRecord.validUntil === null ||
        typeof rawRecord.validUntil === "string"
      )
    ) {
      throw new Rev4GrantKeyStoreError(
        "The protected grant keyring has an invalid public key entry.",
      );
    }
    if (
      rawRecord.validUntil !== null &&
      (!Number.isFinite(Date.parse(rawRecord.validUntil)) ||
        new Date(rawRecord.validUntil).toISOString() !== rawRecord.validUntil)
    ) {
      throw new Rev4GrantKeyStoreError(
        "The protected grant key expiry is invalid.",
      );
    }
    parseEd25519Key(rawRecord.publicKeyPem, "public");
    publicKeys[keyId] = {
      publicKeyPem: rawRecord.publicKeyPem,
      validUntil: rawRecord.validUntil,
    };
  }
  const activePublic = publicKeys[active.keyId];
  if (!activePublic || activePublic.validUntil !== null) {
    throw new Rev4GrantKeyStoreError(
      "The active grant key must be present in the public keyring without an expiry.",
    );
  }
  assertMatchingPair(active.privateKeyPem, activePublic.publicKeyPem);
  return {
    schemaVersion: STORE_VERSION,
    updatedAt: candidate.updatedAt,
    active: {
      keyId: active.keyId,
      privateKeyPem: active.privateKeyPem,
      publicKeyPem: active.publicKeyPem,
      createdAt: active.createdAt,
    },
    publicKeys,
  };
}

export function getRev4GrantKeyringForRuntime(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): Rev4GrantKeyring {
  // Off Windows there is no DPAPI, so hosted deployments keep the keyring in platform secrets.
  if (env.NODE_ENV !== "production" || process.platform !== "win32") {
    const environmentKeyring = createRev4GrantKeyringFromEnvironment(env);
    if (environmentKeyring) return environmentKeyring;
    if (process.platform !== "win32") {
      throw new Rev4GrantKeyStoreError(
        "Set REV4_GRANT_KEY_ID, REV4_GRANT_PRIVATE_KEY_PEM_B64 and REV4_GRANT_PUBLIC_KEY_PEM_B64; the DPAPI key store is Windows-only.",
      );
    }
  }
  const filePath = getRev4GrantKeyStorePath(projectRoot, env);
  let encrypted: Buffer;
  try {
    encrypted = fs.readFileSync(filePath);
  } catch {
    throw new Rev4GrantKeyStoreError(
      `The current-user DPAPI grant key store is unavailable at ${filePath}. Initialize it with npm run local:grant-key:init.`,
    );
  }
  if (encrypted.length > STORE_MAX_BYTES * 2) {
    throw new Rev4GrantKeyStoreError(
      "The protected grant keyring file exceeds its size limit.",
    );
  }
  const digest = createDigest(encrypted);
  if (
    cachedProtectedKeyring?.filePath === filePath &&
    cachedProtectedKeyring.digest === digest
  ) {
    return cachedProtectedKeyring.keyring;
  }
  const keyring = unprotectRev4GrantKeyringEnvelope(
    encrypted.toString("utf8"),
    projectRoot,
  );
  cachedProtectedKeyring = { filePath, digest, keyring };
  return keyring;
}

export function readProtectedRev4GrantKeyring(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): Rev4GrantKeyring {
  const filePath = getRev4GrantKeyStorePath(projectRoot, env);
  let encrypted: string;
  try {
    encrypted = fs.readFileSync(filePath, "utf8");
  } catch {
    throw new Rev4GrantKeyStoreError(
      `The current-user DPAPI grant key store is unavailable at ${filePath}. Initialize it with npm run local:grant-key:init.`,
    );
  }
  if (Buffer.byteLength(encrypted, "utf8") > STORE_MAX_BYTES * 2) {
    throw new Rev4GrantKeyStoreError(
      "The protected grant keyring file exceeds its size limit.",
    );
  }
  return unprotectRev4GrantKeyringEnvelope(encrypted, projectRoot);
}

export function protectRev4GrantKeyringEnvelope(
  keyring: Rev4GrantKeyring,
  projectRoot: string,
): string {
  const validated = validateRev4GrantKeyring(keyring);
  const plaintext = Buffer.from(JSON.stringify(validated), "utf8");
  if (plaintext.length > STORE_MAX_BYTES) {
    plaintext.fill(0);
    throw new Rev4GrantKeyStoreError(
      "The grant keyring exceeds its protected size limit.",
    );
  }
  try {
    const protectedBytes = runGrantKeyringDpapi(
      projectRoot,
      "protect",
      plaintext,
    );
    return `${STORE_PREFIX}${protectedBytes.toString("base64")}\n`;
  } finally {
    plaintext.fill(0);
  }
}

export function unprotectRev4GrantKeyringEnvelope(
  envelope: string,
  projectRoot: string,
): Rev4GrantKeyring {
  const value = envelope.trim();
  if (!value.startsWith(STORE_PREFIX)) {
    throw new Rev4GrantKeyStoreError(
      "The DPAPI grant key store has an unsupported format.",
    );
  }
  const encoded = value.slice(STORE_PREFIX.length);
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      encoded,
    )
  ) {
    throw new Rev4GrantKeyStoreError("The DPAPI grant key store is malformed.");
  }
  const protectedBytes = Buffer.from(encoded, "base64");
  const plaintext = runGrantKeyringDpapi(
    projectRoot,
    "unprotect",
    protectedBytes,
  );
  try {
    if (plaintext.length > STORE_MAX_BYTES) {
      throw new Rev4GrantKeyStoreError(
        "The unprotected grant keyring exceeds its size limit.",
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(plaintext.toString("utf8"));
    } catch {
      throw new Rev4GrantKeyStoreError(
        "The unprotected grant keyring is invalid JSON.",
      );
    }
    return validateRev4GrantKeyring(parsed);
  } finally {
    plaintext.fill(0);
  }
}

export function writeRev4GrantKeyring(
  keyring: Rev4GrantKeyring,
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
  options: { overwrite?: boolean } = {},
): string {
  const filePath = getRev4GrantKeyStorePath(projectRoot, env);
  if (!options.overwrite && fs.existsSync(filePath)) {
    throw new Rev4GrantKeyStoreError(
      "Refusing to overwrite an existing DPAPI grant key store.",
    );
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const envelope = protectRev4GrantKeyringEnvelope(keyring, projectRoot);
  const temporaryPath = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, envelope, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(temporaryPath, { force: true });
    } catch {
      // Preserve the original failure.
    }
    throw error;
  }
  cachedProtectedKeyring = undefined;
  return filePath;
}

function runGrantKeyringDpapi(
  projectRoot: string,
  operation: "protect" | "unprotect",
  input: Buffer,
): Buffer {
  if (process.platform !== "win32") {
    throw new Rev4GrantKeyStoreError(
      "The grant signing key store uses Windows CurrentUser DPAPI and is available on Windows only.",
    );
  }
  const tempDirectory = path.join(projectRoot, ".cache", "tmp");
  fs.mkdirSync(tempDirectory, { recursive: true });
  let stdout: string;
  try {
    stdout = execFileSync(
      process.env.REV4_GRANT_KEY_POWERSHELL ||
        process.env.LOCAL_DB_KEY_POWERSHELL ||
        "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        path.join(projectRoot, "scripts", "protect-rev4-grant-keyring.ps1"),
        operation,
      ],
      {
        input: input.toString("base64"),
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 128 * 1024,
        env: { ...process.env, TEMP: tempDirectory, TMP: tempDirectory },
        stdio: ["pipe", "pipe", "pipe"],
      },
    ).trim();
  } catch {
    throw new Rev4GrantKeyStoreError(
      `Current-user DPAPI ${operation} failed for the grant keyring.`,
    );
  }
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      stdout,
    )
  ) {
    throw new Rev4GrantKeyStoreError(
      "The DPAPI grant key store returned an invalid payload.",
    );
  }
  return Buffer.from(stdout, "base64");
}

function decodeLegacyPem(encoded: string, kind: "private" | "public"): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) {
    throw new Rev4GrantKeyStoreError(
      "A legacy grant key PEM value is not base64.",
    );
  }
  const pem = Buffer.from(encoded, "base64").toString("utf8");
  parseEd25519Key(pem, kind);
  return pem;
}

function assertMatchingPair(privateKeyPem: string, publicKeyPem: string): void {
  const privateKey = parseEd25519Key(privateKeyPem, "private");
  const publicKey = parseEd25519Key(publicKeyPem, "public");
  const derived = createPublicKey(privateKey);
  if (
    !derived
      .export({ format: "der", type: "spki" })
      .equals(publicKey.export({ format: "der", type: "spki" }))
  ) {
    throw new Rev4GrantKeyStoreError(
      "The active grant signing and verification keys do not match.",
    );
  }
}

function parseEd25519Key(pem: string, kind: "private" | "public"): KeyObject {
  let key: KeyObject;
  try {
    key = kind === "private" ? createPrivateKey(pem) : createPublicKey(pem);
  } catch {
    throw new Rev4GrantKeyStoreError(
      `A stored Ed25519 ${kind} key is invalid.`,
    );
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Rev4GrantKeyStoreError(
      `A stored grant ${kind} key must be Ed25519.`,
    );
  }
  return key;
}

function createKeyId(now: Date): string {
  const timestamp = now
    .toISOString()
    .replace(/[^0-9]/gu, "")
    .slice(0, 14);
  return `local-ed25519-${timestamp}-${randomBytes(4).toString("hex")}`;
}

function isValidKeyId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
}

function assertValidDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Rev4GrantKeyStoreError("The grant keyring timestamp is invalid.");
  }
}

function createDigest(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function resolveRev4GrantProjectRoot(): string {
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../..",
  );
}
