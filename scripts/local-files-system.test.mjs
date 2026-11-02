import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { PostgresDatabase } from "../apps/api/dist/local-data/postgres-database.js";
import {
  ownerHeaders,
  pgSkip,
  useMemoryFileStore,
  useOwnerAuth,
  useTestOwners,
} from "./rev4-test-db.mjs";

const [owner1, owner2] = useTestOwners(
  crypto.randomUUID(),
  crypto.randomUUID(),
);

test(
  "local files stay owner-scoped and explicit text indexing enables bounded search",
  { skip: pgSkip },
  async () => {
    useOwnerAuth(owner1);
    useMemoryFileStore();
    const previousStorage = process.env.LOCAL_FILE_STORAGE_ENABLED;
    const previousDocumentRag = process.env.LOCAL_DOCUMENT_RAG_ENABLED;
    process.env.LOCAL_FILE_STORAGE_ENABLED = "false";
    process.env.LOCAL_DOCUMENT_RAG_ENABLED = "false";
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === "object");
      const base = `http://127.0.0.1:${address.port}/system-data/v1/files`;
      const makeHeaders = async (ownerId) => ({
        authorization: (await ownerHeaders(ownerId)).authorization,
      });
      const headers1 = await makeHeaders(owner1);
      // Only OWNER_USER_ID may use the System; any other account is rejected.
      const headers2 = await makeHeaders(owner2);

      assert.equal((await fetch(base)).status, 401);
      assert.equal((await fetch(base, { headers: headers1 })).status, 503);
      process.env.LOCAL_FILE_STORAGE_ENABLED = "true";

      const bytes = Buffer.from([0, 1, 2, 10, 13, 127, 128, 255]);
      const form = new FormData();
      form.append(
        "file",
        new Blob([bytes], { type: "text/html" }),
        "..\\private\\<script>.html",
      );
      const upload = await fetch(base, {
        method: "POST",
        headers: headers1,
        body: form,
      });
      assert.equal(upload.status, 201);
      const item = await upload.json();
      assert.equal(item.file_name, "<script>.html");
      assert.equal(item.size_bytes, bytes.length);
      assert.equal("owner_id" in item, false);

      const oversizedForm = new FormData();
      oversizedForm.append(
        "file",
        new Blob([new Uint8Array(4 * 1024 * 1024 + 1)]),
        "too-large.bin",
      );
      const oversized = await fetch(base, {
        method: "POST",
        headers: headers1,
        body: oversizedForm,
      });
      assert.ok(oversized.status >= 400);

      const ownerFiles = await fetch(base, { headers: headers1 });
      assert.equal(ownerFiles.status, 200);
      assert.deepEqual(await ownerFiles.json(), [item]);
      const otherFiles = await fetch(base, { headers: headers2 });
      assert.equal(otherFiles.status, 401);

      const documentText =
        `${"General project background and architecture. ".repeat(1700)}\n` +
        "The project uses owner scoped retrieval for long project files.";
      const documentBytes = Buffer.from(documentText, "utf8");
      const uploadInitResponse = await fetch(`${base}/uploads`, {
        method: "POST",
        headers: { ...headers1, "content-type": "application/json" },
        body: JSON.stringify({
          file_name: "ai-core-plan.md",
          size_bytes: documentBytes.length,
        }),
      });
      assert.equal(uploadInitResponse.status, 201);
      const uploadSession = await uploadInitResponse.json();
      assert.equal(uploadSession.total_bytes, documentBytes.length);
      assert.ok(uploadSession.chunk_count > 1);
      const firstChunk = documentBytes.subarray(0, uploadSession.chunk_bytes);
      const chunkPayload = {
        content_base64: firstChunk.toString("base64"),
        sha256: crypto.createHash("sha256").update(firstChunk).digest("hex"),
      };
      const uploadChunkPath = `${base}/uploads/${uploadSession.upload_id}/chunks/0`;
      assert.equal(
        (
          await fetch(uploadChunkPath, {
            method: "PUT",
            headers: {
              ...headers2,
              "content-type": "application/json",
            },
            body: JSON.stringify(chunkPayload),
          })
        ).status,
        401,
      );
      const firstChunkResponse = await fetch(uploadChunkPath, {
        method: "PUT",
        headers: { ...headers1, "content-type": "application/json" },
        body: JSON.stringify(chunkPayload),
      });
      assert.equal(firstChunkResponse.status, 200);
      const replayedChunkResponse = await fetch(uploadChunkPath, {
        method: "PUT",
        headers: { ...headers1, "content-type": "application/json" },
        body: JSON.stringify(chunkPayload),
      });
      assert.deepEqual(await replayedChunkResponse.json(), {
        success: true,
        upload_id: uploadSession.upload_id,
        chunk_index: 0,
        received: true,
      });
      const incompleteCompleteResponse = await fetch(
        `${base}/uploads/${uploadSession.upload_id}/complete`,
        { method: "POST", headers: headers1 },
      );
      assert.equal(incompleteCompleteResponse.status, 409);
      for (
        let chunkIndex = 1;
        chunkIndex < uploadSession.chunk_count;
        chunkIndex += 1
      ) {
        const start = chunkIndex * uploadSession.chunk_bytes;
        const chunk = documentBytes.subarray(
          start,
          start + uploadSession.chunk_bytes,
        );
        const response = await fetch(
          `${base}/uploads/${uploadSession.upload_id}/chunks/${chunkIndex}`,
          {
            method: "PUT",
            headers: { ...headers1, "content-type": "application/json" },
            body: JSON.stringify({
              content_base64: chunk.toString("base64"),
              sha256: crypto.createHash("sha256").update(chunk).digest("hex"),
            }),
          },
        );
        assert.equal(response.status, 200);
      }
      const prematureComplete = await fetch(
        `${base}/uploads/${uploadSession.upload_id}/complete`,
        { method: "POST", headers: headers2 },
      );
      assert.equal(prematureComplete.status, 401);
      const completeResponse = await fetch(
        `${base}/uploads/${uploadSession.upload_id}/complete`,
        { method: "POST", headers: headers1 },
      );
      assert.equal(completeResponse.status, 201);
      const document = await completeResponse.json();
      assert.equal(document.index_status, "not_indexed");
      assert.equal(document.size_bytes, documentBytes.length);
      const replayComplete = await fetch(
        `${base}/uploads/${uploadSession.upload_id}/complete`,
        { method: "POST", headers: headers1 },
      );
      assert.equal(replayComplete.status, 201);
      assert.equal((await replayComplete.json()).id, document.id);

      process.env.LOCAL_DOCUMENT_RAG_ENABLED = "true";
      const indexedResponse = await fetch(`${base}/${document.id}/index`, {
        method: "POST",
        headers: headers1,
      });
      assert.equal(indexedResponse.status, 201);
      const indexed = await indexedResponse.json();
      assert.equal(indexed.index_status, "indexed");

      const { LocalFileRepository } =
        await import("../apps/api/dist/local-data/local-file.repository.js");
      const fileRepository = app.get(LocalFileRepository);
      assert.deepEqual(
        (await fileRepository.getContent(owner1, document.id))?.content,
        documentBytes,
      );
      const matching = await fileRepository.searchDocuments(
        owner1,
        "สรุปเอกสาร owner scoped retrieval",
        5,
      );
      assert.equal(matching.length, 1);
      assert.equal(matching[0].fileId, document.id);
      assert.ok(matching[0].chunkIndex > 1);
      assert.match(matching[0].content, /owner scoped retrieval/u);
      assert.deepEqual(
        await fileRepository.searchDocuments(
          owner2,
          "owner scoped retrieval",
          5,
        ),
        [],
      );

      const downloadUrl = `${base}/${item.id}/download`;
      assert.equal(
        (await fetch(downloadUrl, { headers: headers2 })).status,
        401,
      );
      const download = await fetch(downloadUrl, { headers: headers1 });
      assert.equal(download.status, 200);
      assert.equal(
        download.headers.get("content-type"),
        "application/octet-stream",
      );
      assert.equal(download.headers.get("x-content-type-options"), "nosniff");
      assert.equal(download.headers.get("cache-control"), "no-store");
      assert.match(
        download.headers.get("content-disposition"),
        /^attachment;/u,
      );
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);

      assert.equal(
        (
          await fetch(`${base}/${item.id}`, {
            method: "DELETE",
            headers: headers2,
          })
        ).status,
        401,
      );
      const remove = await fetch(`${base}/${item.id}`, {
        method: "DELETE",
        headers: headers1,
      });
      assert.equal(remove.status, 200);
      assert.deepEqual(await remove.json(), {
        success: true,
        id: item.id,
        action: "deleted",
      });
      assert.equal(
        (await fetch(downloadUrl, { headers: headers1 })).status,
        404,
      );
      const deleteDocument = await fetch(`${base}/${document.id}`, {
        method: "DELETE",
        headers: headers1,
      });
      assert.equal(deleteDocument.status, 200);
      assert.deepEqual(
        await fileRepository.searchDocuments(
          owner1,
          "owner scoped retrieval",
          5,
        ),
        [],
      );
      assert.equal(
        (
          await PostgresDatabase.getInstance().get(
            "SELECT count(*) AS count FROM local_files WHERE owner_id = ?",
            [owner1],
          )
        ).count,
        0,
      );
    } finally {
      await app.close();
      if (previousStorage === undefined)
        delete process.env.LOCAL_FILE_STORAGE_ENABLED;
      else process.env.LOCAL_FILE_STORAGE_ENABLED = previousStorage;
      if (previousDocumentRag === undefined)
        delete process.env.LOCAL_DOCUMENT_RAG_ENABLED;
      else process.env.LOCAL_DOCUMENT_RAG_ENABLED = previousDocumentRag;
    }
  },
);
