// M10 spike harness: serves index.html, the client F5 engine (TS, type-stripped on the fly) and the
// exported ONNX files from M10_MODEL_DIR. Results POSTed to /report land in M10_RESULT_DIR.
// Usage: node scripts/m10-f5-harness/serve.mjs   (then open http://localhost:8787/?auto=1)
import {
  createReadStream,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const audioDir = join(here, "../../apps/client/src/app/audio");
const modelDir =
  process.env.M10_MODEL_DIR ?? "D:\\GF_web_APP\\.cache\\m10\\out";
const resultDir =
  process.env.M10_RESULT_DIR ?? "D:\\GF_web_APP\\.cache\\m10\\results";
const port = Number(process.env.PORT ?? 8787);

const headers = {
  // cross-origin isolation enables performance.measureUserAgentSpecificMemory and threaded wasm.
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cache-Control": "no-store",
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const send = (code, type, body) =>
    res.writeHead(code, { ...headers, "Content-Type": type }).end(body);
  try {
    if (req.method === "POST" && url.pathname === "/report") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        mkdirSync(resultDir, { recursive: true });
        const file = join(
          resultDir,
          `${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
        );
        writeFileSync(file, body);
        console.log("report saved", file);
        send(200, "text/plain", file);
      });
      return;
    }
    if (url.pathname === "/")
      return send(
        200,
        "text/html; charset=utf-8",
        readFileSync(join(here, "index.html")),
      );
    if (url.pathname.startsWith("/engine/")) {
      const name = url.pathname.slice("/engine/".length).replace(/\.ts$/, "");
      if (!/^[\w-]+$/.test(name)) return send(400, "text/plain", "bad name");
      const js = stripTypeScriptTypes(
        readFileSync(join(audioDir, `${name}.ts`), "utf8"),
      );
      // Angular-style extensionless relative imports -> /engine/<name>
      return send(
        200,
        "text/javascript; charset=utf-8",
        js.replace(/from "\.\/([\w-]+)"/g, 'from "/engine/$1"'),
      );
    }
    if (url.pathname.startsWith("/models/")) {
      const rel = normalize(
        decodeURIComponent(url.pathname.slice("/models/".length)),
      );
      if (rel.startsWith("..")) return send(400, "text/plain", "bad path");
      const file = join(modelDir, rel);
      const { size } = statSync(file);
      res.writeHead(200, {
        ...headers,
        "Content-Type": "application/octet-stream",
        "Content-Length": size,
      });
      return void createReadStream(file).pipe(res);
    }
    send(404, "text/plain", "not found");
  } catch (error) {
    send(500, "text/plain", String(error));
  }
}).listen(port, () =>
  console.log(`M10 harness on http://localhost:${port}/ (models: ${modelDir})`),
);
