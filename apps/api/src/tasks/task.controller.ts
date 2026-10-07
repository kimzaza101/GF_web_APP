import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Delete,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  TaskCreateSchema,
  TaskListQuerySchema,
  TaskListResponseSchema,
  TaskPatchSchema,
  TaskSchema,
  type Task,
  type TaskListResponse,
} from "@secretary/contracts";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import type { ApiRequest } from "../auth/supabase-request-authenticator.js";

@Controller("tasks")
@UseGuards(SupabaseAuthGuard)
export class TaskController {
  private static readonly taskColumns =
    "id,user_id,title,description,status,priority,due_date,due_at,completed_at,version,created_at,updated_at";

  @Get()
  async listTasks(
    @Req() request: ApiRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<TaskListResponse> {
    const client = this.getRequestClient(request);
    const parsedQuery = TaskListQuerySchema.safeParse(query);
    if (!parsedQuery.success) {
      throw new BadRequestException("Invalid task query parameters.");
    }

    let builder = client
      .from("tasks")
      .select(TaskController.taskColumns)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (parsedQuery.data.status) {
      builder = builder.eq("status", parsedQuery.data.status);
    }
    if (parsedQuery.data.priority) {
      builder = builder.eq("priority", parsedQuery.data.priority);
    }

    if (parsedQuery.data.cursor) {
      const cursor = this.decodeCursor(parsedQuery.data.cursor);
      builder = builder.or(
        `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`,
      );
    }

    builder = builder.range(0, parsedQuery.data.limit - 1);

    const { data, error } = await builder;
    if (error) {
      throw new ServiceUnavailableException("Could not load tasks.");
    }

    const items = (data ?? []).map((row) => this.parseTask(row));
    const last = items.at(-1);
    const next_cursor =
      items.length === parsedQuery.data.limit && last
        ? this.encodeCursor(last.created_at, last.id)
        : null;
    return TaskListResponseSchema.parse({ items, next_cursor });
  }

  @Post()
  async createTask(
    @Req() request: ApiRequest,
    @Body() body: unknown,
  ): Promise<Task> {
    const client = this.getRequestClient(request);
    const user = this.getAuthUser(request);

    const parsed = TaskCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid task data.",
        details: parsed.error.format(),
      });
    }

    const idempotencyKey = this.readIdempotencyKey(request);
    const idempotencyHash = idempotencyKey
      ? this.hashPayload(parsed.data)
      : undefined;

    if (idempotencyKey) {
      const existing = await this.findIdempotentTask(
        client,
        user.id,
        idempotencyKey,
      );
      if (existing) {
        this.assertSameIdempotentPayload(existing, idempotencyHash!);
        return this.parseTask(existing);
      }
    }

    const insertPayload = {
      ...parsed.data,
      user_id: user.id,
      ...(idempotencyKey
        ? { idempotency_key: idempotencyKey, idempotency_hash: idempotencyHash }
        : {}),
    };

    const { data, error } = await client
      .from("tasks")
      .insert(insertPayload)
      .select(TaskController.taskColumns)
      .single();

    if (error) {
      if (idempotencyKey && error.code === "23505") {
        const existing = await this.findIdempotentTask(
          client,
          user.id,
          idempotencyKey,
        );
        if (existing) {
          this.assertSameIdempotentPayload(existing, idempotencyHash!);
          return this.parseTask(existing);
        }
      }
      throw new ServiceUnavailableException(
        `Could not create task: ${error.message}`,
      );
    }

    return this.parseTask(data);
  }

  @Get(":id")
  async getTask(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<Task> {
    const client = this.getRequestClient(request);
    this.validateId(id);

    const { data, error } = await client
      .from("tasks")
      .select(TaskController.taskColumns)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw new ServiceUnavailableException("Could not load the task.");
    }
    if (!data) {
      throw new NotFoundException("Task was not found.");
    }

    return this.parseTask(data);
  }

  @Patch(":id")
  async updateTask(
    @Req() request: ApiRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Task> {
    const client = this.getRequestClient(request);
    this.validateId(id);

    const parsed = TaskPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid task update data.",
        details: parsed.error.format(),
      });
    }

    const { expected_version: expectedVersion, ...changes } = parsed.data;
    let update = client.from("tasks").update(changes).eq("id", id);
    if (expectedVersion !== undefined) {
      update = update.eq("version", expectedVersion);
    }

    const { data, error } = await update
      .select(TaskController.taskColumns)
      .maybeSingle();

    if (error) {
      throw new ServiceUnavailableException(
        `Could not update task: ${error.message}`,
      );
    }
    if (!data) {
      if (expectedVersion !== undefined) {
        const { data: visibleTask, error: visibilityError } = await client
          .from("tasks")
          .select("id")
          .eq("id", id)
          .maybeSingle();
        if (visibilityError) {
          throw new ServiceUnavailableException(
            "Could not verify the task version.",
          );
        }
        if (visibleTask) {
          throw new ConflictException("Task was changed by another request.");
        }
      }
      throw new NotFoundException("Task was not found.");
    }

    return this.parseTask(data);
  }

  @Delete(":id")
  async deleteTask(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<{ success: boolean; id: string }> {
    const client = this.getRequestClient(request);
    this.validateId(id);

    const { data, error } = await client
      .from("tasks")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error) {
      throw new ServiceUnavailableException("Could not delete task.");
    }
    if (!data) {
      throw new NotFoundException("Task was not found.");
    }

    return { success: true, id };
  }

  @Post(":id/complete")
  async completeTask(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<Task> {
    const client = this.getRequestClient(request);
    this.validateId(id);

    const { data, error } = await client
      .from("tasks")
      .update({ status: "done" })
      .eq("id", id)
      .select(TaskController.taskColumns)
      .maybeSingle();

    if (error) {
      throw new ServiceUnavailableException("Could not complete task.");
    }
    if (!data) {
      throw new NotFoundException("Task was not found.");
    }

    return this.parseTask(data);
  }

  private validateId(id: string): void {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException("Task id must be a valid UUID.");
    }
  }

  private getRequestClient(request: ApiRequest) {
    if (!request.supabase) {
      throw new InternalServerErrorException("Auth context is missing.");
    }
    return request.supabase;
  }

  private getAuthUser(request: ApiRequest) {
    if (!request.authUser) {
      throw new InternalServerErrorException("Auth context is missing.");
    }
    return request.authUser;
  }

  private parseTask(value: unknown): Task {
    const publicValue =
      value && typeof value === "object"
        ? (() => {
            const copy = { ...(value as Record<string, unknown>) };
            delete copy["idempotency_key"];
            delete copy["idempotency_hash"];
            return copy;
          })()
        : value;
    const parsed = TaskSchema.safeParse(publicValue);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Task data from database is invalid.",
      );
    }
    return parsed.data;
  }

  private readIdempotencyKey(request: ApiRequest): string | undefined {
    const raw =
      request.headers["idempotency-key"] ?? request.headers["Idempotency-Key"];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value === undefined) return undefined;
    const key = value.trim();
    if (!key || key.length > 255) {
      throw new BadRequestException(
        "Idempotency-Key must be between 1 and 255 characters.",
      );
    }
    return key;
  }

  private hashPayload(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex");
  }

  private async findIdempotentTask(
    client: ReturnType<TaskController["getRequestClient"]>,
    userId: string,
    key: string,
  ): Promise<Record<string, unknown> | null> {
    const { data, error } = await client
      .from("tasks")
      .select(`${TaskController.taskColumns},idempotency_hash`)
      .eq("user_id", userId)
      .eq("idempotency_key", key)
      .maybeSingle();
    if (error) {
      throw new ServiceUnavailableException(
        "Could not check the idempotency key.",
      );
    }
    return (data as Record<string, unknown> | null) ?? null;
  }

  private assertSameIdempotentPayload(
    existing: Record<string, unknown>,
    hash: string,
  ): void {
    if (existing["idempotency_hash"] !== hash) {
      throw new ConflictException(
        "Idempotency-Key was already used with different task data.",
      );
    }
  }

  private encodeCursor(createdAt: string, id: string): string {
    return Buffer.from(JSON.stringify({ created_at: createdAt, id })).toString(
      "base64url",
    );
  }

  private decodeCursor(value: string): { created_at: string; id: string } {
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(value, "base64url").toString("utf8"),
      );
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !("created_at" in parsed) ||
        !("id" in parsed) ||
        typeof parsed.created_at !== "string" ||
        typeof parsed.id !== "string" ||
        Number.isNaN(Date.parse(parsed.created_at)) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
          parsed.id,
        )
      ) {
        throw new Error("invalid cursor");
      }
      return {
        created_at: new Date(parsed.created_at).toISOString(),
        id: parsed.id,
      };
    } catch {
      throw new BadRequestException("Cursor is invalid.");
    }
  }
}
