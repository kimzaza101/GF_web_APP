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
  NoteCreateSchema,
  NoteListQuerySchema,
  NoteListResponseSchema,
  NotePatchSchema,
  NoteSchema,
  type Note,
  type NoteListResponse,
} from "@secretary/contracts";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import type { ApiRequest } from "../auth/supabase-request-authenticator.js";

@Controller("notes")
@UseGuards(SupabaseAuthGuard)
export class NoteController {
  private static readonly columns =
    "id,user_id,title,content,version,created_at,updated_at";

  @Get()
  async listNotes(
    @Req() request: ApiRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<NoteListResponse> {
    const parsed = NoteListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException("Invalid note search parameters.");
    }
    const cursor = parsed.data.cursor
      ? this.decodeCursor(parsed.data.cursor)
      : null;
    const { data, error } = await this.getRequestClient(request).rpc(
      "search_notes",
      {
        p_query: parsed.data.query ?? "",
        p_limit: parsed.data.limit,
        p_cursor_updated_at: cursor?.updated_at ?? null,
        p_cursor_id: cursor?.id ?? null,
      },
    );
    if (error) {
      throw new ServiceUnavailableException("Could not load notes.");
    }

    const items = ((data ?? []) as unknown[]).map((row) => this.parseNote(row));
    const last = items.at(-1);
    return NoteListResponseSchema.parse({
      items,
      next_cursor:
        items.length === parsed.data.limit && last
          ? this.encodeCursor(last.updated_at, last.id)
          : null,
    });
  }

  @Post()
  async createNote(
    @Req() request: ApiRequest,
    @Body() body: unknown,
  ): Promise<Note> {
    const parsed = NoteCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid note data.",
        details: parsed.error.format(),
      });
    }

    const { data, error } = await this.getRequestClient(request)
      .from("notes")
      .insert({ ...parsed.data, user_id: this.getAuthUser(request).id })
      .select(NoteController.columns)
      .single();
    if (error) {
      throw new ServiceUnavailableException("Could not create the note.");
    }
    return this.parseNote(data);
  }

  @Get(":id")
  async getNote(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<Note> {
    this.validateId(id);
    const { data, error } = await this.getRequestClient(request)
      .from("notes")
      .select(NoteController.columns)
      .eq("id", id)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not load the note.");
    if (!data) throw new NotFoundException("Note was not found.");
    return this.parseNote(data);
  }

  @Patch(":id")
  async updateNote(
    @Req() request: ApiRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<Note> {
    this.validateId(id);
    const parsed = NotePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid note update data.",
        details: parsed.error.format(),
      });
    }

    const { expected_version: expectedVersion, ...changes } = parsed.data;
    let update = this.getRequestClient(request)
      .from("notes")
      .update(changes)
      .eq("id", id);
    if (expectedVersion !== undefined)
      update = update.eq("version", expectedVersion);

    const { data, error } = await update
      .select(NoteController.columns)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not update the note.");
    if (!data) {
      if (
        expectedVersion !== undefined &&
        (await this.noteIsVisible(request, id))
      ) {
        throw new ConflictException("Note was changed by another request.");
      }
      throw new NotFoundException("Note was not found.");
    }
    return this.parseNote(data);
  }

  @Delete(":id")
  async deleteNote(
    @Req() request: ApiRequest,
    @Param("id") id: string,
  ): Promise<{ success: boolean; id: string }> {
    this.validateId(id);
    const { data, error } = await this.getRequestClient(request)
      .from("notes")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not delete the note.");
    if (!data) throw new NotFoundException("Note was not found.");
    return { success: true, id };
  }

  private async noteIsVisible(
    request: ApiRequest,
    id: string,
  ): Promise<boolean> {
    const { data, error } = await this.getRequestClient(request)
      .from("notes")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not check note version.");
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
      throw new BadRequestException("Note id must be a valid UUID.");
    }
  }

  private parseNote(value: unknown): Note {
    const parsed = NoteSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Note data from database is invalid.",
      );
    }
    return parsed.data;
  }

  private encodeCursor(updatedAt: string, id: string): string {
    return Buffer.from(JSON.stringify({ updated_at: updatedAt, id })).toString(
      "base64url",
    );
  }

  private decodeCursor(value: string): { updated_at: string; id: string } {
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(value, "base64url").toString("utf8"),
      );
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !("updated_at" in parsed) ||
        !("id" in parsed) ||
        typeof parsed.updated_at !== "string" ||
        typeof parsed.id !== "string" ||
        Number.isNaN(Date.parse(parsed.updated_at)) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
          parsed.id,
        )
      ) {
        throw new Error("invalid cursor");
      }
      return {
        updated_at: new Date(parsed.updated_at).toISOString(),
        id: parsed.id,
      };
    } catch {
      throw new BadRequestException("Note cursor is invalid.");
    }
  }
}
