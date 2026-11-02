import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  LocalFileListSchema,
  LocalFileOperationSchema,
  LocalFileSchema,
  type LocalFile,
} from "@secretary/contracts";
import { ApiClientService } from "./api-client.service";

@Injectable({ providedIn: "root" })
export class LocalFileApiService {
  private readonly api = inject(ApiClientService);
  readonly files = signal<LocalFile[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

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
    const form = new FormData();
    form.append("file", file, file.name);
    const result = await this.api.requestLocal<unknown>(ApiRoutes.localFiles, {
      method: "POST",
      body: form,
    });
    LocalFileSchema.parse(result);
    await this.refresh();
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

  download(id: string): Promise<Blob> {
    return this.api.requestLocalBlob(
      `${ApiRoutes.localFiles}/${encodeURIComponent(id)}/download`,
    );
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
