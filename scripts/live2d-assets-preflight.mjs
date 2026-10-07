import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const modelRoot = path.join(workspaceRoot, "model");
const manifestPath = path.join(modelRoot, "sparks.model3.json");
const errors = [];

async function resolveExactAssetPath(reference) {
  if (typeof reference !== "string" || reference.trim() === "") {
    errors.push("Manifest contains an empty or non-string asset path.");
    return undefined;
  }

  const segments = reference.replaceAll("\\", "/").split("/");
  if (
    path.isAbsolute(reference) ||
    /^[A-Za-z]:/.test(reference) ||
    segments.some((segment) => segment === ".." || segment === "")
  ) {
    errors.push(`Unsafe manifest path: ${reference}`);
    return undefined;
  }

  let currentPath = modelRoot;
  for (const segment of segments) {
    let entries;
    try {
      entries = await readdir(currentPath);
    } catch {
      errors.push(`Missing directory while resolving ${reference}`);
      return undefined;
    }

    if (!entries.includes(segment)) {
      const caseMatch = entries.find(
        (entry) => entry.toLocaleLowerCase() === segment.toLocaleLowerCase(),
      );
      errors.push(
        caseMatch
          ? `Path casing mismatch: ${reference} (found ${caseMatch})`
          : `Missing manifest reference: ${reference}`,
      );
      return undefined;
    }

    currentPath = path.join(currentPath, segment);
  }

  const relativePath = path.relative(modelRoot, currentPath);
  if (
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    errors.push(`Manifest path escaped the model directory: ${reference}`);
    return undefined;
  }

  try {
    const metadata = await stat(currentPath);
    if (!metadata.isFile() || metadata.size === 0) {
      errors.push(`Manifest reference is not a non-empty file: ${reference}`);
      return undefined;
    }
  } catch {
    errors.push(`Missing manifest reference: ${reference}`);
    return undefined;
  }

  return currentPath;
}

async function main() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    console.error(`Unable to read model manifest: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const references = manifest?.FileReferences;
  if (
    manifest?.Version !== 3 ||
    !references ||
    typeof references !== "object"
  ) {
    console.error("Expected a Cubism model3.json Version 3 manifest.");
    process.exitCode = 1;
    return;
  }

  if (typeof references.Moc !== "string") {
    errors.push("Manifest is missing the required Moc reference.");
  }
  if (!Array.isArray(references.Textures) || references.Textures.length === 0) {
    errors.push("Manifest must reference at least one texture.");
  }

  const scalarReferences = [
    references.Moc,
    references.Physics,
    references.Pose,
    references.DisplayInfo,
    references.UserData,
  ].filter((reference) => reference !== undefined);
  const textureReferences = Array.isArray(references.Textures)
    ? references.Textures
    : [];
  const expressionReferences = Array.isArray(references.Expressions)
    ? references.Expressions
    : [];
  const motionGroups =
    references.Motions && typeof references.Motions === "object"
      ? references.Motions
      : {};

  for (const entry of expressionReferences) {
    if (!entry || typeof entry.Name !== "string") {
      errors.push("Expression entry is missing its Name.");
    }
    await resolveExactAssetPath(entry?.File);
  }

  for (const reference of [...scalarReferences, ...textureReferences]) {
    await resolveExactAssetPath(reference);
  }

  const motionFiles = [];
  for (const [group, entries] of Object.entries(motionGroups)) {
    if (!Array.isArray(entries)) {
      errors.push(`Motion group ${group} is not an array.`);
      continue;
    }
    for (const entry of entries) {
      if (typeof entry?.File !== "string") {
        errors.push(`Motion entry in ${group} is missing its File path.`);
        continue;
      }
      motionFiles.push(entry.File);
      await resolveExactAssetPath(entry.File);
    }
  }

  for (const reference of textureReferences) {
    const texturePath = await resolveExactAssetPath(reference);
    if (!texturePath) continue;
    const bytes = await readFile(texturePath);
    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (
      path.extname(reference).toLowerCase() === ".png" &&
      !bytes.subarray(0, 8).equals(pngSignature)
    ) {
      errors.push(`Texture does not have a PNG file signature: ${reference}`);
    }
  }

  const distinctMotionFiles = [...new Set(motionFiles)];
  const lipSyncGroup = Array.isArray(manifest.Groups)
    ? manifest.Groups.find(
        (group) => group?.Target === "Parameter" && group?.Name === "LipSync",
      )
    : undefined;
  const report = {
    manifest: path.relative(workspaceRoot, manifestPath).replaceAll("\\", "/"),
    version: manifest.Version,
    referencedTextures: textureReferences.length,
    referencedExpressions: expressionReferences.length,
    motionGroups: Object.keys(motionGroups),
    referencedMotionFiles: motionFiles.length,
    distinctMotionFiles: distinctMotionFiles.length,
    threeMotionAcceptance: distinctMotionFiles.length >= 3 ? "MET" : "BLOCKED",
    lipSyncParameterCount: Array.isArray(lipSyncGroup?.Ids)
      ? lipSyncGroup.Ids.length
      : null,
    checkedReferencePathsExistWithExactCase: errors.length === 0,
    errors,
    note: "Structural preflight only; it does not load Cubism Core or prove rendering, physics, or licensing.",
  };

  console.log(JSON.stringify(report, null, 2));
  if (errors.length > 0) process.exitCode = 1;
}

await main();
