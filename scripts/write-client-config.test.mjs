import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sourceScript = path.join(
  workspaceRoot,
  "scripts",
  "write-client-config.mjs",
);
const temporaryParent = path.join(workspaceRoot, ".cache", "tmp");

test("client config generator forwards optional document RAG policy on Vercel", () => {
  mkdirSync(temporaryParent, { recursive: true });
  const fixtureRoot = mkdtempSync(path.join(temporaryParent, "client-config-"));
  const fixtureScript = path.join(
    fixtureRoot,
    "scripts",
    "write-client-config.mjs",
  );
  const examplePath = path.join(fixtureRoot, "apps", "client", ".env.example");
  const outputPath = path.join(
    fixtureRoot,
    "apps",
    "client",
    "src",
    "assets",
    "runtime-config.json",
  );
  mkdirSync(path.dirname(fixtureScript), { recursive: true });
  mkdirSync(path.dirname(examplePath), { recursive: true });
  writeFileSync(fixtureScript, readFileSync(sourceScript));
  writeFileSync(
    examplePath,
    [
      "API_BASE_URL=https://api.example.test",
      "SUPABASE_URL=https://project.example.test",
      "SUPABASE_PUBLISHABLE_KEY=public-test-key",
      "AUTH_REDIRECT_URL=https://app.example.test/auth/callback",
      "NATIVE_AUTH_REDIRECT_URL=app.gfweb.secretary://auth/callback",
      "SYSTEM_DATA_BACKEND=local",
      "SYSTEM_MEMORY_ENABLED=false",
      "SYSTEM_FILE_STORAGE_ENABLED=false",
      "SYSTEM_DOCUMENT_RAG_ENABLED=false",
      "SYSTEM_AUDIO_ENABLED=false",
      "REMOTE_RELAY_ENABLED=true",
      "PUBLIC_SIGNUP_ENABLED=false",
      "",
    ].join("\n"),
  );

  const baseEnvironment = { ...process.env, VERCEL: "1" };
  for (const key of [
    "API_BASE_URL",
    "SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "AUTH_REDIRECT_URL",
    "NATIVE_AUTH_REDIRECT_URL",
    "SYSTEM_DATA_BACKEND",
    "SYSTEM_MEMORY_ENABLED",
    "SYSTEM_FILE_STORAGE_ENABLED",
    "SYSTEM_AUDIO_ENABLED",
    "REMOTE_RELAY_ENABLED",
    "PUBLIC_SIGNUP_ENABLED",
    "SYSTEM_DOCUMENT_RAG_ENABLED",
  ]) {
    delete baseEnvironment[key];
  }
  Object.assign(baseEnvironment, {
    API_BASE_URL: "https://api.example.test",
    SUPABASE_URL: "https://project.example.test",
    SUPABASE_PUBLISHABLE_KEY: "public-test-key",
    AUTH_REDIRECT_URL: "https://app.example.test/auth/callback",
    NATIVE_AUTH_REDIRECT_URL: "app.gfweb.secretary://auth/callback",
    SYSTEM_DATA_BACKEND: "local",
    SYSTEM_MEMORY_ENABLED: "false",
    SYSTEM_FILE_STORAGE_ENABLED: "false",
    SYSTEM_AUDIO_ENABLED: "false",
    REMOTE_RELAY_ENABLED: "true",
    PUBLIC_SIGNUP_ENABLED: "false",
  });

  const runGenerator = (environment) =>
    spawnSync(process.execPath, [fixtureScript], {
      cwd: fixtureRoot,
      env: environment,
      encoding: "utf8",
      windowsHide: true,
    });

  const withinWorkspace = path.relative(temporaryParent, fixtureRoot);
  try {
    const defaultResult = runGenerator(baseEnvironment);
    assert.equal(defaultResult.status, 0, defaultResult.stderr);
    assert.equal(
      JSON.parse(readFileSync(outputPath, "utf8")).systemDocumentRagEnabled,
      false,
    );

    const enabledResult = runGenerator({
      ...baseEnvironment,
      SYSTEM_DOCUMENT_RAG_ENABLED: "true",
    });
    assert.equal(enabledResult.status, 0, enabledResult.stderr);
    assert.equal(
      JSON.parse(readFileSync(outputPath, "utf8")).systemDocumentRagEnabled,
      true,
    );

    const invalidResult = runGenerator({
      ...baseEnvironment,
      SYSTEM_DOCUMENT_RAG_ENABLED: "sometimes",
    });
    assert.notEqual(invalidResult.status, 0);
    assert.match(
      invalidResult.stderr,
      /SYSTEM_DOCUMENT_RAG_ENABLED must be true or false/u,
    );
  } finally {
    if (
      withinWorkspace &&
      !withinWorkspace.startsWith(`..${path.sep}`) &&
      withinWorkspace !== ".." &&
      !path.isAbsolute(withinWorkspace)
    ) {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  }
});
