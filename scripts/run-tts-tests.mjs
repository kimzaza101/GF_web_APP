import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const localPython = path.join(
  root,
  "infra",
  "tts-service",
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
// Keep the default suite isolated from `voices/dataset`, which may contain
// owner-provided audio. STT dataset/UI checks need their own synthetic fixture
// harness before they can be included here.
const safeTestFiles = [
  "infra/tts-service/app/tests/test_api.py",
  "infra/tts-service/app/tests/test_audio_cache.py",
  "infra/tts-service/app/tests/test_chunker.py",
  "infra/tts-service/app/tests/test_engine_fallback.py",
  "infra/tts-service/app/tests/test_f5_adapter.py",
  "infra/tts-service/app/tests/test_f5_assets.py",
  "infra/tts-service/app/tests/test_f5_reference.py",
  "infra/tts-service/app/tests/test_queue.py",
];
const args = ["-m", "pytest", ...safeTestFiles, "-v"];

function run(command, commandArgs) {
  return spawnSync(command, commandArgs, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  });
}

function show(result) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
}

if (existsSync(localPython)) {
  const result = run(localPython, args);
  show(result);
  process.exit(result.status ?? 1);
}

const pythonCommands =
  process.platform === "win32" ? ["py", "python"] : ["python3", "python"];
for (const command of pythonCommands) {
  const result = run(command, args);
  if (result.error?.code === "ENOENT") continue;
  show(result);
  if (result.status === 0) process.exit(0);
  if (!result.stderr.includes("No module named pytest")) {
    process.exit(result.status ?? 1);
  }
}

const pytestCommand = process.platform === "win32" ? "pytest.exe" : "pytest";
const fallback = run(pytestCommand, ["infra/tts-service/app/tests", "-v"]);
show(fallback);
process.exit(fallback.status ?? 1);
