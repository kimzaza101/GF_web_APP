import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const windowsOnD =
  process.platform === "win32" && /^[dD]:\\/u.test(projectRoot);
const scriptPath = path.join(
  projectRoot,
  "scripts",
  "manage-android-release-keystore.ps1",
);

for (const mode of ["InitOrVerify", "BuildSignedRelease"]) {
  for (const existingName of [
    "android-release.keystore",
    "android-release-keystore.dpapi.json",
  ]) {
    test(
      `Android ${mode} preserves an existing ${existingName} when its companion is missing`,
      { skip: !windowsOnD },
      () => {
        const fixtureRoot = path.join(projectRoot, ".cache");
        fs.mkdirSync(fixtureRoot, { recursive: true });
        const workspace = fs.mkdtempSync(
          path.join(fixtureRoot, "android-key-state-"),
        );
        const fixtureScripts = path.join(workspace, "scripts");
        const signingDirectory = path.join(
          workspace,
          ".local-data",
          "android-user",
        );
        fs.mkdirSync(fixtureScripts, { recursive: true });
        fs.mkdirSync(signingDirectory, { recursive: true });
        const isolatedScript = path.join(
          fixtureScripts,
          path.basename(scriptPath),
        );
        fs.copyFileSync(scriptPath, isolatedScript);
        const existingPath = path.join(signingDirectory, existingName);
        const sentinel = Buffer.from(
          `synthetic existing signing file: ${existingName}`,
        );
        fs.writeFileSync(existingPath, sentinel, { flag: "wx" });
        try {
          const powershell = path.join(
            process.env.SystemRoot ?? "C:\\Windows",
            "System32",
            "WindowsPowerShell",
            "v1.0",
            "powershell.exe",
          );
          const result = spawnSync(
            powershell,
            [
              "-NoProfile",
              "-NonInteractive",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              isolatedScript,
              "-Mode",
              mode,
            ],
            {
              cwd: workspace,
              encoding: "utf8",
              timeout: 15_000,
              env: { ...process.env, TEMP: workspace, TMP: workspace },
            },
          );
          assert.ifError(result.error);
          assert.notEqual(
            result.status,
            0,
            "incomplete key custody must fail closed",
          );
          assert.match(
            `${result.stdout}${result.stderr}`,
            /Release signing files are incomplete/u,
          );
          assert.deepEqual(
            fs.readFileSync(existingPath),
            sentinel,
            "the existing signing material must stay byte-identical",
          );
          assert.deepEqual(
            fs.readdirSync(signingDirectory),
            [existingName],
            "must not create a replacement key or DPAPI file",
          );
        } finally {
          const resolved = path.resolve(workspace);
          assert.ok(
            resolved.startsWith(`${path.resolve(fixtureRoot)}${path.sep}`),
          );
          fs.rmSync(resolved, { recursive: true, force: true });
        }
      },
    );
  }
}
