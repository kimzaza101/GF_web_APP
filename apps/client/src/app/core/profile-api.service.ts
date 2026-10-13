import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  ProfileSchema,
  type Profile,
  type ProfilePatch,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";

@Injectable({ providedIn: "root" })
export class ProfileApiService {
  private readonly api = inject(ApiClientService);
  private readonly profileState = signal<Profile | null>(null);
  readonly profile = this.profileState.asReadonly();

  async load(): Promise<Profile> {
    const value = await this.api.requestBusinessData<unknown>(
      ApiRoutes.profile,
      `${ApiRoutes.systemData}/profile`,
    );
    const profile = ProfileSchema.parse(value);
    this.profileState.set(profile);
    return profile;
  }

  async update(patch: ProfilePatch): Promise<Profile> {
    const value = await this.api.requestBusinessData<unknown>(
      ApiRoutes.profile,
      `${ApiRoutes.systemData}/profile`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
    const profile = ProfileSchema.parse(value);
    this.profileState.set(profile);
    return profile;
  }

  clear(): void {
    this.profileState.set(null);
  }
}
