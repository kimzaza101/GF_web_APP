import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const NVIDIA_SMI_TIMEOUT_MS = 1_500;
const NVIDIA_QUERY = [
  "--query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu",
  "--format=csv,noheader,nounits",
];

function unavailable(reason) {
  return { status: "unavailable", reason, devices: [] };
}

function splitCsvRow(line) {
  const fields = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      fields.push(field.trim());
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) return null;
  fields.push(field.trim());
  return fields;
}

function parseMemoryMiB(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseUtilization(value) {
  if (value === "[N/A]" || value === "N/A") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100
    ? parsed
    : undefined;
}

export function parseGpuQueryOutput(stdout) {
  if (typeof stdout !== "string") return unavailable("invalid-response");
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return unavailable("no-devices");

  const devices = [];
  for (const line of lines) {
    const fields = splitCsvRow(line);
    if (!fields || fields.length !== 5) return unavailable("invalid-response");
    const [name, total, used, free, utilization] = fields;
    const totalMiB = parseMemoryMiB(total);
    const usedMiB = parseMemoryMiB(used);
    const freeMiB = parseMemoryMiB(free);
    const utilizationPercent = parseUtilization(utilization);

    if (
      !name ||
      name.length > 128 ||
      totalMiB === null ||
      totalMiB === 0 ||
      usedMiB === null ||
      usedMiB > totalMiB ||
      freeMiB === null ||
      freeMiB > totalMiB ||
      utilizationPercent === undefined
    ) {
      return unavailable("invalid-response");
    }

    devices.push({
      name,
      memoryTotalMiB: totalMiB,
      memoryUsedMiB: usedMiB,
      memoryFreeMiB: freeMiB,
      utilizationPercent,
    });
  }

  return { status: "available", devices };
}

export async function collectGpuResources({
  execFileImpl = execFileAsync,
  platform = process.platform,
} = {}) {
  const executable = platform === "win32" ? "nvidia-smi.exe" : "nvidia-smi";
  try {
    const { stdout } = await execFileImpl(executable, NVIDIA_QUERY, {
      timeout: NVIDIA_SMI_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      windowsHide: true,
    });
    return parseGpuQueryOutput(stdout);
  } catch {
    return unavailable("probe-failed");
  }
}
