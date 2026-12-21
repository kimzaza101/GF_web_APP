import fs from "node:fs";
import crypto from "node:crypto";
import { isBuiltin, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kitRoot = fs.realpathSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
);
const loadedPaths = new Set();
const manifest = JSON.parse(
  fs.readFileSync(path.join(kitRoot, "recovery-kit-manifest.json"), "utf8"),
);
const manifestedModules = new Map(
  manifest.files.map((item) => [item.path, item.sha256]),
);

function insideKit(candidate) {
  const relative = path.relative(kitRoot, fs.realpathSync(candidate));
  return (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (isBuiltin(specifier)) return nextResolve(specifier, context);
    const result = nextResolve(specifier, context);
    if (result.url.startsWith("node:")) return result;
    if (!result.url.startsWith("file:")) {
      throw new Error("Recovery kit refuses non-file module imports.");
    }
    const modulePath = fileURLToPath(result.url);
    if (!insideKit(modulePath)) {
      throw new Error("Recovery kit module resolved outside the kit.");
    }
    const relative = path.relative(kitRoot, modulePath).replaceAll("\\", "/");
    const expectedHash = manifestedModules.get(relative);
    if (
      !expectedHash ||
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(modulePath))
        .digest("hex") !== expectedHash
    ) {
      throw new Error(
        "Recovery kit module is absent from or differs from its manifest.",
      );
    }
    loadedPaths.add(relative);
    return result;
  },
});

globalThis[Symbol.for("gf.recoveryKit.moduleBoundary")] = {
  kitRoot,
  loadedPaths,
};
