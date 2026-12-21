import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { recoveryKitHash, verifyRecoveryKit } from "./recovery-kit-verify.mjs";

const workspace = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const fixtureParent = path.join(workspace, ".cache", "test-dbs");

function fixture(callback) {
  fs.mkdirSync(fixtureParent, { recursive: true });
  const root = fs.mkdtempSync(path.join(fixtureParent, "recovery-kit-"));
  const cliPath = path.join(root, "scripts", "local-portable-recovery.mjs");
  fs.mkdirSync(path.dirname(cliPath));
  fs.writeFileSync(cliPath, "export const fixture = true;\n");
  const files = [
    {
      path: "scripts/local-portable-recovery.mjs",
      bytes: fs.statSync(cliPath).size,
      sha256: recoveryKitHash(cliPath),
    },
  ];
  const manifest = {
    schemaVersion: 1,
    operation: "standalone-recovery-kit",
    cliSourceSha256: files[0].sha256,
    files,
  };
  const publishManifest = () => {
    const file = path.join(root, "recovery-kit-manifest.json");
    fs.writeFileSync(file, JSON.stringify(manifest));
    fs.writeFileSync(`${file}.sha256`, `${recoveryKitHash(file)}\n`);
  };
  publishManifest();
  try {
    return callback({ root, cliPath, manifest, publishManifest });
  } finally {
    const relative = path.relative(fixtureParent, fs.realpathSync(root));
    assert.ok(
      relative.startsWith("recovery-kit-") && !relative.includes(path.sep),
    );
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test(
  "recovery kit verifier rejects tampered and unlisted tool files",
  { skip: process.platform !== "win32" },
  () => {
    fixture(({ root, cliPath }) => {
      assert.equal(verifyRecoveryKit(root).fileHashesMatch, true);
      fs.appendFileSync(cliPath, "// changed\n");
      assert.throws(
        () => verifyRecoveryKit(root),
        /does not match the manifest/u,
      );
    });
    fixture(({ root }) => {
      fs.writeFileSync(
        path.join(root, "unlisted.js"),
        "export const unlisted = true;\n",
      );
      assert.throws(() => verifyRecoveryKit(root), /missing or unlisted/u);
    });
  },
);

test(
  "recovery kit verifier rejects credential paths and path traversal even with matching sidecar",
  { skip: process.platform !== "win32" },
  () => {
    for (const forbiddenPath of [
      "apps/api/.env",
      "keys/database.dpapi",
      "archive.gfrec",
      "../outside.js",
    ]) {
      fixture(({ root, manifest, publishManifest }) => {
        manifest.files.push({
          path: forbiddenPath,
          bytes: 1,
          sha256: crypto.createHash("sha256").update("x").digest("hex"),
        });
        publishManifest();
        assert.throws(() => verifyRecoveryKit(root), /forbidden|unsafe/u);
      });
    }
  },
);

test(
  "recovery kit mutable runtime files do not change immutable inventory",
  { skip: process.platform !== "win32" },
  () => {
    fixture(({ root }) => {
      for (const directory of [".cache", ".local-data"]) {
        fs.mkdirSync(path.join(root, directory));
        fs.writeFileSync(
          path.join(root, directory, "fixture-runtime-marker.txt"),
          "synthetic runtime marker",
        );
      }
      assert.equal(verifyRecoveryKit(root).fileCount, 1);
    });
  },
);

test(
  "recovery kit module guard blocks out-of-kit imports and tampered modules before execution",
  { skip: process.platform !== "win32" },
  () => {
    fixture(({ root, cliPath, manifest, publishManifest }) => {
      const guardPath = path.join(root, "scripts", "recovery-kit-guard.mjs");
      fs.copyFileSync(
        path.join(workspace, "scripts", "recovery-kit-guard.mjs"),
        guardPath,
      );
      manifest.files.push({
        path: "scripts/recovery-kit-guard.mjs",
        bytes: fs.statSync(guardPath).size,
        sha256: recoveryKitHash(guardPath),
      });
      publishManifest();
      const outsideProbe = path.join(
        fixtureParent,
        `recovery-outside-${crypto.randomUUID()}.mjs`,
      );
      try {
        fs.writeFileSync(
          outsideProbe,
          "process.stdout.write('OUTSIDE_EXECUTED');\n",
        );
        const outside = spawnSync(
          process.execPath,
          ["--import", pathToFileURL(guardPath).href, outsideProbe],
          { encoding: "utf8", windowsHide: true },
        );
        assert.notEqual(outside.status, 0);
        assert.match(outside.stderr, /resolved outside the kit/u);
        assert.equal(outside.stdout.includes("OUTSIDE_EXECUTED"), false);
        fs.writeFileSync(
          cliPath,
          "process.stdout.write('TAMPERED_EXECUTED');\n",
        );
        const tampered = spawnSync(
          process.execPath,
          ["--import", pathToFileURL(guardPath).href, cliPath],
          { encoding: "utf8", windowsHide: true },
        );
        assert.notEqual(tampered.status, 0);
        assert.match(tampered.stderr, /differs from its manifest/u);
        assert.equal(tampered.stdout.includes("TAMPERED_EXECUTED"), false);
      } finally {
        fs.rmSync(outsideProbe, { force: true });
      }
    });
  },
);
