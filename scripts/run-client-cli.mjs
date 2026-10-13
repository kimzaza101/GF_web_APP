import { mkdir } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertBuildPath } from "./assert-build-path.mjs";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const clientRoot = path.join(repositoryRoot, "apps", "client");
const tempRoot = path.join(repositoryRoot, ".cache", "angular-temp");
const cliPath = path.join(
  repositoryRoot,
  "node_modules",
  "@angular",
  "cli",
  "bin",
  "ng.js",
);

for (const [directory, label] of [
  [repositoryRoot, "Repository"],
  [clientRoot, "Client workspace"],
  [tempRoot, "Angular temporary directory"],
]) {
  assertBuildPath(directory, label, repositoryRoot);
}

await mkdir(tempRoot, { recursive: true });
const command = process.argv[2];
if (!command) {
  throw new Error("Provide an Angular CLI command, such as build or serve.");
}

const result = spawnSync(
  process.execPath,
  [cliPath, command, ...process.argv.slice(3)],
  {
    cwd: clientRoot,
    env: {
      ...process.env,
      TEMP: tempRoot,
      TMP: tempRoot,
      TMPDIR: tempRoot,
    },
    stdio: "inherit",
  },
);

if (result.error) {
  throw result.error;
}
if (result.signal) {
  process.kill(process.pid, result.signal);
} else {
  process.exitCode = result.status ?? 1;
}
