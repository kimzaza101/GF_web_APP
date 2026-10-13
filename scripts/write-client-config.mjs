import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const clientRoot = path.join(workspaceRoot, "apps", "client");
const configPath = path.join(
  clientRoot,
  "src",
  "assets",
  "runtime-config.json",
);
const keys = [
  "API_BASE_URL",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "AUTH_REDIRECT_URL",
  "NATIVE_AUTH_REDIRECT_URL",
  "SYSTEM_DATA_BACKEND",
  "SYSTEM_MEMORY_ENABLED",
  "SYSTEM_FILE_STORAGE_ENABLED",
  "SYSTEM_DOCUMENT_RAG_ENABLED",
  "SYSTEM_AUDIO_ENABLED",
  "REMOTE_RELAY_ENABLED",
  "PUBLIC_SIGNUP_ENABLED",
];
const optionalVercelKeys = new Set(["SYSTEM_DOCUMENT_RAG_ENABLED"]);
const localHttpHosts = new Set(["localhost", "127.0.0.1", "::1", "10.0.2.2"]);

function parseEnv(source) {
  const values = new Map();
  for (const line of source.split(/\r?\n/u)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/u);
    if (!match) continue;
    let value = match[2];
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values.set(match[1], value);
  }
  return values;
}

async function readOptionalEnv(filePath) {
  try {
    return parseEnv(await readFile(filePath, "utf8"));
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return new Map();
    }
    throw error;
  }
}

function resolveUrl(value, name, protocols) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }
  if (
    !protocols.includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    (parsed.protocol === "http:" &&
      !localHttpHosts.has(parsed.hostname.replace(/^\[|\]$/gu, "")))
  ) {
    throw new Error(
      `${name} must use HTTPS, or local HTTP for development, and cannot contain credentials.`,
    );
  }
  return parsed.toString().replace(/\/$/u, "");
}

function rejectPrivilegedKey(key) {
  if (key.startsWith("sb_secret_")) {
    throw new Error(
      "SUPABASE_PUBLISHABLE_KEY cannot contain a secret API key.",
    );
  }
  const parts = key.split(".");
  if (parts.length !== 3) return;
  try {
    const claims = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    if (
      claims &&
      typeof claims === "object" &&
      claims.role === "service_role"
    ) {
      throw new Error(
        "SUPABASE_PUBLISHABLE_KEY cannot contain a service-role JWT.",
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("service-role"))
      throw error;
  }
}

const exampleValues = await readOptionalEnv(
  path.join(clientRoot, ".env.example"),
);
const localValues = await readOptionalEnv(path.join(clientRoot, ".env"));
const isVercelBuild = process.env.VERCEL === "1";
if (isVercelBuild) {
  const missingKeys = keys.filter(
    (key) => !optionalVercelKeys.has(key) && !process.env[key]?.trim(),
  );
  if (missingKeys.length > 0) {
    throw new Error(
      `Vercel builds require explicit runtime configuration: ${missingKeys.join(", ")}.`,
    );
  }
}
const configuration = Object.fromEntries(
  keys.map((key) => [
    key,
    isVercelBuild
      ? process.env[key]?.trim() || exampleValues.get(key) || ""
      : process.env[key]?.trim() ||
        localValues.get(key) ||
        exampleValues.get(key) ||
        "",
  ]),
);

const supabaseUrl = resolveUrl(configuration.SUPABASE_URL, "SUPABASE_URL", [
  "https:",
  "http:",
]);
const apiBaseUrl = resolveUrl(configuration.API_BASE_URL, "API_BASE_URL", [
  "https:",
  "http:",
]);
const webAuthRedirectUrl = resolveUrl(
  configuration.AUTH_REDIRECT_URL,
  "AUTH_REDIRECT_URL",
  ["https:", "http:"],
);
const nativeAuthRedirectUrl = new URL(configuration.NATIVE_AUTH_REDIRECT_URL);
if (!nativeAuthRedirectUrl.protocol.endsWith(":")) {
  throw new Error(
    "NATIVE_AUTH_REDIRECT_URL must use an application URL scheme.",
  );
}
rejectPrivilegedKey(configuration.SUPABASE_PUBLISHABLE_KEY);
const systemDataBackend = configuration.SYSTEM_DATA_BACKEND?.trim() || "local";
if (systemDataBackend !== "supabase" && systemDataBackend !== "local") {
  throw new Error("SYSTEM_DATA_BACKEND must be supabase or local.");
}
const systemMemoryEnabledValue =
  configuration.SYSTEM_MEMORY_ENABLED?.trim().toLowerCase() || "false";
if (
  systemMemoryEnabledValue !== "true" &&
  systemMemoryEnabledValue !== "false"
) {
  throw new Error("SYSTEM_MEMORY_ENABLED must be true or false.");
}
const systemFileStorageEnabledValue =
  configuration.SYSTEM_FILE_STORAGE_ENABLED?.trim().toLowerCase() || "false";
if (
  systemFileStorageEnabledValue !== "true" &&
  systemFileStorageEnabledValue !== "false"
) {
  throw new Error("SYSTEM_FILE_STORAGE_ENABLED must be true or false.");
}
const systemDocumentRagEnabledValue =
  configuration.SYSTEM_DOCUMENT_RAG_ENABLED?.trim().toLowerCase() || "false";
if (
  systemDocumentRagEnabledValue !== "true" &&
  systemDocumentRagEnabledValue !== "false"
) {
  throw new Error("SYSTEM_DOCUMENT_RAG_ENABLED must be true or false.");
}
const systemAudioEnabledValue =
  configuration.SYSTEM_AUDIO_ENABLED?.trim().toLowerCase() || "false";
if (systemAudioEnabledValue !== "true" && systemAudioEnabledValue !== "false") {
  throw new Error("SYSTEM_AUDIO_ENABLED must be true or false.");
}
const remoteRelayEnabledValue =
  configuration.REMOTE_RELAY_ENABLED?.trim().toLowerCase() || "false";
if (remoteRelayEnabledValue !== "true" && remoteRelayEnabledValue !== "false") {
  throw new Error("REMOTE_RELAY_ENABLED must be true or false.");
}
const publicSignupEnabledValue =
  configuration.PUBLIC_SIGNUP_ENABLED?.trim().toLowerCase() || "false";
if (
  publicSignupEnabledValue !== "true" &&
  publicSignupEnabledValue !== "false"
) {
  throw new Error("PUBLIC_SIGNUP_ENABLED must be true or false.");
}

const output = {
  apiBaseUrl,
  supabaseUrl,
  supabasePublishableKey: configuration.SUPABASE_PUBLISHABLE_KEY,
  webAuthRedirectUrl,
  nativeAuthRedirectUrl: nativeAuthRedirectUrl.toString(),
  systemDataBackend,
  systemMemoryEnabled: systemMemoryEnabledValue === "true",
  systemFileStorageEnabled: systemFileStorageEnabledValue === "true",
  systemDocumentRagEnabled: systemDocumentRagEnabledValue === "true",
  systemAudioEnabled: systemAudioEnabledValue === "true",
  remoteRelayEnabled: remoteRelayEnabledValue === "true",
  publicSignupEnabled: publicSignupEnabledValue === "true",
};

await mkdir(path.dirname(configPath), { recursive: true });
await writeFile(configPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
process.stdout.write("Generated the client runtime config.\n");
