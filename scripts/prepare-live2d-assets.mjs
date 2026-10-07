import { cp, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const modelSource = path.join(repositoryRoot, "model");
const shaderSource = path.join(
  repositoryRoot,
  "third_party",
  "live2d",
  "cubism-web-sdk-r5",
  "Framework",
  "Shaders",
  "WebGL",
);
const assetsRoot = path.join(
  repositoryRoot,
  "apps",
  "client",
  "src",
  "assets",
  "live2d",
);
const modelOutput = path.join(assetsRoot, "model", "sparks");
const shaderOutput = path.join(assetsRoot, "shaders", "WebGL");

function assertOnDDrive(directory, label) {
  if (path.parse(directory).root.toUpperCase() !== "D:\\") {
    throw new Error(`${label} must stay on D:, received ${directory}`);
  }
}

for (const [directory, label] of [
  [repositoryRoot, "Repository"],
  [modelSource, "Model source"],
  [shaderSource, "Shader source"],
  [assetsRoot, "Live2D assets output"],
]) {
  assertOnDDrive(directory, label);
}

await mkdir(modelOutput, { recursive: true });
await mkdir(shaderOutput, { recursive: true });
await cp(modelSource, modelOutput, { recursive: true, force: true });
await cp(shaderSource, shaderOutput, { recursive: true, force: true });

const [modelFiles, shaderFiles] = await Promise.all([
  readdir(modelOutput, { recursive: true }),
  readdir(shaderOutput, { recursive: true }),
]);
console.info(
  `Prepared ${modelFiles.length} model entries and ${shaderFiles.length} WebGL shader entries under ${assetsRoot}`,
);
