import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  TaskSchema,
  TaskListResponseSchema,
  type Task,
  type TaskCreate,
  type TaskListQuery,
  type TaskPatch,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";

@Injectable({ providedIn: "root" })
export class TaskApiService {
  private readonly api = inject(ApiClientService);

  readonly tasks = signal<Task[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  async loadTasks(query?: TaskListQuery): Promise<Task[]> {
    this.loading.set(true);
    this.error.set(null);
    try {
      let path: string = ApiRoutes.tasks;
      const params = new URLSearchParams();
      if (query) {
        if (query.status) params.set("status", query.status);
        if (query.priority) params.set("priority", query.priority);
        if (query.limit !== undefined) params.set("limit", String(query.limit));
        if (query.cursor) params.set("cursor", query.cursor);
      }
      const qStr = params.toString();
      if (qStr) path = `${path}?${qStr}`;

      const res = await this.api.requestBusinessData<unknown>(
        path,
        `${ApiRoutes.systemData}/tasks${qStr ? `?${qStr}` : ""}`,
      );
      const parsedResponse = TaskListResponseSchema.parse(res);
      const parsed = parsedResponse.items;
      if (query?.cursor) {
        this.tasks.update((list) => [...list, ...parsed]);
      } else {
        this.tasks.set(parsed);
      }
      this.nextCursor.set(parsedResponse.next_cursor);
      return parsed;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "ไม่สามารถโหลดรายการงานได้";
      this.error.set(msg);
      throw err;
    } finally {
      this.loading.set(false);
    }
  }

  async createTask(payload: TaskCreate): Promise<Task> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const init: RequestInit = {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(payload),
      };
      const res = await this.api.requestBusinessData<unknown>(
        ApiRoutes.tasks,
        `${ApiRoutes.systemData}/tasks`,
        init,
      );
      const created = TaskSchema.parse(res);
      this.tasks.update((list) => [created, ...list]);
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "สร้างงานไม่สำเร็จ";
      this.error.set(msg);
      throw err;
    } finally {
      this.loading.set(false);
    }
  }

  async updateTask(id: string, patch: TaskPatch): Promise<Task> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const requestPatch =
        this.api.usesLocalBusinessData && patch.expected_version === undefined
          ? { ...patch, expected_version: await this.versionFor(id) }
          : patch;
      const res = await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.tasks}/${id}`,
        `${ApiRoutes.systemData}/tasks/${id}`,
        { method: "PATCH", body: JSON.stringify(requestPatch) },
      );
      const updated = TaskSchema.parse(res);
      this.tasks.update((list) =>
        list.map((item) => (item.id === id ? updated : item)),
      );
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "แก้ไขงานไม่สำเร็จ";
      this.error.set(msg);
      throw err;
    } finally {
      this.loading.set(false);
    }
  }

  async deleteTask(id: string): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.tasks}/${id}`,
        `${ApiRoutes.systemData}/tasks/${id}`,
        { method: "DELETE" },
      );
      this.tasks.update((list) => list.filter((item) => item.id !== id));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ลบงานไม่สำเร็จ";
      this.error.set(msg);
      throw err;
    } finally {
      this.loading.set(false);
    }
  }

  async completeTask(id: string): Promise<Task> {
    try {
      const res = this.api.usesLocalBusinessData
        ? await this.api.requestBusinessData<unknown>(
            `${ApiRoutes.tasks}/${id}/complete`,
            `${ApiRoutes.systemData}/tasks/${id}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                status: "done",
                expected_version: await this.versionFor(id),
              }),
            },
          )
        : await this.api.requestBusinessData<unknown>(
            `${ApiRoutes.tasks}/${id}/complete`,
            `${ApiRoutes.systemData}/tasks/${id}`,
            { method: "POST" },
          );
      const updated = TaskSchema.parse(res);
      this.tasks.update((list) =>
        list.map((item) => (item.id === id ? updated : item)),
      );
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "เสร็จสิ้นงานไม่สำเร็จ";
      this.error.set(msg);
      throw err;
    }
  }

  async reopenTask(id: string): Promise<Task> {
    const current = this.tasks().find((item) => item.id === id);
    return this.updateTask(id, {
      status: "todo",
      ...(current ? { expected_version: current.version } : {}),
    });
  }

  async loadMoreTasks(): Promise<Task[]> {
    const cursor = this.nextCursor();
    if (!cursor) return [];
    return this.loadTasks({ cursor, limit: 50 });
  }

  private async versionFor(id: string): Promise<number> {
    const cached = this.tasks().find((item) => item.id === id);
    if (cached) return cached.version;
    const value = await this.api.requestBusinessData<unknown>(
      `${ApiRoutes.tasks}/${id}`,
      `${ApiRoutes.systemData}/tasks/${id}`,
    );
    return TaskSchema.parse(value).version;
  }
}
