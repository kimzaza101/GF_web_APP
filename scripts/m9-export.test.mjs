import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fixture, removeFixture } from "./m9-fixture.mjs";
import { sha256, names, contentHash } from "./m9-common.mjs";
import { loadExport, ownerMapFromArgs } from "./m9-import-postgres.mjs";

const skip =
  process.platform === "win32"
    ? false
    : "M9 export requires the Windows D: privacy boundary";

test(
  "M9 v7 export: copy untouched, skipped credentials/FTS/vectors, hashes, raw signed text, remap",
  { skip },
  async () => {
    const f = await fixture();
    try {
      assert.equal(
        sha256(fs.readFileSync(f.dbPath)),
        f.manifest.source_db_sha256,
      );
      assert.equal(f.manifest.skipped_tables.local_sessions, 1);
      assert.equal(f.manifest.skipped_tables.device_pairings, 1);
      assert.equal(f.manifest.skipped_tables.memory_embeddings, 1);
      assert.equal(f.manifest.skipped_tables.notes_fts, 1);
      assert.ok(
        Object.keys(f.manifest.skipped_tables).includes("memory_fts_data"),
      );
      assert.equal(f.manifest.skipped_nonterminal_runs, 1);
      assert.equal(f.manifest.tables.rev4_runs.row_count, 1);
      assert.equal(f.manifest.tables.rev4_run_events.row_count, 1);
      assert.equal(f.manifest.tables.rev4_messages.row_count, 2);
      assert.deepEqual(f.manifest.owner_ids, [f.owner]);
      const mapped = randomUUID();
      const loaded = loadExport(
        f.directory,
        ownerMapFromArgs([`${f.owner}=${mapped}`]),
      );
      assert.equal(loaded.data.profiles[0].id, mapped);
      assert.equal(loaded.data.tasks[0].user_id, mapped);
      assert.equal(loaded.data.memory_preferences[0].search_enabled, true);
      assert.equal(
        loaded.data.memory_preferences[0].automatic_capture_enabled,
        false,
      );
      assert.equal(
        loaded.data.local_files[0].storage_path,
        `${mapped}/${f.ids.file}`,
      );
      assert.deepEqual(loaded.blobs.get(f.ids.file), f.blob);
      assert.equal(loaded.data.rev4_tool_receipts[0].receipt_json, f.receipt);
      for (const table of names) {
        const bytes = fs.readFileSync(path.join(f.directory, `${table}.jsonl`));
        assert.equal(bytes.includes("fixture-secret"), false);
        assert.equal(sha256(bytes), f.manifest.tables[table].sha256);
        assert.equal(
          contentHash(table, loaded.data[table]),
          contentHash(table, [...loaded.data[table]].reverse()),
        );
      }
      if (process.platform === "win32") {
        const count = execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Import-Module ($env:WINDIR + '\\System32\\WindowsPowerShell\\v1.0\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1'); $a=Get-Acl -LiteralPath $env:M9_ACL_PATH; if(!$a.AreAccessRulesProtected){exit 2}; $a.Access.Count",
          ],
          {
            env: { ...process.env, M9_ACL_PATH: f.directory },
            encoding: "utf8",
            windowsHide: true,
          },
        ).trim();
        assert.equal(count, "1");
      }
    } finally {
      removeFixture(f.root);
    }
  },
);

test(
  "M9 rejects missing owner maps, tampering, invalid UUIDs, and malformed source FKs before network access",
  { skip },
  async () => {
    const f = await fixture();
    try {
      const ownerMap = ownerMapFromArgs([`${f.owner}=${randomUUID()}`]);
      assert.throws(
        () => loadExport(f.directory, new Map()),
        /M9_OWNER_MAP_INCOMPLETE/,
      );
      const file = path.join(f.directory, "tasks.jsonl");
      const original = fs.readFileSync(file);
      fs.appendFileSync(file, " ");
      assert.throws(
        () => loadExport(f.directory, ownerMap),
        /M9_TABLE_HASH_MISMATCH/,
      );
      const raw = JSON.parse(original.toString());
      raw.id = "non-uuid";
      const altered = `${JSON.stringify(raw)}\n`;
      fs.writeFileSync(file, altered);
      f.manifest.tables.tasks.sha256 = sha256(altered);
      fs.writeFileSync(
        path.join(f.directory, "manifest.json"),
        JSON.stringify(f.manifest),
      );
      assert.throws(() => loadExport(f.directory, ownerMap), /M9_INVALID_UUID/);
      fs.writeFileSync(file, original);
      f.manifest.tables.tasks.sha256 = sha256(original);
      const messageFile = path.join(f.directory, "rev4_messages.jsonl");
      const messages = fs
        .readFileSync(messageFile, "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line));
      messages[0].conversation_id = randomUUID();
      const malformed =
        messages.map((row) => JSON.stringify(row)).join("\n") + "\n";
      fs.writeFileSync(messageFile, malformed);
      f.manifest.tables.rev4_messages.sha256 = sha256(malformed);
      fs.writeFileSync(
        path.join(f.directory, "manifest.json"),
        JSON.stringify(f.manifest),
      );
      assert.throws(
        () => loadExport(f.directory, ownerMap),
        /M9_SOURCE_FK_MISMATCH/,
      );
      assert.throws(
        () => ownerMapFromArgs(["owner=not-a-uuid"]),
        /M9_INVALID_UUID/,
      );
      const db = new DatabaseSync(f.dbPath, { readOnly: true });
      assert.throws(() => db.exec("DELETE FROM tasks"));
      db.close();
    } finally {
      removeFixture(f.root);
    }
  },
);
