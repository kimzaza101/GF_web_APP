import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createInitialRev4GrantKeyring,
  createRev4GrantKeyringFromEnvironment,
  getRev4GrantKeyStorePath,
  readProtectedRev4GrantKeyring,
  revokeRev4GrantPublicKey,
  rotateRev4GrantKeyring,
  writeRev4GrantKeyring,
} from "../apps/api/dist/assistant-runtime/rev4-grant-key-store.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const [command, keyId] = process.argv.slice(2);

try {
  const storePath = getRev4GrantKeyStorePath(projectRoot);
  if (command === "init") {
    const existing = fs.existsSync(storePath);
    if (existing) {
      throw new Error(
        "A protected System grant key store already exists; refusing to overwrite it.",
      );
    }
    const migrated = createRev4GrantKeyringFromEnvironment(process.env);
    const keyring = migrated || createInitialRev4GrantKeyring();
    writeRev4GrantKeyring(keyring, projectRoot, process.env);
    process.stdout.write(
      `Initialized current-user DPAPI System grant key store at ${storePath} (${migrated ? "migrated configured key material" : "generated a new Ed25519 keypair"}; active ID ${keyring.active.keyId}).\n`,
    );
  } else if (command === "rotate") {
    const current = readProtectedRev4GrantKeyring(projectRoot);
    const rotatedAt = new Date();
    const next = rotateRev4GrantKeyring(current, rotatedAt);
    writeRev4GrantKeyring(next, projectRoot, process.env, { overwrite: true });
    process.stdout.write(
      `Rotated the System grant key to ${next.active.keyId}; prior key ${current.active.keyId} remains accepted until ${next.publicKeys[current.active.keyId].validUntil}.\n`,
    );
  } else if (command === "revoke" && keyId) {
    const current = readProtectedRev4GrantKeyring(projectRoot);
    const next = revokeRev4GrantPublicKey(current, keyId);
    writeRev4GrantKeyring(next, projectRoot, process.env, { overwrite: true });
    process.stdout.write(`Immediately revoked System grant key ${keyId}.\n`);
  } else if (command === "env") {
    // Hosted (non-Windows) System: paste these into the platform's secret env.
    const keyring = createInitialRev4GrantKeyring();
    const b64 = (pem) => Buffer.from(pem, "utf8").toString("base64");
    process.stdout.write(
      `REV4_GRANT_KEY_ID=${keyring.active.keyId}\nREV4_GRANT_PRIVATE_KEY_PEM_B64=${b64(keyring.active.privateKeyPem)}\nREV4_GRANT_PUBLIC_KEY_PEM_B64=${b64(keyring.active.publicKeyPem)}\n`,
    );
  } else if (command === "status") {
    const keyring = readProtectedRev4GrantKeyring(projectRoot);
    const entries = Object.entries(keyring.publicKeys).map(([id, record]) => ({
      keyId: id,
      active: id === keyring.active.keyId,
      validUntil: record.validUntil,
    }));
    process.stdout.write(
      `${JSON.stringify({ path: storePath, activeKeyId: keyring.active.keyId, publicKeys: entries }, null, 2)}\n`,
    );
  } else {
    process.stderr.write(
      "Usage: npm run local:grant-key:init | rotate | revoke <key-id> | status | env\n",
    );
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : "System grant key store operation failed."}\n`,
  );
  process.exitCode = 1;
}
