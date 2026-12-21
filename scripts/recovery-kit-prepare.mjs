#!/usr/bin/env node
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assertRecoveryKitPath,
  recoveryKitFilePaths,
  recoveryKitHash,
  verifyRecoveryKit,
} from "./recovery-kit-verify.mjs";

const WORKSPACE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const APPROVED_SUPABASE_URL = "https://urkhlsfhbxuwsdtshpfb.supabase.co";
const EXCLUDED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".cache",
  ".local-data",
  "test",
  "tests",
  "__tests__",
  "example",
  "examples",
  "bench",
  "benchmark",
  "benchmarks",
  "coverage",
]);
const RUNTIME_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".node",
  ".wasm",
  ".dll",
  ".so",
  ".dylib",
]);
const SUPPORT_SCRIPTS = [
  "protect-local-db-key.ps1",
  "protect-rev4-grant-keyring.ps1",
  "run-portable-recovery-child.ps1",
  "recovery-kit-guard.mjs",
  "recovery-kit-probe.mjs",
  "recovery-kit-verify.mjs",
];

function within(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function packageName(specifier) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function findPackageRoot(name, parent) {
  const require = createRequire(path.join(parent, "package.json"));
  let entry;
  try {
    entry = require.resolve(`${name}/package.json`);
  } catch {
    entry = require.resolve(name);
  }
  let directory = path.dirname(fs.realpathSync(entry));
  while (true) {
    const manifestPath = path.join(directory, "package.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (manifest.name === name) return { directory, manifest };
    }
    const parentDirectory = path.dirname(directory);
    if (parentDirectory === directory)
      throw new Error(`Cannot identify installed runtime package: ${name}`);
    directory = parentDirectory;
  }
}

function runtimePackageFiles(root, name) {
  const result = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      const candidate = path.join(directory, entry.name);
      if (entry.isSymbolicLink())
        throw new Error(`Runtime package contains a link: ${name}`);
      if (entry.isDirectory()) visit(candidate);
      else if (entry.isFile()) {
        const relative = path.relative(root, candidate).replaceAll("\\", "/");
        const extension = path.extname(entry.name).toLowerCase();
        if (
          name === "better-sqlite3-multiple-ciphers" &&
          extension === ".node" &&
          relative !== `prebuilds/${process.platform}-${process.arch}.node`
        )
          continue;
        if (
          RUNTIME_EXTENSIONS.has(extension) ||
          /^(?:LICENSE|LICENCE|COPYING|NOTICE)(?:[.-].*)?$/iu.test(entry.name)
        )
          result.push(candidate);
      }
    }
  };
  visit(root);
  return result;
}

export async function prepareRecoveryKit({ destination, expectedCliSha256 }) {
  const [majorVersion, minorVersion] = process.versions.node
    .split(".")
    .map(Number);
  if (majorVersion !== 24 || minorVersion < 15 || process.arch !== "x64")
    throw new Error(
      "Recovery kit preparation requires the current Windows x64 Node 24.15+ profile.",
    );
  const target = assertRecoveryKitPath(destination, "Recovery kit destination");
  if (within(WORKSPACE, target) || within(target, WORKSPACE))
    throw new Error("Recovery kit must be outside the original workspace.");
  if (fs.existsSync(target))
    throw new Error(
      "Recovery kit refuses to overwrite an existing destination.",
    );
  if (!/^[a-f0-9]{64}$/u.test(expectedCliSha256 || ""))
    throw new Error("An expected finalized CLI SHA-256 is required.");
  const cliPath = path.join(
    WORKSPACE,
    "scripts",
    "local-portable-recovery.mjs",
  );
  if (recoveryKitHash(cliPath) !== expectedCliSha256)
    throw new Error(
      "Recovery CLI source is not at the expected finalized hash.",
    );
  const { build } = await import("esbuild");
  const graph = await build({
    absWorkingDir: WORKSPACE,
    entryPoints: ["scripts/local-portable-recovery.mjs"],
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    write: false,
    metafile: true,
    logLevel: "silent",
  });
  if (graph.warnings.length)
    throw new Error(
      "Recovery source graph produced unresolved build warnings.",
    );
  const sources = new Map();
  const addSource = (source, relative) => {
    const realSource = fs.realpathSync(source);
    if (
      !within(WORKSPACE, realSource) &&
      realSource !== fs.realpathSync(process.execPath)
    )
      throw new Error(
        "Recovery kit source resolves outside approved tool locations.",
      );
    if (!fs.statSync(realSource).isFile())
      throw new Error("Recovery kit source is not a regular file.");
    if (sources.has(relative) && sources.get(relative).source !== realSource)
      throw new Error("Recovery kit contains conflicting dependency paths.");
    sources.set(relative, {
      source: realSource,
      sha256: recoveryKitHash(realSource),
    });
  };
  for (const input of Object.keys(graph.metafile.inputs)) {
    const relative = input.replaceAll("\\", "/");
    if (
      relative !== "scripts/local-portable-recovery.mjs" &&
      !relative.startsWith("apps/api/dist/")
    )
      throw new Error(
        "Recovery CLI imports a local source outside the approved recovery graph.",
      );
    addSource(path.join(WORKSPACE, input), relative);
  }
  for (const script of SUPPORT_SCRIPTS)
    addSource(path.join(WORKSPACE, "scripts", script), `scripts/${script}`);
  const directRuntimePackages = [
    ...new Set(
      Object.values(graph.metafile.outputs).flatMap((output) =>
        output.imports
          .filter((item) => item.external && !isBuiltin(item.path))
          .map((item) => packageName(item.path)),
      ),
    ),
  ].sort();
  const pending = directRuntimePackages.map((name) => ({
    name,
    parent: WORKSPACE,
  }));
  const visited = new Map();
  const omittedOptionalPackages = [];
  while (pending.length) {
    const { name, parent, optional = false } = pending.shift();
    let resolved;
    try {
      resolved = findPackageRoot(name, parent);
    } catch (error) {
      if (optional && error.code === "MODULE_NOT_FOUND") {
        omittedOptionalPackages.push(name);
        continue;
      }
      throw error;
    }
    const { directory, manifest } = resolved;
    if (visited.has(directory)) continue;
    let packageTarget;
    if (name === "@secretary/contracts")
      packageTarget = "node_modules/@secretary/contracts";
    else {
      const relative = path
        .relative(WORKSPACE, directory)
        .replaceAll("\\", "/");
      if (!relative.startsWith("node_modules/"))
        throw new Error(
          "Recovery runtime dependency is outside workspace node_modules.",
        );
      packageTarget = relative;
    }
    visited.set(directory, {
      name,
      version: manifest.version,
      destination: packageTarget,
    });
    for (const file of runtimePackageFiles(directory, name)) {
      const relative = path.relative(directory, file).replaceAll("\\", "/");
      if (
        name === "@secretary/contracts" &&
        relative !== "package.json" &&
        !relative.startsWith("dist/") &&
        !relative.startsWith("schemas/")
      )
        continue;
      addSource(file, `${packageTarget}/${relative}`);
    }
    const dependencies = {
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    };
    for (const dependency of Object.keys(dependencies).sort()) {
      const isOptional = Boolean(
        manifest.optionalDependencies?.[dependency] ||
        manifest.peerDependenciesMeta?.[dependency]?.optional,
      );
      pending.push({
        name: dependency,
        parent: directory,
        optional: isOptional,
      });
    }
  }
  addSource(process.execPath, "runtime/node.exe");
  const packageJson = {
    name: "gf-standalone-recovery-kit",
    private: true,
    type: "module",
    version: "1.0.0",
  };
  const parent = path.dirname(target);
  fs.mkdirSync(parent, { recursive: true });
  const realParent = fs.realpathSync(parent);
  if (within(WORKSPACE, realParent) || within(realParent, WORKSPACE))
    throw new Error(
      "Recovery kit parent resolves into the original workspace.",
    );
  if (path.parse(realParent).root.toLowerCase() !== "d:\\")
    throw new Error("Recovery kit parent resolves outside D:.");
  const stage = path.join(
    realParent,
    `${path.basename(target)}.partial-${crypto.randomUUID()}`,
  );
  fs.mkdirSync(stage);
  try {
    for (const [relative, item] of [...sources].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const output = path.join(stage, ...relative.split("/"));
      fs.mkdirSync(path.dirname(output), { recursive: true });
      fs.copyFileSync(item.source, output, fs.constants.COPYFILE_EXCL);
      if (
        recoveryKitHash(output) !== item.sha256 ||
        recoveryKitHash(item.source) !== item.sha256
      )
        throw new Error(
          "Recovery source changed during preparation; discard this kit and rebuild after finalization.",
        );
    }
    fs.writeFileSync(
      path.join(stage, "package.json"),
      `${JSON.stringify(packageJson, null, 2)}\n`,
      { flag: "wx" },
    );
    const files = recoveryKitFilePaths(stage).map((file) => ({
      path: path.relative(stage, file).replaceAll("\\", "/"),
      bytes: fs.statSync(file).size,
      sha256: recoveryKitHash(file),
    }));
    const manifest = {
      schemaVersion: 1,
      operation: "standalone-recovery-kit",
      preparedAtUtc: new Date().toISOString(),
      cliSourceSha256: expectedCliSha256,
      approvedSupabaseUrl: APPROVED_SUPABASE_URL,
      runtime: {
        nodeVersion: process.version,
        supportedNodeRange: ">=24.15.0 <25",
        platform: process.platform,
        architecture: process.arch,
        nodeAbi: process.versions.modules,
        napi: process.versions.napi,
        nodeExecutable: "runtime/node.exe",
        windowsPowerShell: "5.1; CurrentUser DPAPI under the recovery profile",
        freshProfileRequired: true,
      },
      directRuntimePackages,
      packages: [...visited.values()].sort((a, b) =>
        a.destination.localeCompare(b.destination),
      ),
      omittedOptionalPackages: [...new Set(omittedOptionalPackages)].sort(),
      exclusions: [
        "all environment files",
        "canonical database and keys",
        "Owner rows and content",
        "recovery archive and passphrase",
        "original user profile",
        "source tree and development toolchain",
      ],
      files,
    };
    const manifestPath = path.join(stage, "recovery-kit-manifest.json");
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      flag: "wx",
    });
    fs.writeFileSync(
      `${manifestPath}.sha256`,
      `${recoveryKitHash(manifestPath)}\n`,
      { flag: "wx" },
    );
    verifyRecoveryKit(stage);
    if (fs.existsSync(target))
      throw new Error("Recovery kit destination appeared during preparation.");
    fs.renameSync(stage, target);
    const verification = verifyRecoveryKit(target);
    const probeTemp = path.join(target, ".cache", "kit-probe-temp");
    fs.mkdirSync(probeTemp, { recursive: true });
    const probeEnvironment = {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      PATH: path.join(process.env.SystemRoot, "System32"),
      TEMP: probeTemp,
      TMP: probeTemp,
    };
    const probe = JSON.parse(
      execFileSync(
        path.join(target, "runtime", "node.exe"),
        [
          "--import",
          pathToFileURL(path.join(target, "scripts", "recovery-kit-guard.mjs"))
            .href,
          path.join(target, "scripts", "recovery-kit-probe.mjs"),
        ],
        {
          cwd: target,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30_000,
          env: probeEnvironment,
          maxBuffer: 2 * 1024 * 1024,
        },
      ),
    );
    if (
      !probe.restoreFunctionAvailable ||
      !probe.sqliteNativeAddonLoaded ||
      probe.outOfKitModuleImports !== 0 ||
      probe.recoveryMainInvoked
    )
      throw new Error(
        "Recovery kit import/native probe did not meet its contract.",
      );
    return {
      ...verification,
      importProbe: { ...probe, importedModulePaths: undefined },
      packageCount: visited.size,
      noOriginalWorkspaceImports: true,
      ownerSecretInputRequiredForActualRestore: true,
      acceptance:
        "tool preparation only; no actual restore, offsite publish or PC-loss acceptance",
    };
  } finally {
    if (
      fs.existsSync(stage) &&
      within(realParent, fs.realpathSync(stage)) &&
      path.basename(stage).startsWith(`${path.basename(target)}.partial-`)
    )
      fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 4 ||
      args[0] !== "--destination" ||
      args[2] !== "--expected-cli-sha256"
    )
      throw new Error(
        "Usage: node scripts/recovery-kit-prepare.mjs --destination D:\\GF_Recovery_Kit\\<new-kit> --expected-cli-sha256 <finalized-cli-sha256>",
      );
    process.stdout.write(
      `${JSON.stringify(await prepareRecoveryKit({ destination: args[1], expectedCliSha256: args[3] }))}\n`,
    );
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
