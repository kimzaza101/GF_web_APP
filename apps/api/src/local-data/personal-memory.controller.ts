import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Patch,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  PersonalMemoryCandidateCreateSchema,
  PersonalMemoryListQuerySchema,
  PersonalMemoryListSchema,
  PersonalMemoryOperationSchema,
  PersonalMemoryPreferencesSchema,
  PersonalMemoryPreferencesUpdateSchema,
  PersonalMemoryReviewSchema,
  PersonalMemorySchema,
  type PersonalMemory,
} from "@secretary/contracts";
import { LocalSessionGuard } from "../local-auth/local-session.guard.js";
import type { LocalAuthenticatedRequest } from "../local-auth/local-session.guard.js";
import { PersonalMemoryRepository } from "./personal-memory.repository.js";
import { PersonalMemoryPreferencesRepository } from "./personal-memory-preferences.repository.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/** User-reviewed Memory endpoints. Agent and run-grant routes stay disabled. */
@Controller("system-data/v1/memory")
@UseGuards(LocalSessionGuard)
export class PersonalMemoryController {
  public constructor(
    private readonly memories: PersonalMemoryRepository,
    private readonly preferences: PersonalMemoryPreferencesRepository,
  ) {}

  @Get("preferences")
  async getPreferences(@Req() request: LocalAuthenticatedRequest) {
    this.assertPaired(request);
    return PersonalMemoryPreferencesSchema.parse(
      await this.preferences.get(this.ownerId(request)),
    );
  }

  @Patch("preferences")
  async updatePreferences(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    this.assertPaired(request);
    const parsed = PersonalMemoryPreferencesUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Memory preference update.");
    }
    try {
      return PersonalMemoryPreferencesSchema.parse(
        await this.preferences.update(this.ownerId(request), parsed.data),
      );
    } catch (error) {
      if (
        isMemoryError(error, "MEMORY_SEARCH_UNAVAILABLE") ||
        isMemoryError(error, "MEMORY_AUTO_CAPTURE_UNAVAILABLE")
      ) {
        throw new ServiceUnavailableException(
          "The requested Memory feature is not enabled by server configuration.",
        );
      }
      throw error;
    }
  }

  @Get("active")
  async listActive(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<PersonalMemory[]> {
    this.assertEnabled(request);
    const parsed = PersonalMemoryListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Memory search parameters.");
    }
    return this.parseList(
      await this.memories.listActive(this.ownerId(request), parsed.data),
    );
  }

  @Get("candidates")
  async listCandidates(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ): Promise<PersonalMemory[]> {
    this.assertEnabled(request);
    const parsed = PersonalMemoryListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Memory candidate query.");
    }
    return this.parseList(
      await this.memories.listPending(this.ownerId(request), parsed.data.limit),
    );
  }

  @Post("candidates")
  async createCandidate(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<PersonalMemory> {
    this.assertEnabled(request);
    const parsed = PersonalMemoryCandidateCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid Memory candidate.",
        details: parsed.error.format(),
      });
    }
    try {
      return this.parseItem(
        await this.memories.createCandidate(this.ownerId(request), parsed.data),
      );
    } catch (error) {
      if (isMemoryError(error, "MEMORY_SOURCE_NOT_FOUND")) {
        throw new NotFoundException("Memory source was not found.");
      }
      if (isMemoryError(error, "MEMORY_LIMIT_REACHED")) {
        throw new ConflictException("The local Memory item limit was reached.");
      }
      if (isMemoryError(error, "INVALID_MEMORY_VALIDITY")) {
        throw new BadRequestException("Memory expiry must follow valid_from.");
      }
      throw error;
    }
  }

  @Post("candidates/:id/review")
  async reviewCandidate(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    this.assertEnabled(request);
    this.validateId(id);
    const parsed = PersonalMemoryReviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid Memory review action.",
        details: parsed.error.format(),
      });
    }
    try {
      const result = await this.memories.review(
        this.ownerId(request),
        id,
        parsed.data,
      );
      if (result.action === "rejected") {
        return PersonalMemoryOperationSchema.parse({
          success: true,
          id,
          action: "rejected",
        });
      }
      return this.parseItem(result.item);
    } catch (error) {
      if (isMemoryError(error, "MEMORY_NOT_FOUND")) {
        throw new NotFoundException("Memory candidate was not found.");
      }
      if (
        isMemoryError(error, "MEMORY_VERSION_CONFLICT") ||
        isMemoryError(error, "MEMORY_TEMPORAL_CONFLICT") ||
        isMemoryError(error, "MEMORY_LIMIT_REACHED")
      ) {
        throw new ConflictException("Memory changed; reload before reviewing.");
      }
      if (isMemoryError(error, "INVALID_MEMORY_VALIDITY")) {
        throw new BadRequestException("Memory validity range is invalid.");
      }
      throw error;
    }
  }

  @Delete(":id")
  async deleteMemory(
    @Req() request: LocalAuthenticatedRequest,
    @Param("id") id: string,
  ) {
    this.assertEnabled(request);
    this.validateId(id);
    if (!(await this.memories.delete(this.ownerId(request), id))) {
      throw new NotFoundException("Memory item was not found.");
    }
    return PersonalMemoryOperationSchema.parse({
      success: true,
      id,
      action: "deleted",
    });
  }

  private assertEnabled(request: LocalAuthenticatedRequest): void {
    if (process.env.LOCAL_MEMORY_ENABLED !== "true") {
      throw new ServiceUnavailableException(
        "Local Memory is disabled by server configuration.",
      );
    }
    this.assertPaired(request);
  }

  private assertPaired(request: LocalAuthenticatedRequest): void {
    if (request.rev4Authentication !== "device-session") {
      throw new UnauthorizedException(
        "Local Memory requires a paired device session.",
      );
    }
  }

  private ownerId(request: LocalAuthenticatedRequest): string {
    const ownerId = request.rev4Principal?.ownerId;
    if (!ownerId) throw new UnauthorizedException();
    return ownerId;
  }

  private validateId(id: string): void {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException("Memory id must be a valid UUID.");
    }
  }

  private parseItem(value: unknown): PersonalMemory {
    const parsed = PersonalMemorySchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Memory data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }

  private parseList(value: unknown): PersonalMemory[] {
    const parsed = PersonalMemoryListSchema.safeParse(value);
    if (!parsed.success) {
      throw new InternalServerErrorException(
        "Memory data from SQLite is invalid.",
      );
    }
    return parsed.data;
  }
}

function isMemoryError(error: unknown, code: string): error is Error {
  return error instanceof Error && error.message === code;
}
