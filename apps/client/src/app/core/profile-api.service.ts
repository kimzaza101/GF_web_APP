import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  ProfileSchema,
  type Profile,
  type ProfilePatch,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";
import { DeviceReadCacheService } from "./device-read-cache.service";

@Injectable({ providedIn: "root" })
export class ProfileApiService {
  private readonly api = inject(ApiClientService);
  private readonly cache = inject(DeviceReadCacheService);
  private readonly profileState = signal<Profile | null>(null);
  readonly profile = this.profileState.asReadonly();

  constructor() {
    this.cache.onReset(() => this.clear());
  }

  async load(): Promise<Profile> {
    return this.cache.read({
      key: "profile:current",
      load: () =>
        this.api.requestBusinessData<unknown>(
          ApiRoutes.profile,
          `${ApiRoutes.systemData}/profile`,
        ),
      parse: (value) => ProfileSchema.parse(value),
      apply: (profile) => this.profileState.set(profile),
    });
  }

  async update(patch: ProfilePatch): Promise<Profile> {
    this.cache.invalidate("profile");
    const value = await this.api.requestBusinessData<unknown>(
      ApiRoutes.profile,
      `${ApiRoutes.systemData}/profile`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
    const profile = ProfileSchema.parse(value);
    this.cache.invalidate("profile");
    this.profileState.set(profile);
    return profile;
  }

  clear(): void {
    this.profileState.set(null);
  }
}
