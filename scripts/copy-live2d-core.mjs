import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertBuildPath } from "./assert-build-path.mjs";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const sdkRoot = path.resolve(
  process.env.CUBISM_SDK_PATH ??
    path.join(repositoryRoot, "CubismSdkForWeb-5-r.5"),
);
const outputRoot = path.join(
  repositoryRoot,
  "apps",
  "client",
  "src",
  "assets",
  "live2d",
  "core",
);

assertBuildPath(repositoryRoot, "Repository", repositoryRoot);
assertBuildPath(sdkRoot, "Cubism SDK path", repositoryRoot);
assertBuildPath(outputRoot, "Cubism Core output", repositoryRoot);

const source = path.join(sdkRoot, "Core", "live2dcubismcore.min.js");
try {
  const details = await stat(source);
  if (!details.isFile() || details.size === 0) {
    throw new Error(`Cubism Core file is empty or invalid: ${source}`);
  }

  await mkdir(outputRoot, { recursive: true });
  const output = path.join(outputRoot, "live2dcubismcore.min.js");
  await copyFile(source, output);
  console.info(`Prepared Cubism Core ${details.size} bytes at ${output}`);
} catch (error) {
  if (error?.code !== "ENOENT") {
    throw error;
  }
  console.warn(
    `Cubism Core not found at ${source}; Live2D will show its fallback state.`,
  );
}
