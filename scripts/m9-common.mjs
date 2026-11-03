import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const EXPORT_ROOT = "D:/GF_web_APP/.local-data/m9-export";
export const TABLES = {
  profiles: [
    "id",
    "id",
    "id display_name avatar_url timezone locale created_at updated_at",
  ],
  tasks: [
    "id",
    "user_id",
    "id user_id title description status priority due_date due_at completed_at version idempotency_key idempotency_hash created_at updated_at",
  ],
  events: [
    "id",
    "user_id",
    "id user_id title description start_at end_at location version created_at updated_at",
  ],
  notes: [
    "id",
    "user_id",
    "id user_id title content version created_at updated_at",
  ],
  reminders: [
    "id",
    "user_id",
    "id user_id title remind_at status target_type target_id created_at updated_at",
  ],
  rev4_conversations: [
    "id",
    "owner_id",
    "id owner_id title created_at updated_at deleted_at",
  ],
  rev4_messages: [
    "id",
    "owner_id",
    "id conversation_id owner_id run_id role content created_at",
  ],
  rev4_runs: [
    "id",
    "owner_id",
    "id request_id conversation_id owner_id device_id user_message_id idempotency_key input_hash state epoch deadline_at error_code created_at updated_at terminal_at",
  ],
  rev4_run_events: [
    "run_id seq",
    null,
    "run_id seq event_json event_bytes created_at",
  ],
  rev4_tool_receipts: [
    "jti",
    null,
    "jti run_id request_hash receipt_json created_at",
  ],
  local_files: [
    "id",
    "owner_id",
    "id owner_id file_name size_bytes storage_path created_at index_status",
  ],
  local_document_chunks: [
    "id",
    "owner_id",
    "id file_id owner_id chunk_index start_offset end_offset content",
  ],
  memory_items: [
    "id",
    "owner_id",
    "id fact_group_id owner_id kind key value status confidence source_conversation_id source_message_id source_run_id source_created_at created_at updated_at valid_from valid_until expires_at supersedes_id version",
  ],
  memory_deletion_audit: ["operation_id", null, "operation_id occurred_at"],
  memory_preferences: [
    "owner_id",
    "owner_id",
    "owner_id search_enabled automatic_capture_enabled updated_at",
  ],
};
export const SKIPPED = [
  "local_sessions",
  "device_pairings",
  "rev4_device_pairings",
  "rev4_local_owner_binding",
  "rev4_pairing_rate_limits",
  "rev4_device_sessions",
  "rev4_consumed_refresh_tokens",
  "local_file_uploads",
  "local_file_upload_chunks",
  "memory_embeddings",
];
export const names = Object.keys(TABLES);
export const columns = (table) => TABLES[table][2].split(" ");
export const keys = (table) => TABLES[table][0].split(" ");
export const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export function fail(code) {
  throw new Error(code);
}
export function uuid(value) {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(value)
  )
    fail("M9_INVALID_UUID");
  return value.toLowerCase();
}
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(",")}}`;
}
export const rowKey = (table, row) =>
  canonical(keys(table).map((key) => row[key]));
export function contentHash(table, rows) {
  return sha256(
    rows
      .map((row) =>
        canonical(
          Object.fromEntries(columns(table).map((key) => [key, row[key]])),
        ),
      )
      .sort()
      .join("\n"),
  );
}
export function assertExportPath(directory) {
  const resolved = path.resolve(directory);
  const root = path.resolve(EXPORT_ROOT);
  const relative = path.relative(root, resolved);
  if (
    !relative ||
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !/^[D]:/iu.test(resolved)
  )
    fail("M9_EXPORT_MUST_STAY_ON_D");
  // Never follow a junction/symlink into a less restricted directory.
  let cursor = resolved;
  while (true) {
    if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink())
      fail("M9_REPARSE_POINT");
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return resolved;
}
export function privateDirectory(directory) {
  const resolved = assertExportPath(directory);
  fs.mkdirSync(resolved, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    // Replace the entire ACL, rather than retaining unknown explicit grants.
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop'; Import-Module ($env:WINDIR + '/System32/WindowsPowerShell/v1.0/Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1'); $p=$env:M9_ACL_PATH; $u=[Security.Principal.WindowsIdentity]::GetCurrent().User; $a=[Security.AccessControl.DirectorySecurity]::new(); $a.SetOwner($u); $a.SetAccessRuleProtection($true,$false); $a.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($u,'FullControl','ContainerInherit,ObjectInherit','None','Allow')); Set-Acl -LiteralPath $p -AclObject $a",
      ],
      {
        env: { ...process.env, M9_ACL_PATH: resolved },
        stdio: "pipe",
        windowsHide: true,
      },
    );
  }
  return resolved;
}
export function privateWrite(file, data) {
  assertExportPath(file);
  fs.writeFileSync(file, data, { mode: 0o600, flag: "wx" });
}
export function parseArgs(argv, valueOptions, booleanOptions = []) {
  const result = {};
  for (let index = 0; index < argv.length; index++) {
    const name = argv[index];
    if (booleanOptions.includes(name)) {
      if (result[name]) fail("M9_DUPLICATE_ARGUMENT");
      result[name] = true;
    } else if (
      valueOptions.includes(name) &&
      argv[index + 1] &&
      !argv[index + 1].startsWith("--")
    ) {
      if (name === "--owner-map") (result[name] ??= []).push(argv[++index]);
      else {
        if (result[name]) fail("M9_DUPLICATE_ARGUMENT");
        result[name] = argv[++index];
      }
    } else fail("M9_INVALID_ARGUMENT");
  }
  return result;
}
export const isMain = (url) =>
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url);
export function safeError(error) {
  // Never emit database errors: detail often contains complete personal rows.
  const code = /^M9_[A-Z0-9_]+$/u.test(error?.message ?? "")
    ? error.message
    : "M9_OPERATION_FAILED";
  console.error(JSON.stringify({ error: code }));
  process.exitCode = 1;
}
export function assertLocalTestDatabase(value) {
  const url = new URL(value);
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "25432" ||
    url.pathname !== "/postgres" ||
    url.search ||
    url.hash
  )
    fail("M9_TEST_REQUIRES_LOCAL_DATABASE");
}
export async function transaction(client, operation) {
  await client.query("BEGIN");
  try {
    const result = await operation();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
