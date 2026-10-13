import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";

const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });
const testDbPath = path.join(
  testDbDirectory,
  `rev4-system-http-${process.pid}-${crypto.randomUUID()}.db`,
);

test("Rev4 SystemPort is registered in Nest and enforces its HTTP guard", async () => {
  const previousDbPath = process.env.LOCAL_DB_PATH;
  const previousToken = process.env.SYSTEM_INTERNAL_TOKEN;
  const previousGrantKeyId = process.env.REV4_GRANT_KEY_ID;
  const previousGrantPrivateKey = process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64;
  const previousGrantPublicKey = process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
  process.env.LOCAL_DB_PATH = testDbPath;
  delete process.env.SYSTEM_INTERNAL_TOKEN;
  const grantKeys = crypto.generateKeyPairSync("ed25519");
  process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
  process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
    grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
    grantKeys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");

  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { signRev4RunGrant } =
    await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");
  const app = await NestFactory.create(AppModule, { logger: false });

  try {
    await app.init();
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object");
    const endpoint = `http://127.0.0.1:${address.port}/internal/rev4/execute-tool`;

    const unconfigured = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(unconfigured.status, 503);

    process.env.SYSTEM_INTERNAL_TOKEN = crypto
      .randomBytes(32)
      .toString("base64url");
    const unauthorized = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(unauthorized.status, 401);

    const wrongToken = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: "Bearer wrong-token",
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(wrongToken.status, 401);

    const authorized = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(authorized.status, 400);

    const issuedAt = new Date().toISOString();
    const runId = crypto.randomUUID();
    const stepId = crypto.randomUUID();
    const validGrant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId,
      requestId: crypto.randomUUID(),
      ownerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
      epoch: 1,
      tools: ["agenda.today.read"],
      serviceScopes: ["agenda.today.read"],
      toolBudget: 1,
      issuedAt,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    const executeBody = JSON.stringify({
      proposal: {
        runId,
        epoch: 1,
        stepId,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: validGrant,
    });
    const executed = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
        "content-type": "application/json",
      },
      body: executeBody,
    });
    assert.equal(executed.status, 201);
    const receipt = await executed.json();
    assert.equal(receipt.status, "rejected");
    assert.equal(receipt.errorCode, "UNAUTHORIZED");
    assert.equal(receipt.runId, runId);
    assert.equal(receipt.data, undefined);

    const replayed = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
        "content-type": "application/json",
      },
      body: executeBody,
    });
    assert.equal(replayed.status, 201);
    assert.equal((await replayed.json()).errorCode, "UNAUTHORIZED");
  } finally {
    await app.close();
    if (previousDbPath === undefined) delete process.env.LOCAL_DB_PATH;
    else process.env.LOCAL_DB_PATH = previousDbPath;
    if (previousToken === undefined) delete process.env.SYSTEM_INTERNAL_TOKEN;
    else process.env.SYSTEM_INTERNAL_TOKEN = previousToken;
    if (previousGrantKeyId === undefined) delete process.env.REV4_GRANT_KEY_ID;
    else process.env.REV4_GRANT_KEY_ID = previousGrantKeyId;
    if (previousGrantPrivateKey === undefined)
      delete process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64;
    else process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = previousGrantPrivateKey;
    if (previousGrantPublicKey === undefined)
      delete process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
    else process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = previousGrantPublicKey;
  }
});
