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
import {
  EventCreateSchema,
  EventListQuerySchema,
  EventListResponseSchema,
  EventPatchSchema,
  EventSchema,
  type Event,
  type EventListResponse,
} from "@secretary/contracts";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import type { ApiRequest } from "../auth/supabase-request-authenticator.js";

@Controller("events")
@UseGuards(SupabaseAuthGuard)
export class EventController {
  private static readonly columns =
    "id,user_id,title,description,start_at,end_at,location,version,created_at,updated_at";

  @Get()
  async listEvents(
    @Req() request: ApiRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<EventListResponse> {
    const parsed = EventListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        "A valid start_at and end_at are required.",
      );
    }

    const cursor = parsed.data.cursor
      ? this.decodeCursor(parsed.data.cursor)
      : null;
    const { data, error } = await this.getRequestClient(request).rpc(
      "list_events_overlapping",
      {
        p_start_at: parsed.data.start_at,
        p_end_at: parsed.data.end_at,
        p_limit: parsed.data.limit,
        p_cursor_start_at: cursor?.start_at ?? null,
        p_cursor_id: cursor?.id ?? null,
      },
    );
    if (error) {
      throw new ServiceUnavailableException("Could not load calendar events.");
    }

    const items = ((data ?? []) as unknown[]).map((row) =>
      this.parseEvent(row),
    );
    const last = items.at(-1);
    return EventListResponseSchema.parse({
      items,
      next_cursor:
        items.length === parsed.data.limit && last
          ? this.encodeCursor(last.start_at, last.id)
          : null,
    });
  }

  @Post()
  async createEvent(
    @Req() request: ApiRequest,
    @Body() body: unknown,
  ): Promise<Event> {
    const parsed = EventCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid event data.",
        details: parsed.error.format(),
      });
    }

    const { data, error } = await this.getRequestClient(request)
      .from("events")
      .insert({ ...parsed.data, user_id: this.getAuthUser(request).id })
      .select(EventController.columns)
      .single();
    if (error) {
      if (error.code === "23514") {
        throw new BadRequestException("The event time range is invalid.");
      }
      throw new ServiceUnavailableException("Could not create the event.");
    }
    return this.parseEvent(data);
  }

  @Get(":id")
  async getEvent(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<Event> {
    this.validateId(id);
    const { data, error } = await this.getRequestClient(request)
      .from("events")
      .select(EventController.columns)
      .eq("id", id)
      .maybeSingle();
    if (error) {
      throw new ServiceUnavailableException("Could not load the event.");
    }
    if (!data) throw new NotFoundException("Event was not found.");
    return this.parseEvent(data);
  }

  @Patch(":id")
  async updateEvent(
    @Req() request: ApiRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Event> {
    this.validateId(id);
    const parsed = EventPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid event update data.",
        details: parsed.error.format(),
      });
    }

    const { expected_version: expectedVersion, ...changes } = parsed.data;
    let update = this.getRequestClient(request)
      .from("events")
      .update(changes)
      .eq("id", id);
    if (expectedVersion !== undefined)
      update = update.eq("version", expectedVersion);

    const { data, error } = await update
      .select(EventController.columns)
      .maybeSingle();
    if (error) {
      if (error.code === "23514") {
        throw new BadRequestException(
          "The event end must be later than its start.",
        );
      }
      throw new ServiceUnavailableException("Could not update the event.");
    }
    if (!data) {
      if (
        expectedVersion !== undefined &&
        (await this.eventIsVisible(request, id))
      ) {
        throw new ConflictException("Event was changed by another request.");
      }
      throw new NotFoundException("Event was not found.");
    }
    return this.parseEvent(data);
  }

  @Delete(":id")
  async deleteEvent(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<{ success: boolean; id: string }> {
    this.validateId(id);
    const { data, error } = await this.getRequestClient(request)
      .from("events")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not delete the event.");
    if (!data) throw new NotFoundException("Event was not found.");
    return { success: true, id };
  }

  private async eventIsVisible(
    request: ApiRequest,
    id: string,
  ): Promise<boolean> {
    const { data, error } = await this.getRequestClient(request)
      .from("events")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not check event version.");
    return Boolean(data);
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

  private validateId(id: string): void {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
        id,
      )
    ) {
      throw new BadRequestException("Event id must be a valid UUID.");
    }
  }

  private parseEvent(value: unknown): Event {
    const parsed = EventSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Event data from database is invalid.",
      );
    }
    return parsed.data;
  }

  private encodeCursor(startAt: string, id: string): string {
    return Buffer.from(JSON.stringify({ start_at: startAt, id })).toString(
      "base64url",
    );
  }

  private decodeCursor(value: string): { start_at: string; id: string } {
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(value, "base64url").toString("utf8"),
      );
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !("start_at" in parsed) ||
        !("id" in parsed) ||
        typeof parsed.start_at !== "string" ||
        typeof parsed.id !== "string" ||
        Number.isNaN(Date.parse(parsed.start_at)) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
          parsed.id,
        )
      ) {
        throw new Error("invalid cursor");
      }
      return {
        start_at: new Date(parsed.start_at).toISOString(),
        id: parsed.id,
      };
    } catch {
      throw new BadRequestException("Event cursor is invalid.");
    }
  }
}
