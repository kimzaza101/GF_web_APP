import {
  BadRequestException,
  Body,
  Controller,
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
import {
  TaskCreateSchema,
  TaskListQuerySchema,
  TaskPatchSchema,
  TaskSchema,
  type Task,
} from "@secretary/contracts";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import type { ApiRequest } from "../auth/supabase-request-authenticator.js";

@Controller("tasks")
@UseGuards(SupabaseAuthGuard)
export class TaskController {
  @Get()
  async listTasks(
    @Req() request: ApiRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<Task[]> {
    const client = this.getRequestClient(request);
    const parsedQuery = TaskListQuerySchema.safeParse(query);
    if (!parsedQuery.success) {
      throw new BadRequestException("Invalid task query parameters.");
    }

    let builder = client
      .from("tasks")
      .select("*")
      .order("created_at", { ascending: false });

    if (parsedQuery.data.status) {
      builder = builder.eq("status", parsedQuery.data.status);
    }
    if (parsedQuery.data.priority) {
      builder = builder.eq("priority", parsedQuery.data.priority);
    }

    const { data, error } = await builder;
    if (error) {
      throw new ServiceUnavailableException("Could not load tasks.");
    }

    return (data ?? []).map((row) => this.parseTask(row));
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

    const insertPayload = {
      ...parsed.data,
      user_id: user.id,
    };

    const { data, error } = await client
      .from("tasks")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error) {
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
      .select("*")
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

    const { data, error } = await client
      .from("tasks")
      .update(parsed.data)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) {
      throw new ServiceUnavailableException(
        `Could not update task: ${error.message}`,
      );
    }
    if (!data) {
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
      .select("*")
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
    const parsed = TaskSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Task data from database is invalid.",
      );
    }
    return parsed.data;
  }
}
