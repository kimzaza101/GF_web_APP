import assert from "node:assert/strict";
import test from "node:test";
import { collectLocalServiceDiagnostics } from "./local-service-diagnostics.mjs";

const fixedNow = () => new Date("2026-10-10T12:00:00.000Z");

function fakeOverlayStatus(payload) {
  return async () => ({ stdout: JSON.stringify(payload), stderr: "" });
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("local service diagnostics checks loopback health and reports redacted overlay state", async () => {
  const requested = [];
  const report = await collectLocalServiceDiagnostics({
    env: {},
    now: fixedNow,
    execFileImpl: fakeOverlayStatus({ BackendState: "NoState" }),
    fetchImpl: async (url, options) => {
      requested.push({ url: new URL(url).href, options });
      switch (new URL(url).port + new URL(url).pathname) {
        case "3001/health":
          return jsonResponse({ status: "ok", service: "api" });
        case "3001/ready":
          return jsonResponse({
            status: "ready",
            service: "api",
            checks: { localDatabase: "ok" },
          });
        case "3002/health":
          return jsonResponse({
            status: "ok",
            gateway: { default_model: "must-not-be-emitted" },
            ollama: { ok: true, installedModels: ["must-not-be-emitted"] },
          });
        case "8090/health":
          return jsonResponse({
            status: "ok",
            engines: { f5_thai: { device: "must-not-be-emitted" } },
          });
        default:
          throw new Error("Unexpected probe URL.");
      }
    },
  });

  assert.equal(report.checkedAt, "2026-10-10T12:00:00.000Z");
  assert.equal(report.scope, "loopback_health_and_overlay_status");
  assert.equal(report.localServicesResponding, true);
  assert.deepEqual(report.services, {
    api: { state: "responding" },
    nodeGateway: { state: "responding" },
    tts: { state: "responding" },
    privateOverlay: { state: "no-state" },
  });
  assert.equal(requested.length, 4);
  assert.ok(requested.every(({ url }) => url.startsWith("http://127.0.0.1:")));
  assert.ok(requested.every(({ options }) => options.method === "GET"));
  assert.doesNotMatch(
    JSON.stringify(report),
    /127\.0\.0\.1|must-not-be-emitted/,
  );
});

test("local service diagnostics reports unreachable or degraded dependencies without exposing response data", async () => {
  const report = await collectLocalServiceDiagnostics({
    env: {},
    execFileImpl: fakeOverlayStatus({ BackendState: "NoState" }),
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      if (parsed.port === "3001") {
        return parsed.pathname === "/health"
          ? jsonResponse({ status: "ok", service: "api" })
          : jsonResponse({
              status: "ready",
              service: "api",
              checks: { localDatabase: "ok" },
            });
      }
      if (parsed.port === "3002") {
        return jsonResponse(
          {
            status: "degraded",
            ollama: { ok: false, error: "private host detail" },
          },
          503,
        );
      }
      throw new Error("connection refused");
    },
  });

  assert.equal(report.localServicesResponding, false);
  assert.deepEqual(report.services, {
    api: { state: "responding" },
    nodeGateway: { state: "degraded" },
    tts: { state: "unreachable" },
    privateOverlay: { state: "no-state" },
  });
  assert.doesNotMatch(JSON.stringify(report), /private host detail/);
});

test("local service diagnostics does not require TTS while Audio is disabled", async () => {
  const probe = async (env) =>
    collectLocalServiceDiagnostics({
      env,
      execFileImpl: fakeOverlayStatus({ BackendState: "NoState" }),
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        if (parsed.port === "3001") {
          return parsed.pathname === "/health"
            ? jsonResponse({ status: "ok", service: "api" })
            : jsonResponse({
                status: "ready",
                service: "api",
                checks: { localDatabase: "ok" },
              });
        }
        if (parsed.port === "3002") {
          return jsonResponse({ status: "ok", ollama: { ok: true } });
        }
        throw new Error("connection refused");
      },
    });

  const audioDisabled = await probe({ LOCAL_AUDIO_ENABLED: "false" });
  assert.equal(audioDisabled.localServicesResponding, true);
  assert.equal(audioDisabled.services.tts.state, "unreachable");

  const audioEnabled = await probe({ LOCAL_AUDIO_ENABLED: "true" });
  assert.equal(audioEnabled.localServicesResponding, false);
  assert.equal(audioEnabled.services.tts.state, "unreachable");
});

test("local service diagnostics rejects remote, credentialed, and path-bearing probe bases", async () => {
  let requests = 0;
  const report = await collectLocalServiceDiagnostics({
    env: {
      LOCAL_SYSTEM_API_BASE_URL: "https://api.example.invalid",
      LOCAL_NODE_GATEWAY_BASE_URL: "http://user:secret@127.0.0.1:3002",
      LOCAL_TTS_BASE_URL: "http://127.0.0.1:8090/private-path",
    },
    execFileImpl: fakeOverlayStatus({ BackendState: "NoState" }),
    fetchImpl: async () => {
      requests += 1;
      throw new Error("must not call fetch");
    },
  });

  assert.equal(requests, 0);
  assert.equal(report.localServicesResponding, false);
  assert.deepEqual(report.services, {
    api: { state: "misconfigured" },
    nodeGateway: { state: "misconfigured" },
    tts: { state: "misconfigured" },
    privateOverlay: { state: "no-state" },
  });
  assert.doesNotMatch(
    JSON.stringify(report),
    /example\.invalid|secret|private-path/,
  );
});

test("local service diagnostics bounds health response bodies", async () => {
  const report = await collectLocalServiceDiagnostics({
    env: {},
    execFileImpl: fakeOverlayStatus({ BackendState: "NoState" }),
    fetchImpl: async (url) => {
      if (new URL(url).port === "3001") {
        return new URL(url).pathname === "/health"
          ? jsonResponse({ status: "ok", service: "api" })
          : jsonResponse({
              status: "ready",
              service: "api",
              checks: { localDatabase: "ok" },
            });
      }
      return new Response("x".repeat(70 * 1024), { status: 200 });
    },
  });

  assert.equal(report.localServicesResponding, false);
  assert.equal(report.services.nodeGateway.state, "degraded");
  assert.equal(report.services.tts.state, "degraded");
});

test("local service diagnostics probes Tailscale without a shell and emits no peer identifiers", async () => {
  let invocation;
  const report = await collectLocalServiceDiagnostics({
    env: {},
    fetchImpl: async () => {
      throw new Error("loopback services are not part of this overlay fixture");
    },
    platform: "win32",
    execFileImpl: async (...args) => {
      invocation = args;
      return {
        stdout: JSON.stringify({
          BackendState: "Running",
          Self: {
            Online: true,
            HostName: "private-host",
            TailscaleIPs: ["100.64.0.2"],
          },
          Peer: { "node-secret": { DNSName: "peer.private" } },
        }),
        stderr: "",
      };
    },
  });

  assert.deepEqual(report.services.privateOverlay, { state: "online" });
  assert.equal(invocation[0], "tailscale.exe");
  assert.deepEqual(invocation[1], ["status", "--json"]);
  assert.equal(invocation[2].windowsHide, true);
  assert.equal(invocation[2].timeout, 1_500);
  assert.equal(invocation[2].maxBuffer, 256 * 1024);
  assert.doesNotMatch(
    JSON.stringify(report),
    /private-host|100\.64\.0\.2|node-secret|peer\.private/,
  );
});

test("local service diagnostics maps overlay login and CLI failures to safe states", async () => {
  const makeReport = (execFileImpl) =>
    collectLocalServiceDiagnostics({
      env: {},
      fetchImpl: async () => {
        throw new Error("unavailable");
      },
      execFileImpl,
    });

  const needsLogin = await makeReport(
    fakeOverlayStatus({ BackendState: "NeedsLogin", User: "private-account" }),
  );
  assert.deepEqual(needsLogin.services.privateOverlay, {
    state: "needs-login",
  });
  assert.doesNotMatch(JSON.stringify(needsLogin), /private-account/);

  const notInstalled = await makeReport(async () => {
    const error = new Error("private executable path");
    error.code = "ENOENT";
    throw error;
  });
  assert.deepEqual(notInstalled.services.privateOverlay, {
    state: "not-installed",
  });
  assert.doesNotMatch(JSON.stringify(notInstalled), /private executable path/);

  const unavailable = await makeReport(async () => {
    throw new Error("private CLI error details");
  });
  assert.deepEqual(unavailable.services.privateOverlay, {
    state: "unavailable",
  });
  assert.doesNotMatch(JSON.stringify(unavailable), /private CLI error details/);
});
