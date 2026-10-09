#!/usr/bin/env node
/** Encrypt a pg_dump archive with AES-256-GCM and a terminal-only passphrase. */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const MAGIC = Buffer.from("GFPGDMP1", "ascii");
const ITERATIONS = 600_000;
const HEADER_BYTES = 8 + 4 + 16 + 12;

function parseArgs() {
  const pairs = new Map();
  for (let index = 2; index < process.argv.length; index += 2) {
    const key = process.argv[index];
    const value = process.argv[index + 1];
    if (!key?.startsWith("--") || !value || pairs.has(key)) {
      throw new Error(
        "usage: node encrypt-r2-pgdump.mjs --input <D-path> --output <D-path>",
      );
    }
    pairs.set(key, value);
  }
  const input = path.resolve(pairs.get("--input") || "");
  const output = path.resolve(pairs.get("--output") || "");
  if (!/^[D]:\\/i.test(input) || !/^[D]:\\/i.test(output)) {
    throw new Error("input and output must resolve under D:\\");
  }
  if (input === output || !fs.statSync(input).isFile()) {
    throw new Error("input must be a regular file and differ from output");
  }
  if (fs.existsSync(output) || fs.existsSync(`${output}.sha256`)) {
    throw new Error("refusing to overwrite an existing encrypted artifact");
  }
  return { input, output };
}

function readHidden(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error(
      "a terminal is required to enter the encryption passphrase safely",
    );
  }
  return new Promise((resolve, reject) => {
    const bytes = [];
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const finish = (error) => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(Buffer.from(bytes));
    };
    const onData = (chunk) => {
      for (const byte of chunk) {
        if (byte === 3) return finish(new Error("cancelled"));
        if (byte === 13 || byte === 10) return finish();
        if (byte === 8 || byte === 127) bytes.pop();
        else if (byte >= 32) bytes.push(byte);
      }
    };
    process.stdin.on("data", onData);
  });
}

function deriveKey(passphrase, salt) {
  return crypto.pbkdf2Sync(passphrase, salt, ITERATIONS, 32, "sha256");
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function main() {
  const { input, output } = parseArgs();
  const first = await readHidden("Encryption passphrase (16+ characters): ");
  const second = await readHidden("Confirm passphrase: ");
  const matches =
    first.length === second.length && crypto.timingSafeEqual(first, second);
  if (first.length < 16 || !matches) {
    first.fill(0);
    second.fill(0);
    throw new Error("passphrases must match and contain at least 16 bytes");
  }

  const plaintext = fs.readFileSync(input);
  const plaintextHash = sha256(plaintext);
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header, 0);
  header.writeUInt32BE(ITERATIONS, 8);
  salt.copy(header, 12);
  nonce.copy(header, 28);
  const key = deriveKey(first, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(header);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const verifier = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  verifier.setAAD(header);
  verifier.setAuthTag(tag);
  const recovered = Buffer.concat([
    verifier.update(ciphertext),
    verifier.final(),
  ]);
  if (sha256(recovered) !== plaintextHash) {
    throw new Error("in-memory encryption verification failed");
  }

  const artifact = Buffer.concat([header, tag, ciphertext]);
  const fd = fs.openSync(output, "wx");
  try {
    fs.writeFileSync(fd, artifact);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const artifactHash = sha256(artifact);
  const sidecarFd = fs.openSync(`${output}.sha256`, "wx");
  try {
    fs.writeFileSync(
      sidecarFd,
      `${artifactHash}  ${path.basename(output)}\n`,
      "utf8",
    );
    fs.fsyncSync(sidecarFd);
  } finally {
    fs.closeSync(sidecarFd);
  }

  first.fill(0);
  second.fill(0);
  key.fill(0);
  plaintext.fill(0);
  recovered.fill(0);
  ciphertext.fill(0);
  artifact.fill(0);
  console.log(
    JSON.stringify(
      {
        encryption: "AES-256-GCM",
        kdf: "PBKDF2-HMAC-SHA256",
        kdf_iterations: ITERATIONS,
        encrypted_file: output,
        encrypted_bytes: fs.statSync(output).size,
        encrypted_sha256: artifactHash,
        plaintext_roundtrip_verified: true,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(`encryption failed: ${error.message}`);
  process.exitCode = 1;
});
