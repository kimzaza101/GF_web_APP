import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { fixture, removeFixture } from "./m9-fixture.mjs";
import { assertLocalTestDatabase, names, contentHash } from "./m9-common.mjs";
import {
  importPostgres,
  loadExport,
  makeStorage,
  ownerMapFromArgs,
} from "./m9-import-postgres.mjs";
import { reembedMemory, EMBEDDING_KEY } from "./m9-reembed-memory.mjs";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
const quiet = () => {};
const apiBaseUrl = `https://api.cloudflare.com/client/v4/accounts/${"a".repeat(32)}/ai/v1`;
if (!skip) {
  assertLocalTestDatabase(process.env.DATABASE_URL);
  if (process.env.SUPABASE_URL !== "http://127.0.0.1:25431")
    throw new Error("M9_TEST_REQUIRES_LOCAL_STORAGE");
}

test(
  "M9 local rehearsal: dry-run, Storage round-trip, signed bytes, resume, replace isolation, embeddings",
  { skip },
  async () => {
    const f = await fixture();
    const owner = randomUUID();
    const other = randomUUID();
    const ownerMap = ownerMapFromArgs([`${f.owner}=${owner}`]);
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
    });
    await client.connect();
    const storage = makeStorage(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY,
    );
    const logs = [];
    const options = {
      directory: f.directory,
      ownerMap,
      storage,
      log: (row) => logs.push(row),
    };
    const count = async (table) =>
      Number(
        (await client.query(`SELECT count(*) AS n FROM public.${table}`))
          .rows[0].n,
      );
    const totals = async () => {
      const result = [];
      for (const table of names) result.push(await count(table));
      return result;
    };
    try {
      for (const id of [owner, other])
        await client.query(
          "INSERT INTO auth.users (id,email,aud,role) VALUES ($1,$2,'authenticated','authenticated')",
          [id, `${id}@m9.test`],
        );
      const snapshot = await totals();
      const dry = await importPostgres({ ...options, dryRun: true });
      assert.equal(dry.dryRun, true);
      assert.deepEqual(await totals(), snapshot);
      assert.equal(
        (await storage.download(`${owner}/${f.ids.file}`)).data,
        null,
      );
      // Dry-run uses actual target CHECKs, not just a shape validation.
      const loaded = loadExport(f.directory, ownerMap);
      const imported = await importPostgres(options);
      assert.equal(imported.reports.length, 15);
      for (const row of imported.reports) {
        assert.equal(row.source_count, row.target_count);
        assert.equal(row.source_sha256, row.target_sha256);
        assert.equal(
          row.source_sha256,
          contentHash(row.table, loaded.data[row.table]),
        );
      }
      const file = await storage.download(`${owner}/${f.ids.file}`);
      assert.equal(file.error, null);
      assert.deepEqual(Buffer.from(await file.data.arrayBuffer()), f.blob);
      assert.equal(
        (
          await client.query("SELECT version FROM tasks WHERE id=$1", [
            f.ids.task,
          ])
        ).rows[0].version,
        7,
      );
      assert.equal(
        new Date(
          (
            await client.query("SELECT updated_at FROM profiles WHERE id=$1", [
              owner,
            ])
          ).rows[0].updated_at,
        ).toISOString(),
        f.timestamp,
      );
      assert.equal(
        (
          await client.query(
            "SELECT receipt_json FROM rev4_tool_receipts WHERE jti=$1",
            [`fixture-${f.ids.run}`],
          )
        ).rows[0].receipt_json,
        f.receipt,
      );
      assert.equal(
        (
          await client.query(
            "SELECT event_json FROM rev4_run_events WHERE run_id=$1",
            [f.ids.run],
          )
        ).rows[0].event_json,
        loaded.data.rev4_run_events[0].event_json,
      );
      await assert.rejects(importPostgres(options), /M9_TARGET_NOT_EMPTY/);
      const resumed = await importPostgres({ ...options, resume: true });
      assert.equal(resumed.reports.length, 15);
      await client.query(
        "UPDATE tasks SET title='Synthetic changed' WHERE id=$1",
        [f.ids.task],
      );
      await assert.rejects(
        importPostgres({ ...options, resume: true }),
        /M9_RESUME_ROW_MISMATCH/,
      );

      // Seed a full second owner, including indirect ownership through runs,
      // global ledgers, Storage, uploads and vectors. Compare all bytes afterward.
      const second = await fixture();
      try {
        await importPostgres({
          directory: second.directory,
          ownerMap: ownerMapFromArgs([`${second.owner}=${other}`]),
          storage,
          log: quiet,
        });
        for (const [selectedOwner, selectedFixture] of [
          [owner, f],
          [other, second],
        ]) {
          await client.query(
            "INSERT INTO local_file_uploads (upload_id,owner_id,file_name,total_bytes,chunk_count,created_at,expires_at,status,result_file_id) VALUES ($1,$2,'synthetic',1,1,now(),now()+interval '1 hour','uploading',$3)",
            [selectedFixture.ids.file, selectedOwner, selectedFixture.ids.file],
          );
          await client.query(
            "INSERT INTO local_file_upload_chunks (upload_id,owner_id,chunk_index,content,sha256) VALUES ($1,$2,0,$3,$4)",
            [
              selectedFixture.ids.file,
              selectedOwner,
              Buffer.from("x"),
              "d".repeat(64),
            ],
          );
          await client.query(
            "INSERT INTO memory_embeddings (item_id,embedding_model_key,dimensions,embedding,updated_at) VALUES ($1,$2,768,$3::extensions.vector,now())",
            [
              selectedFixture.ids.memory,
              EMBEDDING_KEY,
              JSON.stringify([1, ...Array(767).fill(0)]),
            ],
          );
        }
        const secondBefore = await client.query(
          "SELECT row_to_json(t) AS row FROM tasks t WHERE user_id=$1",
          [other],
        );
        const secondReceipt = (
          await client.query(
            "SELECT receipt_json FROM rev4_tool_receipts WHERE jti=$1",
            [`fixture-${second.ids.run}`],
          )
        ).rows;
        const auditBefore = (
          await client.query(
            "SELECT operation_id,occurred_at FROM memory_deletion_audit ORDER BY operation_id",
          )
        ).rows;
        const replaceDry = await importPostgres({
          ...options,
          dryRun: true,
          replaceOwner: owner,
        });
        assert.equal(
          replaceDry.deletions.find((row) => row.table === "tasks")
            .delete_count,
          1,
        );
        assert.equal(
          (
            await client.query("SELECT title FROM tasks WHERE id=$1", [
              f.ids.task,
            ])
          ).rows[0].title,
          "Synthetic changed",
        );
        const replaced = await importPostgres({
          ...options,
          replaceOwner: owner,
        });
        for (const row of replaced.reports)
          assert.equal(row.source_sha256, row.target_sha256);
        for (const table of [
          "local_file_uploads",
          "local_file_upload_chunks",
        ]) {
          assert.equal(
            Number(
              (
                await client.query(
                  `SELECT count(*) AS n FROM ${table} WHERE owner_id=$1`,
                  [owner],
                )
              ).rows[0].n,
            ),
            0,
          );
          assert.equal(
            Number(
              (
                await client.query(
                  `SELECT count(*) AS n FROM ${table} WHERE owner_id=$1`,
                  [other],
                )
              ).rows[0].n,
            ),
            1,
          );
        }
        assert.equal(
          Number(
            (
              await client.query(
                "SELECT count(*) AS n FROM memory_embeddings WHERE item_id=$1",
                [f.ids.memory],
              )
            ).rows[0].n,
          ),
          0,
        );
        assert.equal(
          Number(
            (
              await client.query(
                "SELECT count(*) AS n FROM memory_embeddings WHERE item_id=$1",
                [second.ids.memory],
              )
            ).rows[0].n,
          ),
          1,
        );
        assert.deepEqual(
          (
            await client.query(
              "SELECT row_to_json(t) AS row FROM tasks t WHERE user_id=$1",
              [other],
            )
          ).rows,
          secondBefore.rows,
        );
        assert.deepEqual(
          (
            await client.query(
              "SELECT receipt_json FROM rev4_tool_receipts WHERE jti=$1",
              [`fixture-${second.ids.run}`],
            )
          ).rows,
          secondReceipt,
        );
        assert.deepEqual(
          (
            await client.query(
              "SELECT operation_id,occurred_at FROM memory_deletion_audit ORDER BY operation_id",
            )
          ).rows,
          auditBefore,
        );
        const secondFile = await storage.download(
          `${other}/${second.ids.file}`,
        );
        assert.deepEqual(
          Buffer.from(await secondFile.data.arrayBuffer()),
          second.blob,
        );
        // Check all 15 tables of the second owner still match the export.
        await importPostgres({
          directory: second.directory,
          ownerMap: ownerMapFromArgs([`${second.owner}=${other}`]),
          storage,
          resume: true,
          log: quiet,
        });
      } finally {
        await storage.remove([`${other}/${second.ids.file}`]);
        await client.query(
          "DELETE FROM rev4_tool_receipts WHERE jti=ANY($1::text[])",
          [[`fixture-${second.ids.run}`, `orphan-${second.ids.run}`]],
        );
        await client.query(
          "DELETE FROM memory_deletion_audit WHERE operation_id=$1",
          [second.ids.audit],
        );
        removeFixture(second.root);
      }
      let requests = 0;
      const mockEmbedding = async (url, init) => {
        requests++;
        assert.equal(url, `${apiBaseUrl}/embeddings`);
        const body = JSON.parse(init.body);
        assert.deepEqual(Object.keys(body).sort(), [
          "dimensions",
          "input",
          "model",
        ]);
        assert.equal(body.input, "Synthetic memory ทดสอบ");
        assert.equal(body.dimensions, 768);
        return new Response(
          JSON.stringify({
            data: [{ embedding: [1, ...Array(767).fill(0)] }],
            usage: { neurons: 3 },
          }),
          { status: 200 },
        );
      };
      const embedOptions = {
        ownerId: owner,
        apiBaseUrl,
        apiKey: "synthetic-key",
        fetchImpl: mockEmbedding,
        batchSize: 1,
        delayMs: 0,
        log: quiet,
      };
      const first = await reembedMemory(embedOptions);
      assert.equal(first.count, 1);
      assert.equal(first.neurons, 3);
      assert.equal(requests, 1);
      assert.equal((await reembedMemory(embedOptions)).count, 0);
      assert.equal(requests, 1);
      assert.equal(
        (
          await client.query(
            "SELECT embedding_model_key, dimensions FROM memory_embeddings WHERE item_id=$1",
            [f.ids.memory],
          )
        ).rows[0].embedding_model_key,
        EMBEDDING_KEY,
      );
      await client.query("DELETE FROM memory_embeddings WHERE item_id=$1", [
        f.ids.memory,
      ]);
      let rateLimitedRequests = 0;
      await assert.rejects(
        reembedMemory({
          ...embedOptions,
          fetchImpl: async () => {
            rateLimitedRequests++;
            return new Response("{}", { status: 429 });
          },
        }),
        /M9_EMBEDDING_RATE_LIMITED/,
      );
      assert.equal(rateLimitedRequests, 1);
      await assert.rejects(
        reembedMemory({
          ...embedOptions,
          fetchImpl: async (...args) => {
            await client.query(
              "UPDATE memory_items SET status='deleted',version=version+1 WHERE id=$1",
              [f.ids.memory],
            );
            return mockEmbedding(...args);
          },
        }),
        /M9_MEMORY_CHANGED_DURING_EMBEDDING/,
      );
      assert.equal(
        Number(
          (
            await client.query(
              "SELECT count(*) AS n FROM memory_embeddings WHERE item_id=$1",
              [f.ids.memory],
            )
          ).rows[0].n,
        ),
        0,
      );
      const output = JSON.stringify(logs);
      assert.equal(output.includes("Synthetic"), false);
      assert.equal(output.includes("fixture-secret"), false);
    } finally {
      await storage.remove([`${owner}/${f.ids.file}`]);
      await client.query(
        "DELETE FROM rev4_tool_receipts WHERE jti=ANY($1::text[])",
        [[`fixture-${f.ids.run}`, `orphan-${f.ids.run}`]],
      );
      await client.query(
        "DELETE FROM memory_deletion_audit WHERE operation_id=$1",
        [f.ids.audit],
      );
      await client.query("DELETE FROM auth.users WHERE id=ANY($1::uuid[])", [
        [owner, other],
      ]);
      await client.end();
      removeFixture(f.root);
    }
  },
);
