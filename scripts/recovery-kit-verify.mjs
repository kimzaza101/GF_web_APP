#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MANIFEST_NAME = "recovery-kit-manifest.json";
const SIDECAR_NAME = `${MANIFEST_NAME}.sha256`;
const forbiddenName = /^(?:\.env(?:\..*)?|\.npmrc|\.yarnrc(?:\..*)?)$/iu;
const forbiddenExtension =
  /\.(?:gfrec|dpapi|db|sqlite|sqlite3|sqlcipher|pem|key|pfx|p12|pgdump|enc)$/iu;

export function assertRecoveryKitPath(rawPath, label = "Recovery kit") {
  if (typeof rawPath !== "string" || !path.isAbsolute(rawPath))
    throw new Error(`${label} must be an explicitly absolute path.`);
  const resolved = path.resolve(rawPath);
  if (
    process.platform !== "win32" ||
    path.parse(resolved).root.toLowerCase() !== "d:\\"
  ) {
    throw new Error(`${label} must be an absolute D: path on Windows.`);
  }
  return resolved;
}

export function recoveryKitHash(filePath) {
  const hash = crypto.createHash("sha256");
  const file = fs.openSync(filePath, "r");
  const buffer = Buffer.alloc(1024 * 1024);
  try {
    let bytes;
    while ((bytes = fs.readSync(file, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytes));
    }
    return hash.digest("hex");
  } finally {
    fs.closeSync(file);
  }
}

export function recoveryKitFilePaths(
  root,
  { skipMutableRuntime = false } = {},
) {
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const candidate = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("Recovery kit refuses symbolic links or junctions.");
      }
      if (
        skipMutableRuntime &&
        directory === root &&
        entry.isDirectory() &&
        [".cache", ".local-data"].includes(entry.name)
      )
        continue;
      if (entry.isDirectory()) visit(candidate);
      else if (entry.isFile()) files.push(candidate);
      else
        throw new Error(
          "Recovery kit contains an unsupported filesystem entry.",
        );
    }
  };
  visit(root);
  return files.sort();
}

export function verifyRecoveryKit(rawRoot) {
  const root = assertRecoveryKitPath(
    fs.realpathSync(assertRecoveryKitPath(rawRoot)),
  );
  const manifestPath = path.join(root, MANIFEST_NAME);
  const sidecarPath = path.join(root, SIDECAR_NAME);
  const expectedManifestHash = fs.readFileSync(sidecarPath, "utf8").trim();
  if (
    !/^[a-f0-9]{64}$/u.test(expectedManifestHash) ||
    recoveryKitHash(manifestPath) !== expectedManifestHash
  ) {
    throw new Error("Recovery kit manifest hash does not match its sidecar.");
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (
    manifest.schemaVersion !== 1 ||
    manifest.operation !== "standalone-recovery-kit" ||
    !Array.isArray(manifest.files)
  ) {
    throw new Error("Recovery kit manifest schema is unsupported.");
  }
  const expectedPaths = new Set();
  let totalBytes = 0;
  for (const item of manifest.files) {
    if (
      typeof item.path !== "string" ||
      item.path.includes("\\") ||
      path.isAbsolute(item.path) ||
      item.path
        .split("/")
        .some(
          (segment) => segment === ".." || segment === "." || segment === "",
        )
    ) {
      throw new Error(
        "Recovery kit manifest contains an unsafe relative path.",
      );
    }
    const segments = item.path.split("/");
    if (
      segments.some(
        (segment) =>
          forbiddenName.test(segment) ||
          segment === ".local-data" ||
          segment === ".cache",
      ) ||
      forbiddenExtension.test(item.path)
    ) {
      throw new Error(
        "Recovery kit contains a forbidden data or credential filename.",
      );
    }
    if (expectedPaths.has(item.path))
      throw new Error("Recovery kit manifest contains duplicate paths.");
    expectedPaths.add(item.path);
    const filePath = path.join(root, ...segments);
    const info = fs.lstatSync(filePath);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size !== item.bytes ||
      !/^[a-f0-9]{64}$/u.test(item.sha256) ||
      recoveryKitHash(filePath) !== item.sha256
    ) {
      throw new Error(
        `Recovery kit file does not match the manifest: ${item.path}`,
      );
    }
    const relativeRealPath = path.relative(root, fs.realpathSync(filePath));
    if (
      relativeRealPath === ".." ||
      relativeRealPath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeRealPath)
    ) {
      throw new Error("Recovery kit file resolves outside the kit.");
    }
    totalBytes += info.size;
  }
  const observedPaths = recoveryKitFilePaths(root, { skipMutableRuntime: true })
    .map((file) => path.relative(root, file).replaceAll("\\", "/"))
    .filter(
      (relative) => relative !== MANIFEST_NAME && relative !== SIDECAR_NAME,
    );
  if (
    observedPaths.length !== expectedPaths.size ||
    observedPaths.some((relative) => !expectedPaths.has(relative))
  ) {
    throw new Error("Recovery kit contains missing or unlisted files.");
  }
  const cli = manifest.files.find(
    (item) => item.path === "scripts/local-portable-recovery.mjs",
  );
  if (!cli || cli.sha256 !== manifest.cliSourceSha256)
    throw new Error("Recovery kit CLI provenance does not match the manifest.");
  return {
    operation: "standalone-recovery-kit-verification",
    kitRoot: root,
    fileCount: expectedPaths.size,
    totalBytes,
    manifestSha256: expectedManifestHash,
    cliSourceSha256: cli.sha256,
    sourceLayoutPreserved: true,
    fileHashesMatch: true,
    linksPresent: false,
    environmentDatabaseKeyArchiveFilesPresent: false,
    runtime: manifest.runtime,
    approvedSupabaseUrl: manifest.approvedSupabaseUrl,
    moduleImportProbeRequired: true,
    mutableRuntimeRootsExcludedFromImmutableManifest: [".cache", ".local-data"],
    archiveOrOwnerDatabaseOpened: false,
    remoteCallMade: false,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    const rawRoot =
      process.argv[2] ||
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    process.stdout.write(`${JSON.stringify(verifyRecoveryKit(rawRoot))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
