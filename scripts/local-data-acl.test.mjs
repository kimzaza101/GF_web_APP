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
const dataRoot = path.join(repositoryRoot, ".local-data");
const powershell = path.join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);

test(
  "local data ACL verifier restricts the existing D: data tree",
  { skip: process.platform !== "win32" || !existsSync(dataRoot) },
  () => {
    const result = spawnSync(
      powershell,
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(repositoryRoot, "scripts", "local-data-acl.ps1"),
        "-Mode",
        "verify",
      ],
      { cwd: repositoryRoot, encoding: "utf8", timeout: 60_000 },
    );

    assert.equal(
      result.status,
      0,
      `${result.stderr || result.stdout || "ACL verification failed."}`,
    );
    const report = JSON.parse(result.stdout.trim());
    assert.equal(report.verified, true);
    assert.equal(report.mode, "verify");
    assert.ok(report.object_count >= 1);
    assert.equal(report.allowed_principals.length, 3);
  },
);
