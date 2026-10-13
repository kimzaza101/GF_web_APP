import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const secretPaths = [
  ".env",
  ".env.local",
  "apps/api/.env",
  "apps/client/.env",
  "infra/home-ai-gateway/.env",
].map((relativePath) => path.join(repositoryRoot, relativePath));
const powershell = path.join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
const hasSecretFiles = secretPaths.some(existsSync);

test(
  "runtime secret ACL verifier restricts present environment files",
  { skip: process.platform !== "win32" || !hasSecretFiles },
  () => {
    const result = spawnSync(
      powershell,
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(repositoryRoot, "scripts", "local-secrets-acl.ps1"),
        "-Mode",
        "verify",
      ],
      { cwd: repositoryRoot, encoding: "utf8", timeout: 60_000 },
    );

    assert.equal(
      result.status,
      0,
      `${result.stderr || result.stdout || "Secret ACL verification failed."}`,
    );
    const report = JSON.parse(result.stdout.trim());
    assert.equal(report.verified, true);
    assert.equal(report.mode, "verify");
    assert.ok(report.secret_file_count >= 1);
    assert.equal(report.allowed_principals.length, 3);
  },
);
