import {
  BadRequestException,
  Body,
  ConflictException,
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
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  EventCreateSchema,
  EventListQuerySchema,
  EventListResponseSchema,
  EventPatchSchema,
  EventSchema,
  NoteCreateSchema,
  NoteListQuerySchema,
  NoteListResponseSchema,
  NotePatchSchema,
  NoteSchema,
  ProfilePatchSchema,
  ProfileSchema,
  TaskCreateSchema,
  TaskListQuerySchema,
  TaskListResponseSchema,
  TaskPatchSchema,
  TaskSchema,
} from "@secretary/contracts";
import type { Event, Note, Profile, Task } from "@secretary/contracts";

import { LocalSessionGuard } from "../local-auth/local-session.guard.js";
import type { LocalAuthenticatedRequest } from "../local-auth/local-session.guard.js";
import { EventsRepository } from "./events.repository.js";
import { NotesRepository } from "./notes.repository.js";
import { ProfilesRepository } from "./profiles.repository.js";
import { TasksRepository } from "./tasks.repository.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

type CursorField = "created_at" | "start_at" | "updated_at";

/**
 * PC-local business-data routes. The existing Supabase routes remain the
 * client default until the separately gated R2 data migration is accepted.
 */
@Controller("system-data/v1")
@UseGuards(LocalSessionGuard)
export class SystemDataController {
  constructor(
    private readonly profiles: ProfilesRepository,
    private readonly tasks: TasksRepository,
    private readonly events: EventsRepository,
    private readonly notes: NotesRepository,
  ) {}

  @Get("profile")
  async getProfile(
    @Req() request: LocalAuthenticatedRequest,
  ): Promise<Profile> {
    const profile = await this.profiles.get(this.ownerId(request));
    if (!profile) throw new NotFoundException("Profile was not found.");
    return this.parseProfile(profile);
  }

  @Patch("profile")
  async patchProfile(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<Profile> {
    const patch = ProfilePatchSchema.safeParse(body);
    if (!patch.success) {
      throw new BadRequestException("Invalid profile update.");
    }
    const profile = await this.profiles.upsert(
      this.ownerId(request),
      patch.data,
    );
    return this.parseProfile(profile);
  }

  @Get("tasks")
  async listTasks(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    const parsed = TaskListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid task query parameters.",
        details: parsed.error.format(),
      });
    }
    const cursor = parsed.data.cursor
      ? this.decodeCursor(parsed.data.cursor, "created_at")
      : undefined;
    const rows = await this.tasks.list(this.ownerId(request), {
      status: parsed.data.status,
      priority: parsed.data.priority,
      limit: parsed.data.limit + 1,
      cursor: cursor
        ? { created_at: cursor.timestamp, id: cursor.id }
        : undefined,
    });
    const items = rows
      .slice(0, parsed.data.limit)
      .map((row) => this.parseTask(row));
    const last = items.at(-1);
    return TaskListResponseSchema.parse({
      items,
      next_cursor:
        rows.length > parsed.data.limit && last
          ? this.encodeCursor("created_at", last.created_at, last.id)
          : null,
    });
  }

  @Post("tasks")
  async createTask(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<Task> {
    const parsed = TaskCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid task data.",
        details: parsed.error.format(),
      });
    }
    const ownerId = this.ownerId(request);
    const key = this.idempotencyKey(request);
    const payload = {
      ...parsed.data,
      due_at: parsed.data.due_at
        ? new Date(parsed.data.due_at).toISOString()
        : parsed.data.due_at,
    };
    const hash = key ? this.taskPayloadHash(payload) : undefined;

    if (key && hash) {
      const existing = await this.tasks.findByIdempotency(ownerId, key, hash);
      if (existing.conflict) {
        throw new ConflictException(
          "Idempotency key was used for another task.",
        );
      }
      if (existing.task) return this.parseTask(existing.task);
    }

    try {
      return this.parseTask(
        await this.tasks.create(
          ownerId,
          payload,
          key && hash ? { key, hash } : undefined,
        ),
      );
    } catch (error) {
      if (error instanceof Error && error.message === "IDEMPOTENCY_CONFLICT") {
        throw new ConflictException(
          "Idempotency key was used for another task.",
        );
      }
      throw new InternalServerErrorException("Could not create the task.");
    }
  }

  @Get("tasks/:id")
  async getTask(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<Task> {
    this.validateId(id, "Task");
    const task = await this.tasks.getById(this.ownerId(request), id);
    if (!task) throw new NotFoundException("Task was not found.");
    return this.parseTask(task);
  }

  @Patch("tasks/:id")
  async patchTask(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Task> {
    this.validateId(id, "Task");
    const parsed = TaskPatchSchema.safeParse(body);
    if (!parsed.success || parsed.data.expected_version === undefined) {
      throw new BadRequestException(
        "Task updates require valid fields and expected_version.",
      );
    }
    const ownerId = this.ownerId(request);
    const existing = await this.tasks.getById(ownerId, id);
    if (!existing) throw new NotFoundException("Task was not found.");
    const dueDate =
      parsed.data.due_date === undefined
        ? existing.due_date
        : parsed.data.due_date;
    const dueAt =
      parsed.data.due_at === undefined ? existing.due_at : parsed.data.due_at;
    if (dueDate !== null && dueAt !== null) {
      throw new BadRequestException(
        "A task may have due_date or due_at, not both.",
      );
    }
    const { expected_version: expectedVersion, ...changes } = parsed.data;
    const patch = {
      ...changes,
      due_at:
        changes.due_at && changes.due_at !== null
          ? new Date(changes.due_at).toISOString()
          : changes.due_at,
    };
    try {
      const task = await this.tasks.patch(ownerId, id, patch, expectedVersion);
      if (!task) throw new NotFoundException("Task was not found.");
      return this.parseTask(task);
    } catch (error) {
      if (error instanceof Error && error.message === "VERSION_CONFLICT") {
        throw new ConflictException("Task was changed by another request.");
      }
      if (error instanceof NotFoundException) throw error;
      throw new InternalServerErrorException("Could not update the task.");
    }
  }

  @Delete("tasks/:id")
  async deleteTask(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<{ success: true; id: string }> {
    this.validateId(id, "Task");
    if (!(await this.tasks.delete(this.ownerId(request), id))) {
      throw new NotFoundException("Task was not found.");
    }
    return { success: true, id };
  }

  @Get("events")
  async listEvents(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    const parsed = EventListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "A valid start_at and end_at are required.",
        details: parsed.error.format(),
      });
    }
    const cursor = parsed.data.cursor
      ? this.decodeCursor(parsed.data.cursor, "start_at")
      : undefined;
    const rows = await this.events.listPage(
      this.ownerId(request),
      new Date(parsed.data.start_at).toISOString(),
      new Date(parsed.data.end_at).toISOString(),
      parsed.data.limit + 1,
      cursor ? { start_at: cursor.timestamp, id: cursor.id } : undefined,
    );
    const items = rows
      .slice(0, parsed.data.limit)
      .map((row) => this.parseEvent(row));
    const last = items.at(-1);
    return EventListResponseSchema.parse({
      items,
      next_cursor:
        rows.length > parsed.data.limit && last
          ? this.encodeCursor("start_at", last.start_at, last.id)
          : null,
    });
  }

  @Post("events")
  async createEvent(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<Event> {
    const parsed = EventCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid event data.",
        details: parsed.error.format(),
      });
    }
    const event = await this.events.create(this.ownerId(request), {
      ...parsed.data,
      start_at: new Date(parsed.data.start_at).toISOString(),
      end_at: parsed.data.end_at
        ? new Date(parsed.data.end_at).toISOString()
        : null,
    });
    return this.parseEvent(event);
  }

  @Get("events/:id")
  async getEvent(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<Event> {
    this.validateId(id, "Event");
    const event = await this.events.getById(this.ownerId(request), id);
    if (!event) throw new NotFoundException("Event was not found.");
    return this.parseEvent(event);
  }

  @Patch("events/:id")
  async patchEvent(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Event> {
    this.validateId(id, "Event");
    const parsed = EventPatchSchema.safeParse(body);
    if (!parsed.success || parsed.data.expected_version === undefined) {
      throw new BadRequestException(
        "Event updates require valid fields and expected_version.",
      );
    }
    const { expected_version: expectedVersion, ...changes } = parsed.data;
    const patch = {
      ...changes,
      start_at: changes.start_at
        ? new Date(changes.start_at).toISOString()
        : changes.start_at,
      end_at:
        changes.end_at && changes.end_at !== null
          ? new Date(changes.end_at).toISOString()
          : changes.end_at,
    };
    try {
      const event = await this.events.patch(
        this.ownerId(request),
        id,
        patch,
        expectedVersion,
      );
      if (!event) throw new NotFoundException("Event was not found.");
      return this.parseEvent(event);
    } catch (error) {
      if (error instanceof Error && error.message === "VERSION_CONFLICT") {
        throw new ConflictException("Event was changed by another request.");
      }
      if (error instanceof Error && error.message === "INVALID_EVENT_RANGE") {
        throw new BadRequestException(
          "Event end_at must be later than start_at.",
        );
      }
      if (error instanceof NotFoundException) throw error;
      throw new InternalServerErrorException("Could not update the event.");
    }
  }

  @Delete("events/:id")
  async deleteEvent(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<{ success: true; id: string }> {
    this.validateId(id, "Event");
    if (!(await this.events.delete(this.ownerId(request), id))) {
      throw new NotFoundException("Event was not found.");
    }
    return { success: true, id };
  }

  @Get("notes")
  async listNotes(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    const parsed = NoteListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid note search parameters.",
        details: parsed.error.format(),
      });
    }
    const cursor = parsed.data.cursor
      ? this.decodeCursor(parsed.data.cursor, "updated_at")
      : undefined;
    const rows = await this.notes.searchPage(
      this.ownerId(request),
      parsed.data.query ?? "",
      parsed.data.limit + 1,
      cursor ? { updated_at: cursor.timestamp, id: cursor.id } : undefined,
    );
    const items = rows
      .slice(0, parsed.data.limit)
      .map((row) => this.parseNote(row));
    const last = items.at(-1);
    return NoteListResponseSchema.parse({
      items,
      next_cursor:
        rows.length > parsed.data.limit && last
          ? this.encodeCursor("updated_at", last.updated_at, last.id)
          : null,
    });
  }

  @Post("notes")
  async createNote(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<Note> {
    const parsed = NoteCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid note data.",
        details: parsed.error.format(),
      });
    }
    return this.parseNote(
      await this.notes.create(this.ownerId(request), parsed.data),
    );
  }

  @Get("notes/:id")
  async getNote(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<Note> {
    this.validateId(id, "Note");
    const note = await this.notes.getById(this.ownerId(request), id);
    if (!note) throw new NotFoundException("Note was not found.");
    return this.parseNote(note);
  }

  @Patch("notes/:id")
  async patchNote(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Note> {
    this.validateId(id, "Note");
    const parsed = NotePatchSchema.safeParse(body);
    if (!parsed.success || parsed.data.expected_version === undefined) {
      throw new BadRequestException(
        "Note updates require valid fields and expected_version.",
      );
    }
    const { expected_version: expectedVersion, ...changes } = parsed.data;
    try {
      const note = await this.notes.patch(
        this.ownerId(request),
        id,
        changes,
        expectedVersion,
      );
      if (!note) throw new NotFoundException("Note was not found.");
      return this.parseNote(note);
    } catch (error) {
      if (error instanceof Error && error.message === "VERSION_CONFLICT") {
        throw new ConflictException("Note was changed by another request.");
      }
      if (error instanceof NotFoundException) throw error;
      throw new InternalServerErrorException("Could not update the note.");
    }
  }

  @Delete("notes/:id")
  async deleteNote(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ): Promise<{ success: true; id: string }> {
    this.validateId(id, "Note");
    if (!(await this.notes.delete(this.ownerId(request), id))) {
      throw new NotFoundException("Note was not found.");
    }
    return { success: true, id };
  }

  private ownerId(request: LocalAuthenticatedRequest): string {
    const ownerId = request.rev4Principal?.ownerId;
    if (!ownerId) throw new UnauthorizedException();
    return ownerId;
  }

  private idempotencyKey(request: LocalAuthenticatedRequest): string | null {
    const value = request.headers["idempotency-key"];
    if (value === undefined) return null;
    if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/u.test(value)) {
      throw new BadRequestException("Idempotency-Key header is invalid.");
    }
    return value;
  }

  private taskPayloadHash(payload: {
    title: string;
    description?: string | null;
    priority?: "low" | "medium" | "high";
    due_date?: string | null;
    due_at?: string | null;
  }): string {
    const canonical = JSON.stringify({
      title: payload.title,
      description: payload.description ?? null,
      priority: payload.priority ?? "medium",
      due_date: payload.due_date ?? null,
      due_at: payload.due_at ?? null,
    });
    return createHash("sha256").update(canonical).digest("hex");
  }

  private validateId(id: string, type: string): void {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException(`${type} id must be a valid UUID.`);
    }
  }

  private encodeCursor(
    field: CursorField,
    timestamp: string,
    id: string,
  ): string {
    return Buffer.from(JSON.stringify({ [field]: timestamp, id })).toString(
      "base64url",
    );
  }

  private decodeCursor(
    value: string,
    field: CursorField,
  ): { timestamp: string; id: string } {
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(value, "base64url").toString("utf8"),
      );
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid cursor.");
      }
      const record = parsed as Record<string, unknown>;
      if (
        Object.keys(record).length !== 2 ||
        !(field in record) ||
        typeof record[field] !== "string" ||
        Number.isNaN(Date.parse(record[field])) ||
        typeof record.id !== "string" ||
        !UUID_REGEX.test(record.id)
      ) {
        throw new Error("Invalid cursor.");
      }
      return {
        timestamp: new Date(record[field] as string).toISOString(),
        id: record.id,
      };
    } catch {
      throw new BadRequestException("Cursor is invalid.");
    }
  }

  private parseProfile(value: unknown): Profile {
    const parsed = ProfileSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Profile data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseTask(value: unknown): Task {
    const parsed = TaskSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Task data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseEvent(value: unknown): Event {
    const parsed = EventSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Event data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseNote(value: unknown): Note {
    const parsed = NoteSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Note data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }
}
