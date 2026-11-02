import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  ReminderCreateSchema,
  ReminderListQuerySchema,
  ReminderListSchema,
  ReminderSchema,
} from "@secretary/contracts";
import { LocalSessionGuard } from "../local-auth/local-session.guard.js";
import type { LocalAuthenticatedRequest } from "../local-auth/local-session.guard.js";
import { EventsRepository } from "./events.repository.js";
import { NotesRepository } from "./notes.repository.js";
import { RemindersRepository } from "./reminders.repository.js";
import { TasksRepository } from "./tasks.repository.js";

@Controller("reminders")
@UseGuards(LocalSessionGuard)
export class RemindersController {
  constructor(
    private readonly reminders: RemindersRepository,
    private readonly tasks: TasksRepository,
    private readonly events: EventsRepository,
    private readonly notes: NotesRepository,
  ) {}

  @Get()
  async list(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    const parsed = ReminderListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid reminder query parameters.",
        details: parsed.error.format(),
      });
    }
    return this.parseList(
      await this.reminders.list(this.ownerId(request), parsed.data.status),
    );
  }

  @Get("due")
  async listDue(@Req() request: LocalAuthenticatedRequest) {
    return this.parseList(
      await this.reminders.listDue(
        this.ownerId(request),
        new Date().toISOString(),
      ),
    );
  }

  @Post()
  async create(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    const parsed = ReminderCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid reminder data.",
        details: parsed.error.format(),
      });
    }

    const ownerId = this.ownerId(request);
    await this.assertTargetIsOwned(ownerId, parsed.data);
    const reminder = await this.reminders.create(ownerId, {
      ...parsed.data,
      // SQLite's ordered text comparison is chronological only for one format.
      remind_at: new Date(parsed.data.remind_at).toISOString(),
    });
    return this.parseReminder(reminder);
  }

  @Get(":id")
  async getById(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ) {
    this.validateId(id);
    const reminder = await this.reminders.getById(this.ownerId(request), id);
    if (!reminder) throw new NotFoundException("Reminder was not found.");
    return this.parseReminder(reminder);
  }

  @Post(":id/fired")
  async markFired(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ) {
    this.validateId(id);
    const reminder = await this.reminders.markFired(this.ownerId(request), id);
    if (!reminder) throw new NotFoundException("Reminder was not found.");
    if (reminder.status === "cancelled") {
      throw new ConflictException("A cancelled reminder cannot be fired.");
    }
    return this.parseReminder(reminder);
  }

  @Post(":id/cancel")
  async cancel(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ) {
    this.validateId(id);
    const reminder = await this.reminders.cancel(this.ownerId(request), id);
    if (!reminder) throw new NotFoundException("Reminder was not found.");
    return this.parseReminder(reminder);
  }

  private ownerId(request: LocalAuthenticatedRequest): string {
    const ownerId = request.rev4Principal?.ownerId;
    if (!ownerId) throw new UnauthorizedException();
    return ownerId;
  }

  private validateId(id: string): void {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
        id,
      )
    ) {
      throw new BadRequestException("Reminder id must be a valid UUID.");
    }
  }

  private async assertTargetIsOwned(
    ownerId: string,
    input: { target_type?: "task" | "event" | "note"; target_id?: string },
  ): Promise<void> {
    if (!input.target_type || !input.target_id) return;
    const targetExists =
      input.target_type === "task"
        ? await this.tasks.getById(ownerId, input.target_id)
        : input.target_type === "event"
          ? await this.events.getById(ownerId, input.target_id)
          : await this.notes.getById(ownerId, input.target_id);
    if (!targetExists)
      throw new NotFoundException("Reminder target was not found.");
  }

  private parseReminder(value: unknown) {
    const parsed = ReminderSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Reminder data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseList(value: unknown) {
    const parsed = ReminderListSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Reminder data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }
}
