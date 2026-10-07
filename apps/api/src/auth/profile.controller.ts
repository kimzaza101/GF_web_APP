import {
  BadRequestException,
  Body,
  Controller,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Patch,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import {
  ProfilePatchSchema,
  ProfileSchema,
  type Profile,
} from "@secretary/contracts";

import { SupabaseAuthGuard } from "./supabase-auth.guard.js";
import type { ApiRequest } from "./supabase-request-authenticator.js";

@Controller("auth/profile")
@UseGuards(SupabaseAuthGuard)
export class ProfileController {
  @Get()
  async getOwnProfile(@Req() request: ApiRequest): Promise<Profile> {
    if (!request.authUser) {
      throw new InternalServerErrorException("Auth context is missing.");
    }
    const client = this.getRequestClient(request);
    const { data, error } = await client
      .from("profiles")
      .select(
        "id, display_name, avatar_url, timezone, locale, created_at, updated_at",
      )
      .eq("id", request.authUser.id)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException("Could not load the profile.");
    if (!data) throw new NotFoundException("Profile was not found.");
    return this.parseProfile(data);
  }

  @Patch()
  async updateOwnProfile(
    @Req() request: ApiRequest,
    @Body() body: unknown,
  ): Promise<Profile> {
    const patch = ProfilePatchSchema.safeParse(body);
    if (!patch.success)
      throw new BadRequestException("Invalid profile update.");

    if (!request.authUser) {
      throw new InternalServerErrorException("Auth context is missing.");
    }

    const { data, error } = await this.getRequestClient(request)
      .from("profiles")
      .update(patch.data)
      .eq("id", request.authUser.id)
      .select(
        "id, display_name, avatar_url, timezone, locale, created_at, updated_at",
      )
      .single();
    if (error) {
      if (error.code === "PGRST116")
        throw new NotFoundException("Profile was not found.");
      throw new ServiceUnavailableException("Could not update the profile.");
    }
    return this.parseProfile(data);
  }

  private getRequestClient(request: ApiRequest) {
    if (!request.supabase)
      throw new InternalServerErrorException("Auth context is missing.");
    return request.supabase;
  }

  private parseProfile(value: unknown): Profile {
    const parsed = ProfileSchema.safeParse(value);
    if (!parsed.success)
      throw new InternalServerErrorException("Profile data is invalid.");
    return parsed.data;
  }
}
