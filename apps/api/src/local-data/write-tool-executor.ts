import { Injectable } from "@nestjs/common";
import { TasksRepository } from "./tasks.repository.js";
import { EventsRepository } from "./events.repository.js";
import { NotesRepository } from "./notes.repository.js";
import type { Task, Event, Note } from "@secretary/contracts";

export interface WriteToolResult {
  tool: string;
  action: "created" | "updated" | "completed";
  entityId: string;
  entity: Task | Event | Note | null;
}

@Injectable()
export class WriteToolExecutor {
  constructor(
    private readonly tasksRepo: TasksRepository,
    private readonly eventsRepo: EventsRepository,
    private readonly notesRepo: NotesRepository,
  ) {}

  public execute(
    ownerId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): WriteToolResult {
    switch (toolName) {
      case "tasks.create":
      case "create_task": {
        const title = String(args["title"] || "").trim();
        if (!title) throw new Error("Task title is required.");
        const priority = (args["priority"] as "low" | "medium" | "high") || "medium";
        const description = typeof args["description"] === "string" ? args["description"] : undefined;
        const dueDate = typeof args["due_date"] === "string" ? args["due_date"] : undefined;
        const dueAt = typeof args["due_at"] === "string" ? args["due_at"] : undefined;
        const idempotencyKey = typeof args["idempotency_key"] === "string" ? args["idempotency_key"] : undefined;

        const task = this.tasksRepo.create(
          ownerId,
          {
            title,
            description,
            priority,
            due_date: dueDate,
            due_at: dueAt,
            idempotencyKey,
          },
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
        const id = String(args["id"] || "");
        if (!id) throw new Error("Task id is required.");
        const expectedVersion = Number(args["expected_version"] || 1);
        const task = this.tasksRepo.patch(ownerId, id, { status: "done" }, expectedVersion);
        return {
          tool: "tasks.complete",
          action: "completed",
          entityId: id,
          entity: task,
        };
      }

      case "tasks.update":
      case "update_task": {
        const id = String(args["id"] || "");
        if (!id) throw new Error("Task id is required.");
        const expectedVersion = Number(args["expected_version"] || 1);
        const patch = (args["patch"] as Record<string, unknown>) || {};
        const task = this.tasksRepo.patch(ownerId, id, {
          title: typeof patch["title"] === "string" ? patch["title"] : undefined,
          status: patch["status"] as "todo" | "doing" | "done" | undefined,
          priority: patch["priority"] as "low" | "medium" | "high" | undefined,
          description: typeof patch["description"] === "string" ? patch["description"] : undefined,
        }, expectedVersion);
        return {
          tool: "tasks.update",
          action: "updated",
          entityId: id,
          entity: task,
        };
      }

      case "events.create":
      case "create_event": {
        const title = String(args["title"] || "").trim();
        if (!title) throw new Error("Event title is required.");
        const startAt = String(args["start_at"] || new Date().toISOString());
        const endAt = typeof args["end_at"] === "string"
          ? args["end_at"]
          : new Date(Date.parse(startAt) + 3600000).toISOString();
        const location = typeof args["location"] === "string" ? args["location"] : undefined;

        const event = this.eventsRepo.create(ownerId, {
          title,
          start_at: startAt,
          end_at: endAt,
          location,
        });

        return {
          tool: "events.create",
          action: "created",
          entityId: event.id,
          entity: event,
        };
      }

      case "events.update":
      case "update_event": {
        const id = String(args["id"] || "");
        if (!id) throw new Error("Event id is required.");
        const expectedVersion = Number(args["expected_version"] || 1);
        const patch = (args["patch"] as Record<string, unknown>) || {};
        const event = this.eventsRepo.patch(ownerId, id, {
          title: typeof patch["title"] === "string" ? patch["title"] : undefined,
          start_at: typeof patch["start_at"] === "string" ? patch["start_at"] : undefined,
          end_at: typeof patch["end_at"] === "string" ? patch["end_at"] : undefined,
          location: typeof patch["location"] === "string" ? patch["location"] : undefined,
        }, expectedVersion);
        return {
          tool: "events.update",
          action: "updated",
          entityId: id,
          entity: event,
        };
      }

      case "notes.create":
      case "create_note": {
        const title = String(args["title"] || "").trim();
        const content = String(args["content"] || "").trim();
        if (!title && !content) throw new Error("Note title or content is required.");

        const note = this.notesRepo.create(ownerId, {
          title: title || "บันทึกไม่มีชื่อ",
          content,
        });

        return {
          tool: "notes.create",
          action: "created",
          entityId: note.id,
          entity: note,
        };
      }

      case "notes.update":
      case "update_note": {
        const id = String(args["id"] || "");
        if (!id) throw new Error("Note id is required.");
        const expectedVersion = Number(args["expected_version"] || 1);
        const patch = (args["patch"] as Record<string, unknown>) || {};
        const note = this.notesRepo.patch(ownerId, id, {
          title: typeof patch["title"] === "string" ? patch["title"] : undefined,
          content: typeof patch["content"] === "string" ? patch["content"] : undefined,
        }, expectedVersion);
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
