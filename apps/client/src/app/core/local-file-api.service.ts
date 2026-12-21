import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  LocalFileListSchema,
  LocalFileOperationSchema,
  LocalFileSchema,
  LocalFileUploadCancelSchema,
  LocalFileUploadChunkResponseSchema,
  LocalFileUploadInitResponseSchema,
  type LocalFile,
} from "@secretary/contracts";
import { ApiClientService } from "./api-client.service";
import { RUNTIME_CONFIG } from "./runtime-config";
import { downloadRelayFile } from "./local-file-download.mjs";

@Injectable({ providedIn: "root" })
export class LocalFileApiService {
  private readonly api = inject(ApiClientService);
  private readonly config = inject(RUNTIME_CONFIG);
  readonly files = signal<LocalFile[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly uploadProgress = signal<number | null>(null);
  readonly downloadProgress = signal<number | null>(null);

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const result = await this.api.requestLocal<unknown>(ApiRoutes.localFiles);
      this.files.set(LocalFileListSchema.parse(result));
    } catch (error) {
      this.error.set(messageOf(error));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async upload(file: File): Promise<void> {
    this.error.set(null);
    if (this.config.remoteRelayEnabled) {
      this.uploadProgress.set(0);
      try {
        await this.uploadThroughRelay(file);
        this.uploadProgress.set(1);
      } catch (error) {
        this.error.set(messageOf(error));
        throw error;
      } finally {
        this.uploadProgress.set(null);
      }
      await this.refresh();
      return;
    }
    const form = new FormData();
    form.append("file", file, file.name);
    const result = await this.api.requestLocal<unknown>(ApiRoutes.localFiles, {
      method: "POST",
      body: form,
    });
    LocalFileSchema.parse(result);
    await this.refresh();
  }

  private async uploadThroughRelay(file: File): Promise<void> {
    let uploadId: string | null = null;
    try {
      const initValue = await this.api.requestLocal<unknown>(
        `${ApiRoutes.localFiles}/uploads`,
        {
          method: "POST",
          body: JSON.stringify({ file_name: file.name, size_bytes: file.size }),
        },
      );
      const upload = LocalFileUploadInitResponseSchema.parse(initValue);
      uploadId = upload.upload_id;
      let nextChunk = 0;
      let completedChunks = 0;
      let failure: unknown = null;
      const sendWorker = async () => {
        while (failure === null && nextChunk < upload.chunk_count) {
          const chunkIndex = nextChunk++;
          const start = chunkIndex * upload.chunk_bytes;
          const bytes = await file
            .slice(start, start + upload.chunk_bytes)
            .arrayBuffer();
          const content = new Uint8Array(bytes);
          const contentBase64 = toBase64(content);
          const digest = await globalThis.crypto.subtle.digest(
            "SHA-256",
            bytes,
          );
          const sha256 = [...new Uint8Array(digest)]
            .map((value) => value.toString(16).padStart(2, "0"))
            .join("");
          const result = await this.api.requestLocal<unknown>(
            `${ApiRoutes.localFiles}/uploads/${encodeURIComponent(uploadId!)}/chunks/${chunkIndex}`,
            {
              method: "PUT",
              body: JSON.stringify({ content_base64: contentBase64, sha256 }),
            },
          );
          LocalFileUploadChunkResponseSchema.parse(result);
          completedChunks += 1;
          this.uploadProgress.set(completedChunks / upload.chunk_count);
        }
      };
      const workerCount = Math.min(3, upload.chunk_count);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          try {
            await sendWorker();
          } catch (error) {
            failure ??= error;
          }
        }),
      );
      if (failure !== null) throw failure;

      const completeValue = await this.api.requestLocal<unknown>(
        `${ApiRoutes.localFiles}/uploads/${encodeURIComponent(upload.upload_id)}/complete`,
        { method: "POST" },
      );
      LocalFileSchema.parse(completeValue);
      uploadId = null;
    } catch (error) {
      if (uploadId) {
        try {
          const cancelValue = await this.api.requestLocal<unknown>(
            `${ApiRoutes.localFiles}/uploads/${encodeURIComponent(uploadId)}`,
            { method: "DELETE" },
          );
          LocalFileUploadCancelSchema.parse(cancelValue);
        } catch {
          // The server also expires abandoned encrypted upload chunks.
        }
      }
      throw error;
    }
  }

  async index(id: string): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const result = await this.api.requestLocal<unknown>(
        `${ApiRoutes.localFiles}/${encodeURIComponent(id)}/index`,
        { method: "POST" },
      );
      LocalFileSchema.parse(result);
      await this.refresh();
    } catch (error) {
      this.error.set(messageOf(error));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async download(id: string): Promise<Blob> {
    this.error.set(null);
    if (!this.config.remoteRelayEnabled)
      return this.api.requestLocalBlob(
        `${ApiRoutes.localFiles}/${encodeURIComponent(id)}/download`,
      );
    this.downloadProgress.set(0);
    try {
      return await downloadRelayFile(
        id,
        (path, init) => this.api.requestLocal<unknown>(path, init),
        (progress) => this.downloadProgress.set(progress),
      );
    } finally {
      this.downloadProgress.set(null);
    }
  }

  async delete(id: string): Promise<void> {
    const result = await this.api.requestLocal<unknown>(
      `${ApiRoutes.localFiles}/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    LocalFileOperationSchema.parse(result);
    await this.refresh();
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "จัดการไฟล์ไม่สำเร็จ";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary);
}
