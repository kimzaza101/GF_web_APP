import { Injectable } from "@nestjs/common";
import { TasksRepository } from "./tasks.repository.js";
import { EventsRepository } from "./events.repository.js";
import { assertValidTimeZone } from "./time-settings.js";

export interface AgendaTodayResult {
  date: string;
  timezone: string;
  tasks: Array<{
    id: string;
    title: string;
    status: "todo" | "doing";
    priority: "low" | "medium" | "high";
    due_date: string | null;
    due_at: string | null;
  }>;
  events: Array<{
    id: string;
    title: string;
    start_at: string;
    end_at: string | null;
  }>;
  truncated: {
    tasks: boolean;
    events: boolean;
  };
}

@Injectable()
export class AgendaExecutor {
  constructor(
    private readonly tasksRepo: TasksRepository = new TasksRepository(),
    private readonly eventsRepo: EventsRepository = new EventsRepository(),
  ) {}

  public async executeTodayAgenda(params: {
    userId?: string;
    ownerId?: string;
    referenceNow: string; // RFC3339 UTC
    timezone: string; // IANA
  }): Promise<AgendaTodayResult> {
    const userId = params.ownerId || params.userId || "";
    const referenceNow = params.referenceNow;
    const timezone = params.timezone;
    assertValidTimeZone(timezone);

    // 1. Calculate local date in the requested timezone
    const nowUtc = new Date(referenceNow);
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    // en-CA produces YYYY-MM-DD
    const localDateStr = formatter.format(nowUtc);

    const startWindow = new Date(
      nowUtc.getTime() - 24 * 3600 * 1000,
    ).toISOString();
    const endWindow = new Date(
      nowUtc.getTime() + 36 * 3600 * 1000,
    ).toISOString();

    // 2. Fetch active tasks (todo, doing)
    const rawTasks = await this.tasksRepo.getTodayTasks(
      userId,
      localDateStr,
      101,
    );
    const activeTasks = rawTasks.filter(
      (t) => t.status === "todo" || t.status === "doing",
    );
    const tasksTruncated = activeTasks.length > 100;
    const tasks = activeTasks.slice(0, 100).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status as "todo" | "doing",
      priority: t.priority,
      due_date: t.due_date,
      due_at: t.due_at,
    }));

    // 3. Fetch overlapping events
    const rawEvents = await this.eventsRepo.getTodayEvents(
      userId,
      startWindow,
      endWindow,
      101,
    );
    // Filter events that actually overlap local date in that timezone
    const matchingEvents = rawEvents.filter((e) => {
      const startLocal = formatter.format(new Date(e.start_at));
      const endLocal = e.end_at
        ? formatter.format(new Date(e.end_at))
        : startLocal;
      return (
        startLocal === localDateStr ||
        endLocal === localDateStr ||
        (startLocal < localDateStr && endLocal > localDateStr)
      );
    });
    const eventsTruncated = matchingEvents.length > 100;
    const events = matchingEvents.slice(0, 100).map((e) => ({
      id: e.id,
      title: e.title,
      start_at: e.start_at,
      end_at: e.end_at,
    }));

    return {
      date: localDateStr,
      timezone,
      tasks,
      events,
      truncated: {
        tasks: tasksTruncated,
        events: eventsTruncated,
      },
    };
  }
}
