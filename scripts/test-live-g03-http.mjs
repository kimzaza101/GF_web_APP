import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";
const API_PORT = 3002;
const API_URL = `http://127.0.0.1:${API_PORT}`;

const supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function getConfirmationLink(email) {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const data = await response.json();
  const message = data.messages.find((item) =>
    item.To.some((recipient) => recipient.Address === email),
  );
  if (!message) throw new Error(`No confirmation email for ${email}`);
  const detailResponse = await fetch(
    `${MAILPIT_URL}/api/v1/message/${message.ID}`,
  );
  const detail = await detailResponse.json();
  const body = detail.Text || detail.HTML || "";
  const link = body.match(/https?:\/\/[^\s"']+/)?.[0];
  if (!link) throw new Error(`No confirmation link for ${email}`);
  return link;
}

async function confirmEmail(link) {
  const url = new URL(link);
  const tokenHash = url.searchParams.get("token_hash");
  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: url.searchParams.get("type") ?? "signup",
    });
    if (error) throw error;
    return;
  }
  const response = await fetch(link, { redirect: "manual" });
  assert.ok(
    response.status < 400,
    `Email confirmation failed: ${response.status}`,
  );
}

async function createConfirmedUser(timestamp) {
  const email = `http_g03_${timestamp}@example.test`;
  const password = "StrongPassword123!@#";
  const { error } = await supabase.auth.signUp({ email, password });
  assert.equal(error, null, error?.message);
  await confirmEmail(await getConfirmationLink(email));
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
      // The child process may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("HTTP API did not start on port 3002.");
}

test("Live G03 HTTP: anonymous, idempotency, pagination, stale edit, reload and CRUD", async () => {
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
    const anonymous = await request("/tasks");
    assert.equal(anonymous.status, 401);

    const token = await createConfirmedUser(Date.now());
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `http-g03-${Date.now()}`,
    };
    const payload = {
      title: "HTTP งานทดสอบ",
      description: "ต้องอยู่หลัง reload",
      priority: "high",
      due_date: "2026-10-30",
    };

    const created = await request("/tasks", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "todo");
    assert.equal(created.body.version, 1);

    const replay = await request("/tasks", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    assert.equal(replay.status, 201);
    assert.equal(replay.body.id, created.body.id);

    const listed = await request("/tasks?limit=1", {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.items.length, 1);
    assert.equal(listed.body.items[0].id, created.body.id);

    const edited = await request(`/tasks/${created.body.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        title: "HTTP งานแก้ไขแล้ว",
        expected_version: 1,
      }),
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.version, 2);

    const stale = await request(`/tasks/${created.body.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ title: "ห้ามทับข้อมูล", expected_version: 1 }),
    });
    assert.equal(stale.status, 409);

    const reloaded = await request(`/tasks/${created.body.id}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(reloaded.status, 200);
    assert.equal(reloaded.body.title, "HTTP งานแก้ไขแล้ว");
    assert.equal(reloaded.body.version, 2);

    const completed = await request(`/tasks/${created.body.id}/complete`, {
      method: "POST",
      headers,
    });
    assert.equal(completed.status, 201);
    assert.equal(completed.body.status, "done");
    assert.ok(completed.body.completed_at);

    const reopened = await request(`/tasks/${created.body.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "todo", expected_version: 3 }),
    });
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.completed_at, null);

    const deleted = await request(`/tasks/${created.body.id}`, {
      method: "DELETE",
      headers,
    });
    assert.equal(deleted.status, 200);
    const gone = await request(`/tasks/${created.body.id}`, {
      headers: { Authorization: headers.Authorization },
    });
    assert.equal(gone.status, 404);
    console.log("All Live G03 HTTP checks PASSED successfully!");
  } finally {
    child.kill();
  }
});
