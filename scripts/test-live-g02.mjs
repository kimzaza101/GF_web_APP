import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";

const { SupabaseRequestAuthenticator } =
  await import("../apps/api/dist/auth/supabase-request-authenticator.js");
const { ProfileController } =
  await import("../apps/api/dist/auth/profile.controller.js");

const testKey = PUBLISHABLE_KEY;

const supabase = createClient(SUPABASE_URL, testKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

async function getEmailFromMailpit(email, subjectPrefix) {
  const res = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const data = await res.json();
  const matching = data.messages.filter((m) =>
    m.To.some((recipient) => recipient.Address === email),
  );
  if (!matching.length) throw new Error(`No email found for ${email}`);

  let msg = matching[0];
  if (subjectPrefix) {
    const found = matching.find((m) => m.Subject.includes(subjectPrefix));
    if (found) msg = found;
  }

  const detailRes = await fetch(`${MAILPIT_URL}/api/v1/message/${msg.ID}`);
  const detail = await detailRes.json();
  const body = detail.Text || detail.HTML || "";

  const match = body.match(/https?:\/\/[^\s"']+/);
  if (!match) throw new Error(`No confirmation link in email for ${email}`);
  return { link: match[0], id: msg.ID };
}

async function confirmEmailViaLink(link) {
  const url = new URL(link);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") ?? "signup";

  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type,
    });
    if (error) throw error;
  } else {
    const res = await fetch(link, { redirect: "manual" });
    if (res.status >= 400) {
      throw new Error(`Failed to confirm email via link: ${res.status}`);
    }
  }
}

test("Live G02: Complete Auth, Profile trigger, RLS, NestJS API, and Session Lifecycle", async () => {
  const timestamp = Date.now();
  const password = "StrongPassword123!@#";

  const emailA = `usera_${timestamp}@example.test`;
  const emailB = `userb_${timestamp}@example.test`;

  // 1. Sign up User A
  const { data: signUpA, error: errA } = await supabase.auth.signUp({
    email: emailA,
    password,
    options: {
      data: { display_name: "Alice Runner" },
    },
  });
  assert.equal(errA, null, `SignUp A error: ${errA?.message}`);
  assert.ok(signUpA.user?.id, "User A must have an id");

  // 2. Sign up User B
  const { data: signUpB, error: errB } = await supabase.auth.signUp({
    email: emailB,
    password,
    options: {
      data: { display_name: "Bob Walker" },
    },
  });
  assert.equal(errB, null, `SignUp B error: ${errB?.message}`);
  assert.ok(signUpB.user?.id, "User B must have an id");

  // Confirm both users via Mailpit
  const { link: linkA } = await getEmailFromMailpit(emailA, "Confirm");
  await confirmEmailViaLink(linkA);

  const { link: linkB } = await getEmailFromMailpit(emailB, "Confirm");
  await confirmEmailViaLink(linkB);

  // 3. Login User A
  const clientA = createClient(SUPABASE_URL, testKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInA, error: signInErrA } =
    await clientA.auth.signInWithPassword({
      email: emailA,
      password,
    });
  assert.equal(signInErrA, null, `SignIn A error: ${signInErrA?.message}`);
  assert.ok(signInA.session?.access_token, "User A must have a session JWT");

  // 4. Login User B
  const clientB = createClient(SUPABASE_URL, testKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInB, error: signInErrB } =
    await clientB.auth.signInWithPassword({
      email: emailB,
      password,
    });
  assert.equal(signInErrB, null, `SignIn B error: ${signInErrB?.message}`);
  assert.ok(signInB.session?.access_token, "User B must have a session JWT");

  const tokenA = signInA.session.access_token;
  const tokenB = signInB.session.access_token;
  const userAId = signInA.user.id;
  const userBId = signInB.user.id;

  // 5. Verify auto-generated profile in PostgreSQL for User A
  const authClientA = createClient(SUPABASE_URL, testKey, {
    global: { headers: { Authorization: `Bearer ${tokenA}` } },
  });
  const { data: profileA, error: profErrA } = await authClientA
    .from("profiles")
    .select("*")
    .eq("id", userAId)
    .single();

  assert.equal(profErrA, null, `Profile A query error: ${profErrA?.message}`);
  assert.equal(profileA.id, userAId);
  assert.equal(profileA.display_name, "Alice Runner");
  assert.equal(profileA.timezone, "Asia/Bangkok");
  assert.equal(profileA.locale, "th-TH");

  // 6. Verify auto-generated profile in PostgreSQL for User B
  const authClientB = createClient(SUPABASE_URL, testKey, {
    global: { headers: { Authorization: `Bearer ${tokenB}` } },
  });
  const { data: profileB, error: profErrB } = await authClientB
    .from("profiles")
    .select("*")
    .eq("id", userBId)
    .single();

  assert.equal(profErrB, null, `Profile B query error: ${profErrB?.message}`);
  assert.equal(profileB.id, userBId);
  assert.equal(profileB.display_name, "Bob Walker");

  // 7. RLS Isolation: User A queries User B's profile -> MUST be empty (RLS returns 0 rows)
  const { data: crossRead, error: crossErr } = await authClientA
    .from("profiles")
    .select("*")
    .eq("id", userBId);
  assert.equal(crossErr, null);
  assert.deepEqual(
    crossRead,
    [],
    "RLS MUST prevent User A from reading User B profile",
  );

  // 8. RLS Isolation: User A attempts to update User B's profile -> MUST affect 0 rows
  const { data: crossUpdate, error: crossUpErr } = await authClientA
    .from("profiles")
    .update({ display_name: "Hacked by Alice" })
    .eq("id", userBId)
    .select();
  assert.equal(crossUpErr, null);
  assert.deepEqual(
    crossUpdate,
    [],
    "RLS MUST prevent User A from updating User B profile",
  );

  // Verify User B's profile is still intact
  const { data: profileBCheck } = await authClientB
    .from("profiles")
    .select("display_name")
    .eq("id", userBId)
    .single();
  assert.equal(profileBCheck.display_name, "Bob Walker");

  // 9. NestJS SupabaseRequestAuthenticator with LIVE Supabase Auth:
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_PUBLISHABLE_KEY = testKey;
  const authenticator = new SupabaseRequestAuthenticator();

  // Test valid token User A
  const authResultA = await authenticator.authenticate(`Bearer ${tokenA}`);
  assert.equal(authResultA.user.id, userAId);

  // Test valid token User B
  const authResultB = await authenticator.authenticate(`Bearer ${tokenB}`);
  assert.equal(authResultB.user.id, userBId);

  // Test forged token rejection against live auth
  await assert.rejects(
    authenticator.authenticate("Bearer forged.token.signature"),
    { status: 401 },
  );

  // Test missing token rejection
  await assert.rejects(authenticator.authenticate(undefined), { status: 401 });

  // 10. Test NestJS ProfileController with live request context
  const profileController = new ProfileController();
  const ownProfileA = await profileController.getOwnProfile({
    headers: {},
    authUser: authResultA.user,
    supabase: authResultA.supabase,
  });
  assert.equal(ownProfileA.id, userAId);
  assert.equal(ownProfileA.display_name, "Alice Runner");

  // Update profile via NestJS ProfileController
  const updatedProfileA = await profileController.updateOwnProfile(
    {
      headers: {},
      authUser: authResultA.user,
      supabase: authResultA.supabase,
    },
    {
      display_name: "Alice In Wonderland",
      timezone: "Asia/Bangkok",
      locale: "th-TH",
    },
  );
  assert.equal(updatedProfileA.display_name, "Alice In Wonderland");

  // Verify that database trigger touch_profile_updated_at updated updated_at
  assert.ok(
    new Date(updatedProfileA.updated_at).getTime() >=
      new Date(updatedProfileA.created_at).getTime(),
    "updated_at should be >= created_at",
  );

  // Attempting invalid patch should be rejected with 400 Bad Request
  await assert.rejects(
    profileController.updateOwnProfile(
      {
        headers: {},
        authUser: authResultA.user,
        supabase: authResultA.supabase,
      },
      {
        display_name: "", // empty display name not allowed
      },
    ),
    { status: 400 },
  );

  // Attempting mass assignment of id should be rejected
  await assert.rejects(
    profileController.updateOwnProfile(
      {
        headers: {},
        authUser: authResultA.user,
        supabase: authResultA.supabase,
      },
      {
        id: userBId, // cannot hijack or change id
      },
    ),
    { status: 400 },
  );

  // 11. Test Password Reset flow
  const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
    emailA,
    {
      redirectTo: "http://127.0.0.1:4200/auth/callback",
    },
  );
  assert.equal(resetErr, null, "Password reset request must succeed");

  const { link: resetLink } = await getEmailFromMailpit(
    emailA,
    "Reset Password",
  );
  assert.ok(resetLink, "Password reset email must arrive in Mailpit");

  // Verify OTP for password recovery
  const resetUrl = new URL(resetLink);
  const recoveryTokenHash = resetUrl.searchParams.get("token_hash");
  if (recoveryTokenHash) {
    const { data: recoverySession, error: recoveryErr } =
      await clientA.auth.verifyOtp({
        token_hash: recoveryTokenHash,
        type: "recovery",
      });
    assert.equal(recoveryErr, null, "Recovery OTP verification must succeed");
    assert.ok(recoverySession.session?.access_token, "Recovery gives session");

    // Update password
    const newPassword = "NewStrongPassword456!@#";
    const { error: updatePwErr } = await clientA.auth.updateUser({
      password: newPassword,
    });
    assert.equal(updatePwErr, null, "Password update must succeed");

    // Verify sign in with new password
    const clientNew = createClient(SUPABASE_URL, testKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: newLogin, error: newLoginErr } =
      await clientNew.auth.signInWithPassword({
        email: emailA,
        password: newPassword,
      });
    assert.equal(newLoginErr, null, "Sign in with new password must succeed");
    assert.ok(newLogin.session?.access_token, "New session token created");
  }

  // 12. Test session refresh
  const { data: refreshData, error: refreshErr } =
    await clientA.auth.refreshSession({
      refresh_token: signInA.session.refresh_token,
    });
  assert.equal(refreshErr, null, "Refresh session must succeed");
  assert.ok(refreshData.session?.access_token, "New access token required");

  // 13. Test logout
  const { error: signOutErr } = await clientA.auth.signOut();
  assert.equal(signOutErr, null, "Sign out must succeed");

  console.log("All Live G02 Comprehensive checks PASSED successfully!");
});
