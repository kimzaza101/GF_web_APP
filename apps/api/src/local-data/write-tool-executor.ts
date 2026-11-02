import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  EventCreateSchema,
  EventPatchSchema,
  NoteCreateSchema,
  NotePatchSchema,
  TaskCreateSchema,
  TaskPatchSchema,
} from "@secretary/contracts";
import { EventsRepository } from "./events.repository.js";
import { NotesRepository } from "./notes.repository.js";
import { TasksRepository } from "./tasks.repository.js";
import type { Event, Note, Task } from "@secretary/contracts";

export interface WriteToolResult {
  tool: string;
  action: "created" | "updated" | "completed";
  entityId: string;
  entity: Task | Event | Note | null;
}

type ParsedSchema<T> = {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: unknown };
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readRecord(value: unknown, tool: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid arguments for ${tool}.`);
  }
  return value as Record<string, unknown>;
}

function assertAllowedKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  tool: string,
): void {
  const allowedSet = new Set(allowed);
  if (Object.keys(value).some((key) => !allowedSet.has(key))) {
    throw new Error(`Invalid arguments for ${tool}.`);
  }
}

function parseToolArgs<T>(
  schema: ParsedSchema<T>,
  value: unknown,
  tool: string,
): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Invalid arguments for ${tool}.`);
  return result.data;
}

function readId(value: unknown, tool: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Invalid arguments for ${tool}.`);
  }
  return value;
}

function readExpectedVersion(value: unknown, tool: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid arguments for ${tool}.`);
  }
  return value;
}

function payloadHash(tool: string, value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify({ tool, value }))
    .digest("hex");
}

@Injectable()
export class WriteToolExecutor {
  constructor(
    private readonly tasksRepo: TasksRepository,
    private readonly eventsRepo: EventsRepository,
    private readonly notesRepo: NotesRepository,
  ) {}

  public async execute(
    ownerId: string,
    toolName: string,
    rawArgs: Record<string, unknown>,
  ): Promise<WriteToolResult> {
    const args = readRecord(rawArgs, toolName);
    switch (toolName) {
      case "tasks.create":
      case "create_task": {
        assertAllowedKeys(
          args,
          [
            "title",
            "description",
            "priority",
            "due_date",
            "due_at",
            "idempotency_key",
          ],
          toolName,
        );
        const { idempotency_key: idempotencyKey, ...taskInput } = args;
        if (
          idempotencyKey !== undefined &&
          (typeof idempotencyKey !== "string" ||
            !UUID_PATTERN.test(idempotencyKey))
        ) {
          throw new Error(`Invalid arguments for ${toolName}.`);
        }
        const parsed = parseToolArgs(TaskCreateSchema, taskInput, toolName);
        const task = await this.tasksRepo.create(
          ownerId,
          parsed,
          typeof idempotencyKey === "string"
            ? {
                key: idempotencyKey,
                hash: payloadHash("tasks.create", parsed),
              }
            : undefined,
        );

        return {
          tool: "tasks.create",
          action: "created",
          entityId: task.id,
          entity: task,
        };
      }

      case "tasks.complete":
      case "complete_task": {
        assertAllowedKeys(args, ["id", "expected_version"], toolName);
        const id = readId(args["id"], toolName);
        const expectedVersion = readExpectedVersion(
          args["expected_version"],
          toolName,
        );
        const patch = parseToolArgs(
          TaskPatchSchema,
          {
            status: "done",
            expected_version: expectedVersion,
          },
          toolName,
        );
        const task = await this.tasksRepo.patch(
          ownerId,
          id,
          { status: patch.status },
          expectedVersion,
        );
        return {
          tool: "tasks.complete",
          action: "completed",
          entityId: id,
          entity: task,
        };
      }

      case "tasks.update":
      case "update_task": {
        assertAllowedKeys(args, ["id", "expected_version", "patch"], toolName);
        const id = readId(args["id"], toolName);
        const expectedVersion = readExpectedVersion(
          args["expected_version"],
          toolName,
        );
        const patchInput = readRecord(args["patch"], toolName);
        assertAllowedKeys(
          patchInput,
          ["title", "description", "status", "priority", "due_date", "due_at"],
          toolName,
        );
        const patch = parseToolArgs(
          TaskPatchSchema,
          { ...patchInput, expected_version: expectedVersion },
          toolName,
        );
        const task = await this.tasksRepo.patch(
          ownerId,
          id,
          {
            title: patch.title,
            status: patch.status,
            priority: patch.priority,
            description: patch.description,
            due_date: patch.due_date,
            due_at: patch.due_at,
          },
          expectedVersion,
        );
        return {
          tool: "tasks.update",
          action: "updated",
          entityId: id,
          entity: task,
        };
      }

      case "events.create":
      case "create_event": {
        const event = parseToolArgs(EventCreateSchema, args, toolName);
        const created = await this.eventsRepo.create(ownerId, {
          title: event.title,
          description: event.description,
          start_at: event.start_at,
          end_at: event.end_at ?? null,
          location: event.location,
        });
        return {
          tool: "events.create",
          action: "created",
          entityId: created.id,
          entity: created,
        };
      }

      case "events.update":
      case "update_event": {
        assertAllowedKeys(args, ["id", "expected_version", "patch"], toolName);
        const id = readId(args["id"], toolName);
        const expectedVersion = readExpectedVersion(
          args["expected_version"],
          toolName,
        );
        const patchInput = readRecord(args["patch"], toolName);
        assertAllowedKeys(
          patchInput,
          ["title", "description", "start_at", "end_at", "location"],
          toolName,
        );
        const patch = parseToolArgs(
          EventPatchSchema,
          { ...patchInput, expected_version: expectedVersion },
          toolName,
        );
        const event = await this.eventsRepo.patch(
          ownerId,
          id,
          {
            title: patch.title,
            description: patch.description,
            start_at: patch.start_at,
            end_at: patch.end_at,
            location: patch.location,
          },
          expectedVersion,
        );
        return {
          tool: "events.update",
          action: "updated",
          entityId: id,
          entity: event,
        };
      }

      case "notes.create":
      case "create_note": {
        const noteInput = parseToolArgs(NoteCreateSchema, args, toolName);
        const note = await this.notesRepo.create(ownerId, noteInput);
        return {
          tool: "notes.create",
          action: "created",
          entityId: note.id,
          entity: note,
        };
      }

      case "notes.update":
      case "update_note": {
        assertAllowedKeys(args, ["id", "expected_version", "patch"], toolName);
        const id = readId(args["id"], toolName);
        const expectedVersion = readExpectedVersion(
          args["expected_version"],
          toolName,
        );
        const patchInput = readRecord(args["patch"], toolName);
        assertAllowedKeys(patchInput, ["title", "content"], toolName);
        const patch = parseToolArgs(
          NotePatchSchema,
          { ...patchInput, expected_version: expectedVersion },
          toolName,
        );
        const note = await this.notesRepo.patch(
          ownerId,
          id,
          { title: patch.title, content: patch.content },
          expectedVersion,
        );
        return {
          tool: "notes.update",
          action: "updated",
          entityId: id,
          entity: note,
        };
      }

      default:
        throw new Error(`Unsupported write tool: ${toolName}`);
    }
  }
}
