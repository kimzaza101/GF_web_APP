import assert from "node:assert/strict";
import test from "node:test";

import {
  GoogleCalendarReadOnlyPlugin,
  GoogleDriveMetadataReadOnlyPlugin,
  GoogleReadOnlyApi,
  GmailReadOnlyPlugin,
} from "../apps/api/dist/plugins/google-readonly.plugins.js";
import { MoodleAssignmentsReadOnlyPlugin } from "../apps/api/dist/plugins/moodle-readonly.plugin.js";
import {
  PluginExecutionError,
  PluginRegistry,
} from "../apps/api/dist/plugins/plugin-registry.js";
import { ReadOnlyPluginsController } from "../apps/api/dist/plugins/plugins.controller.js";

const OWNER_A = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const OWNER_B = "c56a4180-65aa-42ec-a945-5fd21dec0538";

function configuredEnvironment(overrides = {}) {
  return {
    SYSTEM_READONLY_PLUGINS_ENABLED: "true",
    SYSTEM_CONNECTOR_OWNER_ID: OWNER_A,
    GOOGLE_OAUTH_CLIENT_ID: "client-id",
    GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
    GOOGLE_CALENDAR_REFRESH_TOKEN: "calendar-refresh-token",
    GOOGLE_GMAIL_REFRESH_TOKEN: "gmail-refresh-token",
    GOOGLE_DRIVE_REFRESH_TOKEN: "drive-refresh-token",
    MOODLE_BASE_URL: "https://moodle.example.edu/moodle",
    MOODLE_WS_TOKEN: "moodle-webservice-token",
    ...overrides,
  };
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const activeSignal = new AbortController().signal;

test("Google Calendar connector refreshes OAuth over POST and maps a bounded read-only event list", async () => {
  const calls = [];
  const env = configuredEnvironment();
  const api = new GoogleReadOnlyApi(async (url, init = {}) => {
    calls.push({ url: new URL(url), init });
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return jsonResponse({
        access_token: "short-lived-access-token",
        expires_in: 3600,
      });
    }
    return jsonResponse({
      items: [
        {
          summary: "Planning",
          start: { dateTime: "2026-10-12T09:00:00+07:00" },
          end: { dateTime: "2026-10-12T10:00:00+07:00" },
        },
        {
          summary: "All day",
          start: { date: "2026-10-13" },
          end: { date: "2026-10-14" },
        },
      ],
    });
  }, env);
  const plugin = new GoogleCalendarReadOnlyPlugin(api, env);
  const result = await new PluginRegistry([plugin]).invoke(
    plugin.manifest.id,
    OWNER_A,
    {
      startAt: "2026-10-12T00:00:00+07:00",
      endAt: "2026-10-14T00:00:00+07:00",
      limit: 2,
    },
  );

  assert.equal(plugin.manifest.effect, "read");
  assert.equal(plugin.manifest.enabled, true);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].url.search, "");
  assert.match(
    String(calls[0].init.body),
    /refresh_token=calendar-refresh-token/u,
  );
  assert.equal(calls[1].init.method, "GET");
  assert.equal(
    calls[1].init.headers.Authorization,
    "Bearer short-lived-access-token",
  );
  assert.equal(calls[1].url.searchParams.get("maxResults"), "2");
  assert.deepEqual(result, {
    items: [
      {
        title: "Planning",
        startAt: "2026-10-12T02:00:00.000Z",
        endAt: "2026-10-12T03:00:00.000Z",
      },
      {
        title: "All day",
        startAt: "2026-10-13T00:00:00.000Z",
        endAt: "2026-10-14T00:00:00.000Z",
      },
    ],
    truncated: false,
  });
});

test("Gmail connector fetches only message metadata/snippet with a bounded list", async () => {
  const calls = [];
  const env = configuredEnvironment();
  const api = new GoogleReadOnlyApi(async (url, init = {}) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init });
    if (parsed.hostname === "oauth2.googleapis.com")
      return jsonResponse({ access_token: "mail-access-token" });
    if (parsed.pathname.endsWith("/messages")) {
      return jsonResponse({
        messages: [{ id: "m-1", threadId: "t-1" }],
        nextPageToken: "next-message-page",
      });
    }
    return jsonResponse({
      id: "m-1",
      threadId: "t-1",
      snippet: "A short message preview",
      payload: {
        headers: [
          { name: "From", value: "sender@example.com" },
          { name: "Subject", value: "Read-only subject" },
          { name: "Date", value: "Mon, 12 Oct 2026 01:00:00 +0000" },
        ],
      },
    });
  }, env);
  const plugin = new GmailReadOnlyPlugin(api, env);
  const result = await new PluginRegistry([plugin]).invoke(
    plugin.manifest.id,
    OWNER_A,
    {
      query: "newer_than:7d",
      limit: 1,
    },
  );

  assert.equal(calls[1].url.searchParams.get("maxResults"), "1");
  assert.equal(calls[1].url.hostname, "gmail.googleapis.com");
  assert.equal(
    plugin.manifest.allowedExternalHosts.includes("gmail.googleapis.com"),
    true,
  );
  assert.equal(calls[2].url.searchParams.get("format"), "metadata");
  assert.deepEqual(calls[2].url.searchParams.getAll("metadataHeaders"), [
    "From",
    "Subject",
    "Date",
  ]);
  assert.deepEqual(result, {
    messages: [
      {
        id: "m-1",
        threadId: "t-1",
        from: "sender@example.com",
        subject: "Read-only subject",
        date: "Mon, 12 Oct 2026 01:00:00 +0000",
        snippet: "A short message preview",
      },
    ],
    truncated: true,
  });
});

test("Drive connector uses metadata-only fields and escapes user search text", async () => {
  const calls = [];
  const env = configuredEnvironment();
  const api = new GoogleReadOnlyApi(async (url, init = {}) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init });
    if (parsed.hostname === "oauth2.googleapis.com")
      return jsonResponse({ access_token: "drive-access-token" });
    return jsonResponse({
      files: [
        {
          id: "f-1",
          name: "Notes",
          mimeType: "text/plain",
          modifiedTime: "2026-10-10T12:00:00Z",
          webViewLink: "https://drive.google.com/open?id=f-1",
        },
        {
          id: "f-2",
          name: "Private",
          mimeType: "application/pdf",
          webViewLink: "https://attacker.example/file",
        },
      ],
    });
  }, env);
  const plugin = new GoogleDriveMetadataReadOnlyPlugin(api, env);
  const result = await new PluginRegistry([plugin]).invoke(
    plugin.manifest.id,
    OWNER_A,
    {
      query: "notes' or name contains 'private",
      limit: 2,
    },
  );

  assert.equal(
    plugin.manifest.secretRefs.includes("GOOGLE_DRIVE_REFRESH_TOKEN"),
    true,
  );
  assert.equal(calls[1].init.method, "GET");
  assert.equal(
    calls[1].url.searchParams.get("fields"),
    "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)",
  );
  assert.match(calls[1].url.searchParams.get("q"), /\\'/u);
  assert.deepEqual(result, {
    files: [
      {
        id: "f-1",
        name: "Notes",
        mimeType: "text/plain",
        modifiedTime: "2026-10-10T12:00:00.000Z",
        webViewLink: "https://drive.google.com/open?id=f-1",
      },
      {
        id: "f-2",
        name: "Private",
        mimeType: "application/pdf",
        modifiedTime: null,
        webViewLink: null,
      },
    ],
    truncated: false,
  });
});

test("Moodle connector sends its token in an HTTPS read request body and filters dates", async () => {
  let call;
  const env = configuredEnvironment();
  const plugin = new MoodleAssignmentsReadOnlyPlugin(async (url, init = {}) => {
    call = { url: new URL(url), init };
    return jsonResponse({
      courses: [
        {
          id: 42,
          fullname: "Systems Engineering",
          assignments: [
            {
              id: 7,
              name: "Architecture report",
              duedate: Date.parse("2026-10-12T12:00:00Z") / 1000,
            },
            {
              id: 8,
              name: "Outside interval",
              duedate: Date.parse("2026-10-14T12:00:00Z") / 1000,
            },
          ],
        },
      ],
    });
  }, env);
  const result = await new PluginRegistry([plugin]).invoke(
    plugin.manifest.id,
    OWNER_A,
    {
      courseIds: [42],
      dueFrom: "2026-10-12T00:00:00Z",
      dueBefore: "2026-10-14T00:00:00Z",
      limit: 10,
    },
  );

  assert.equal(plugin.manifest.effect, "read");
  assert.equal(call.init.method, "POST");
  assert.equal(call.url.protocol, "https:");
  assert.equal(call.url.pathname, "/moodle/webservice/rest/server.php");
  assert.equal(call.url.search, "");
  assert.match(String(call.init.body), /wstoken=moodle-webservice-token/u);
  assert.match(
    String(call.init.body),
    /wsfunction=mod_assign_get_assignments/u,
  );
  assert.match(String(call.init.body), /courseids%5B0%5D=42/u);
  assert.deepEqual(result, {
    assignments: [
      {
        courseId: 42,
        courseName: "Systems Engineering",
        assignmentId: 7,
        title: "Architecture report",
        dueAt: "2026-10-12T12:00:00.000Z",
      },
    ],
    truncated: false,
  });
});

test("real providers stay disabled without explicit owner, opt-in and provider credentials", async () => {
  let calls = 0;
  const env = configuredEnvironment({
    SYSTEM_READONLY_PLUGINS_ENABLED: "false",
  });
  const plugin = new GoogleCalendarReadOnlyPlugin(
    new GoogleReadOnlyApi(async () => {
      calls += 1;
      return jsonResponse({});
    }, env),
    env,
  );
  assert.equal(plugin.manifest.enabled, false);
  const registry = new PluginRegistry([plugin]);
  await assert.rejects(
    registry.invoke(plugin.manifest.id, OWNER_A, {
      startAt: "2026-10-12T00:00:00Z",
      endAt: "2026-10-13T00:00:00Z",
    }),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_UNAVAILABLE",
  );
  assert.equal(calls, 0);

  const invalidMoodle = new MoodleAssignmentsReadOnlyPlugin(
    async () => {
      calls += 1;
      return jsonResponse({});
    },
    configuredEnvironment({ MOODLE_BASE_URL: "http://127.0.0.1/moodle" }),
  );
  assert.equal(invalidMoodle.manifest.enabled, false);
  assert.deepEqual(invalidMoodle.manifest.allowedExternalHosts, []);
});

test("plugin HTTP controller binds all reads to the one configured paired owner", async () => {
  const priorEnabled = process.env["SYSTEM_READONLY_PLUGINS_ENABLED"];
  const priorOwner = process.env["SYSTEM_CONNECTOR_OWNER_ID"];
  process.env["SYSTEM_READONLY_PLUGINS_ENABLED"] = "true";
  process.env["SYSTEM_CONNECTOR_OWNER_ID"] = OWNER_A;
  try {
    const env = configuredEnvironment();
    const plugin = new GoogleCalendarReadOnlyPlugin(
      new GoogleReadOnlyApi(
        async (url) =>
          String(url).includes("oauth2.googleapis.com")
            ? jsonResponse({ access_token: "access" })
            : jsonResponse({ items: [] }),
        env,
      ),
      env,
    );
    const controller = new ReadOnlyPluginsController(
      new PluginRegistry([plugin]),
    );
    const request = {
      rev4Authentication: "device-session",
      rev4Principal: { ownerId: OWNER_A },
    };
    assert.deepEqual(
      controller.catalog(request).plugins.map(({ id }) => id),
      ["google-calendar.readonly"],
    );
    assert.deepEqual(
      await controller.read(request, plugin.manifest.id, {
        startAt: "2026-10-12T00:00:00Z",
        endAt: "2026-10-13T00:00:00Z",
      }),
      { items: [], truncated: false },
    );
    await assert.rejects(
      controller.read(
        { ...request, rev4Principal: { ownerId: OWNER_B } },
        plugin.manifest.id,
        {},
      ),
      (error) => error.getStatus?.() === 403,
    );
    await assert.rejects(
      controller.read(
        { ...request, rev4Authentication: "supabase" },
        plugin.manifest.id,
        {},
      ),
      (error) => error.getStatus?.() === 401,
    );
  } finally {
    if (priorEnabled === undefined)
      delete process.env["SYSTEM_READONLY_PLUGINS_ENABLED"];
    else process.env["SYSTEM_READONLY_PLUGINS_ENABLED"] = priorEnabled;
    if (priorOwner === undefined)
      delete process.env["SYSTEM_CONNECTOR_OWNER_ID"];
    else process.env["SYSTEM_CONNECTOR_OWNER_ID"] = priorOwner;
  }
});

test("invalid or oversized connector inputs fail before any upstream call", async () => {
  let calls = 0;
  const env = configuredEnvironment();
  const plugin = new GoogleCalendarReadOnlyPlugin(
    new GoogleReadOnlyApi(async () => {
      calls += 1;
      return jsonResponse({});
    }, env),
    env,
  );
  const registry = new PluginRegistry([plugin]);
  await assert.rejects(
    registry.invoke(plugin.manifest.id, OWNER_A, {
      startAt: "2026-10-13T00:00:00Z",
      endAt: "2026-10-12T00:00:00Z",
      limit: 1000,
    }),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_INPUT_INVALID",
  );
  assert.equal(calls, 0);
  assert.equal(activeSignal.aborted, false);
});
