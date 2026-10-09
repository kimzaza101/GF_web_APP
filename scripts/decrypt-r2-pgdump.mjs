#!/usr/bin/env node
/** Decrypt one R2 pg_dump artifact to a caller-selected temporary D: path. */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const MAGIC = Buffer.from("GFPGDMP1", "ascii");
const HEADER_BYTES = 8 + 4 + 16 + 12;
const TAG_BYTES = 16;

function parseArgs() {
  const args = new Map();
  for (let index = 2; index < process.argv.length; index += 2) {
    const key = process.argv[index];
    const value = process.argv[index + 1];
    if (!key?.startsWith("--") || !value || args.has(key)) {
      throw new Error(
        "usage: node decrypt-r2-pgdump.mjs --input <encrypted-D-path> --output <temporary-D-path>",
      );
    }
    args.set(key, value);
  }
  const input = path.resolve(args.get("--input") || "");
  const output = path.resolve(args.get("--output") || "");
  if (!/^[D]:\\/i.test(input) || !/^[D]:\\/i.test(output)) {
    throw new Error("input and output must resolve under D:\\");
  }
  const tempRoot = path.resolve("D:/GF_web_APP/.cache/r2-export-tmp");
  if (
    !output.toLowerCase().startsWith(`${tempRoot.toLowerCase()}${path.sep}`)
  ) {
    throw new Error(
      "decrypted plaintext must be written under the temporary D: export directory",
    );
  }
  if (
    !fs.statSync(input).isFile() ||
    input === output ||
    fs.existsSync(output)
  ) {
    throw new Error(
      "encrypted input must exist and output must be a new different path",
    );
  }
  return { input, output };
}

function readHidden(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error(
      "a terminal is required to enter the decryption passphrase safely",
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

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function main() {
  const { input, output } = parseArgs();
  const passphrase = await readHidden("Decryption passphrase: ");
  const artifact = fs.readFileSync(input);
  if (
    artifact.length < HEADER_BYTES + TAG_BYTES ||
    !artifact.subarray(0, 8).equals(MAGIC)
  ) {
    passphrase.fill(0);
    artifact.fill(0);
    throw new Error("unsupported or malformed encrypted dump format");
  }
  const header = artifact.subarray(0, HEADER_BYTES);
  const iterations = header.readUInt32BE(8);
  if (iterations < 100_000 || iterations > 2_000_000) {
    passphrase.fill(0);
    artifact.fill(0);
    throw new Error("KDF work factor outside the accepted range");
  }
  const salt = header.subarray(12, 28);
  const nonce = header.subarray(28, 40);
  const tag = artifact.subarray(HEADER_BYTES, HEADER_BYTES + TAG_BYTES);
  const ciphertext = artifact.subarray(HEADER_BYTES + TAG_BYTES);
  const key = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, "sha256");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  const fd = fs.openSync(output, "wx");
  try {
    fs.writeFileSync(fd, plaintext);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const result = {
    decrypted_file: output,
    decrypted_bytes: plaintext.length,
    decrypted_sha256: sha256(plaintext),
    source_encrypted_sha256: sha256(artifact),
    authentication_tag_verified: true,
  };
  passphrase.fill(0);
  key.fill(0);
  plaintext.fill(0);
  artifact.fill(0);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(`decryption failed: ${error.message}`);
  process.exitCode = 1;
});
