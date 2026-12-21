import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const sourceUrl = pathToFileURL(
  path.resolve("apps/client/src/app/core/api-client.service.ts"),
).href;
const injectionKey = Symbol.for("aria-local-http-injections");
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === sourceUrl) {
      const mocks = {
        "@angular/core": `export const Injectable = () => value => value; export function inject(token) { return globalThis[Symbol.for('aria-local-http-injections')][typeof token === 'symbol' ? Symbol.keyFor(token) : token.name]; }`,
        "./auth.service": "export class AuthService {}",
        "./device-session.service": "export class DeviceSessionService {}",
        "./relay-network.service": "export class RelayNetworkService {}",
        "./runtime-config":
          "export const RUNTIME_CONFIG = Symbol.for('RuntimeConfig');",
        "./business-data-routing":
          "export const resolveBusinessDataRoute = (_, path, local) => ({ backend: 'local', path: local });",
      };
      if (mocks[specifier])
        return {
          url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`,
          shortCircuit: true,
        };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === sourceUrl)
      return {
        format: "module",
        source: ts.transpileModule(
          fs.readFileSync(new URL(sourceUrl), "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
              experimentalDecorators: true,
            },
          },
        ).outputText,
        shortCircuit: true,
      };
    return nextLoad(url, context);
  },
});
const { ApiClientService } = await import(sourceUrl);
hooks.deregister();

test("direct local JSON writes reach an HTTP JSON parser, while uploads retain browser boundaries", async (t) => {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    const contentType = req.headers["content-type"] || "";
    received.push({
      contentType,
      authorization: req.headers.authorization,
      text,
    });
    res.writeHead(contentType ? 200 : 400, {
      "content-type": "application/json",
    });
    res.end(
      JSON.stringify({
        parsed: contentType === "application/json" ? JSON.parse(text) : null,
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    delete globalThis[injectionKey];
  });
  globalThis[injectionKey] = {
    AuthService: {},
    DeviceSessionService: {
      getAccessToken: async () => "isolated-device-token",
    },
    RelayNetworkService: {},
    RuntimeConfig: {
      remoteRelayEnabled: false,
      systemDataBackend: "local",
      apiBaseUrl: `http://127.0.0.1:${server.address().port}`,
    },
  };
  const api = new ApiClientService();
  const response = await api.requestLocal("/tasks", {
    method: "POST",
    body: JSON.stringify({ title: "ทดสอบงาน" }),
  });
  assert.equal(response.parsed.title, "ทดสอบงาน");
  assert.equal(received[0].contentType, "application/json");
  assert.equal(received[0].authorization, "Bearer isolated-device-token");
  await api.requestLocal("/custom", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "explicit content type",
  });
  assert.equal(received[1].contentType, "text/plain");
  const form = new FormData();
  form.set("file", new Blob(["Thai content"]), "note.txt");
  await api.requestLocal("/upload", { method: "POST", body: form });
  assert.match(received[2].contentType, /^multipart\/form-data; boundary=/);
  assert.match(received[2].text, /filename="note.txt"/);
});
