import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const projectRoot = process.cwd();
const keyStoreModule = await import(
  pathToFileURL(
    path.resolve(
      projectRoot,
      "apps/api/dist/assistant-runtime/rev4-grant-key-store.js",
    ),
  ).href
);
const signatureModule = await import(
  pathToFileURL(
    path.resolve(
      projectRoot,
      "apps/api/dist/assistant-runtime/rev4-grant-signature.js",
    ),
  ).href
);

test("grant key rotation overlaps previous keys for 10m30s and revocation is immediate", () => {
  const startedAt = new Date("2026-10-13T08:00:00.000Z");
  const initial = keyStoreModule.createInitialRev4GrantKeyring(startedAt);
  const rotatedAt = new Date(startedAt.getTime() + 1000);
  const rotated = keyStoreModule.rotateRev4GrantKeyring(initial, rotatedAt);

  assert.notEqual(rotated.active.keyId, initial.active.keyId);
  assert.equal(
    rotated.publicKeys[initial.active.keyId].validUntil,
    new Date(rotatedAt.getTime() + 10 * 60 * 1000 + 30 * 1000).toISOString(),
  );
  assert.equal(rotated.publicKeys[rotated.active.keyId].validUntil, null);

  const revoked = keyStoreModule.revokeRev4GrantPublicKey(
    rotated,
    initial.active.keyId,
    new Date(rotatedAt.getTime() + 2000),
  );
  assert.equal(revoked.publicKeys[initial.active.keyId], undefined);
  assert.ok(revoked.publicKeys[rotated.active.keyId]);
  assert.throws(
    () =>
      keyStoreModule.revokeRev4GrantPublicKey(
        rotated,
        rotated.active.keyId,
        new Date(rotatedAt.getTime() + 2000),
      ),
    /rotate first/u,
  );
});

test(
  "System signs and verifies with a current-user DPAPI store and reloads overlap changes",
  { skip: process.platform !== "win32" },
  async (t) => {
    const storePath = path.join(
      projectRoot,
      ".local-data",
      `.rev4-grant-keyring-test-${process.pid}-${crypto.randomUUID()}.dpapi`,
    );
    const envNames = [
      "NODE_ENV",
      "REV4_GRANT_KEY_STORE_PATH",
      "REV4_GRANT_KEY_ID",
      "REV4_GRANT_PRIVATE_KEY_PEM_B64",
      "REV4_GRANT_PUBLIC_KEY_PEM_B64",
      "REV4_GRANT_PUBLIC_KEYRING_JSON",
    ];
    const previous = Object.fromEntries(
      envNames.map((name) => [name, process.env[name]]),
    );
    // A folder this test creates would fail the local data ACL verifier.
    const createdDataRoot = !fs.existsSync(path.dirname(storePath));

    try {
      const initial = keyStoreModule.createInitialRev4GrantKeyring();
      process.env.NODE_ENV = "production";
      process.env.REV4_GRANT_KEY_STORE_PATH = storePath;
      delete process.env.REV4_GRANT_KEY_ID;
      delete process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64;
      delete process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
      delete process.env.REV4_GRANT_PUBLIC_KEYRING_JSON;
      keyStoreModule.writeRev4GrantKeyring(initial, projectRoot, process.env);

      const grant = signatureModule.signRev4RunGrant(makeClaims());
      assert.equal(grant.keyId, initial.active.keyId);
      assert.equal(signatureModule.verifyRev4RunGrantSignature(grant), true);
      const protectedBytes = fs.readFileSync(storePath, "utf8");
      assert.match(protectedBytes, /^GF-REV4-GRANT-KEYRING-V1:/u);
      assert.equal(protectedBytes.includes("BEGIN PRIVATE KEY"), false);
      assert.equal(
        protectedBytes.includes(
          Buffer.from(initial.active.privateKeyPem, "utf8").toString("base64"),
        ),
        false,
      );

      const previousGrant = grant;
      const rotated = keyStoreModule.rotateRev4GrantKeyring(
        keyStoreModule.readProtectedRev4GrantKeyring(projectRoot, process.env),
      );
      keyStoreModule.writeRev4GrantKeyring(rotated, projectRoot, process.env, {
        overwrite: true,
      });
      const newGrant = signatureModule.signRev4RunGrant(makeClaims());
      assert.equal(newGrant.keyId, rotated.active.keyId);
      assert.equal(
        signatureModule.verifyRev4RunGrantSignature(previousGrant),
        true,
      );
      assert.equal(signatureModule.verifyRev4RunGrantSignature(newGrant), true);

      const revoked = keyStoreModule.revokeRev4GrantPublicKey(
        keyStoreModule.readProtectedRev4GrantKeyring(projectRoot, process.env),
        previousGrant.keyId,
      );
      keyStoreModule.writeRev4GrantKeyring(revoked, projectRoot, process.env, {
        overwrite: true,
      });
      assert.equal(
        signatureModule.verifyRev4RunGrantSignature(previousGrant),
        false,
      );
      assert.equal(signatureModule.verifyRev4RunGrantSignature(newGrant), true);
      t.diagnostic(
        "DPAPI round trip, System grant signing, overlap verification, cache reload, and immediate old-key revocation passed with an isolated temporary key file.",
      );
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
      if (createdDataRoot) fs.rmdirSync(path.dirname(storePath));
    }
  },
);

function makeClaims() {
  const now = new Date();
  return {
    contractVersion: "r4-ipc/0.2",
    issuer: "system",
    audience: "core",
    runId: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    ownerId: crypto.randomUUID(),
    deviceId: crypto.randomUUID(),
    epoch: 1,
    tools: [],
    serviceScopes: [],
    toolBudget: 1,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
    jti: crypto.randomUUID(),
  };
}
