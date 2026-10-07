import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";
const API_PORT = 3003;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function createConfirmedUser() {
  const email = `http_g04_${Date.now()}_${crypto.randomUUID()}@example.test`;
  const password = "StrongPassword123!@#";
  const { error } = await supabase.auth.signUp({ email, password });
  assert.equal(error, null, error?.message);
  const messagesResponse = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const messages = await messagesResponse.json();
  const message = messages.messages.find((item) =>
    item.To.some((recipient) => recipient.Address === email),
  );
  assert.ok(message, "confirmation email should be delivered");
  const detailResponse = await fetch(
    `${MAILPIT_URL}/api/v1/message/${message.ID}`,
  );
  const detail = await detailResponse.json();
  const link = (detail.Text || detail.HTML || "").match(
    /https?:\/\/[^\s"']+/u,
  )?.[0];
  assert.ok(link, "confirmation link should be present");
  const parsedLink = new URL(link);
  const tokenHash = parsedLink.searchParams.get("token_hash");
  if (tokenHash) {
    const result = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: parsedLink.searchParams.get("type") ?? "signup",
    });
    assert.equal(result.error, null, result.error?.message);
  } else {
    const response = await fetch(link, { redirect: "manual" });
    assert.ok(response.status < 400);
  }
  const { data, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  assert.equal(signInError, null, signInError?.message);
  return data.session.access_token;
}

async function request(path, init = {}) {
  const response = await fetch(`${API_URL}${path}`, init);
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function waitForApi() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${API_URL}/health`);
      if (response.ok) return;
    } catch {
      // The API child process may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("HTTP API did not start on port 3003.");
}

test("Live G04 HTTP: protected event and note CRUD, search, and persistence", async () => {
  const child = spawn(process.execPath, ["apps/api/dist/main.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(API_PORT),
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    },
    stdio: "ignore",
  });

  try {
    await waitForApi();
    const unauthenticated = await request("/events");
    assert.equal(unauthenticated.status, 401);
    const token = await createConfirmedUser();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const createdEvent = await request("/events", {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "HTTP นัดหมายทดสอบ",
        start_at: "2026-12-01T09:00:00+07:00",
        end_at: "2026-12-01T10:00:00+07:00",
      }),
    });
    assert.equal(createdEvent.status, 201);
    assert.equal(createdEvent.body.version, 1);
    const eventParams = new URLSearchParams({
      start_at: "2026-12-01T00:00:00Z",
      end_at: "2026-12-02T00:00:00Z",
    });
    const listedEvents = await request(`/events?${eventParams}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(listedEvents.status, 200);
    assert.ok(
      listedEvents.body.items.some((item) => item.id === createdEvent.body.id),
    );
    const updatedEvent = await request(`/events/${createdEvent.body.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        title: "HTTP นัดหมายที่แก้แล้ว",
        expected_version: 1,
      }),
    });
    assert.equal(updatedEvent.status, 200);
    assert.equal(updatedEvent.body.version, 2);
    const reloadedEvent = await request(`/events/${createdEvent.body.id}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(reloadedEvent.body.title, "HTTP นัดหมายที่แก้แล้ว");
    assert.equal(reloadedEvent.body.version, 2);

    const content = "รายละเอียดภาษาไทยสำหรับค้นหาเฉพาะคำ";
    const createdNote = await request("/notes", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "HTTP บันทึก", content }),
    });
    assert.equal(createdNote.status, 201);
    const searchParams = new URLSearchParams({ query: "ค้นหาเฉพาะคำ" });
    const searchedNotes = await request(`/notes?${searchParams}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(searchedNotes.status, 200);
    assert.deepEqual(
      searchedNotes.body.items.map((item) => item.id),
      [createdNote.body.id],
    );
    const updatedNote = await request(`/notes/${createdNote.body.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        title: "HTTP บันทึกที่แก้แล้ว",
        content: `${content} และยังอยู่หลัง reload`,
        expected_version: 1,
      }),
    });
    assert.equal(updatedNote.status, 200);
    assert.equal(updatedNote.body.version, 2);
    const reloadedNote = await request(`/notes/${createdNote.body.id}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(reloadedNote.body.content, `${content} และยังอยู่หลัง reload`);

    assert.equal(
      (
        await request(`/events/${createdEvent.body.id}`, {
          method: "DELETE",
          headers,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request(`/notes/${createdNote.body.id}`, {
          method: "DELETE",
          headers,
        })
      ).status,
      200,
    );
    console.log("All Live G04 HTTP checks PASSED successfully!");
  } finally {
    child.kill();
  }
});
