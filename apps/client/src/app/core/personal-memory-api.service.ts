import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  PersonalMemoryCandidateCreateSchema,
  PersonalMemoryListSchema,
  PersonalMemoryPreferencesSchema,
  PersonalMemoryPreferencesUpdateSchema,
  PersonalMemoryReviewSchema,
  PersonalMemorySchema,
  type PersonalMemory,
  type PersonalMemoryCandidateCreate,
  type PersonalMemoryPreferences,
  type PersonalMemoryPreferencesUpdate,
  type PersonalMemoryReview,
} from "@secretary/contracts";
import { ApiClientService } from "./api-client.service";

@Injectable({ providedIn: "root" })
export class PersonalMemoryApiService {
  private readonly api = inject(ApiClientService);
  readonly active = signal<PersonalMemory[]>([]);
  readonly candidates = signal<PersonalMemory[]>([]);
  readonly preferences = signal<PersonalMemoryPreferences | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async refresh(query = "", includeMemoryItems = true): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (query.trim()) params.set("query", query.trim());
      const preferencesPromise = this.api.requestLocal<unknown>(
        ApiRoutes.personalMemoryPreferences,
      );
      const [active, candidates, preferences] = includeMemoryItems
        ? await Promise.all([
            this.api.requestLocal<unknown>(
              `${ApiRoutes.personalMemory}/active?${params.toString()}`,
            ),
            this.api.requestLocal<unknown>(
              `${ApiRoutes.personalMemory}/candidates?limit=100`,
            ),
            preferencesPromise,
          ])
        : [[], [], await preferencesPromise];
      this.active.set(PersonalMemoryListSchema.parse(active));
      this.candidates.set(PersonalMemoryListSchema.parse(candidates));
      this.preferences.set(PersonalMemoryPreferencesSchema.parse(preferences));
    } catch (error) {
      this.error.set(messageOf(error));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async createCandidate(input: PersonalMemoryCandidateCreate): Promise<void> {
    const payload = PersonalMemoryCandidateCreateSchema.parse(input);
    await this.api.requestLocal<unknown>(
      `${ApiRoutes.personalMemory}/candidates`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    await this.refresh();
  }

  async review(
    id: string,
    input: PersonalMemoryReview,
  ): Promise<PersonalMemory | null> {
    const payload = PersonalMemoryReviewSchema.parse(input);
    const result = await this.api.requestLocal<unknown>(
      `${ApiRoutes.personalMemory}/candidates/${id}/review`,
      { method: "POST", body: JSON.stringify(payload) },
    );
    if (payload.action === "reject") {
      await this.refresh();
      return null;
    }
    const memory = PersonalMemorySchema.parse(result);
    await this.refresh();
    return memory;
  }

  async delete(id: string): Promise<void> {
    await this.api.requestLocal<unknown>(`${ApiRoutes.personalMemory}/${id}`, {
      method: "DELETE",
    });
    await this.refresh();
  }

  async updatePreferences(
    input: PersonalMemoryPreferencesUpdate,
  ): Promise<void> {
    const payload = PersonalMemoryPreferencesUpdateSchema.parse(input);
    const result = await this.api.requestLocal<unknown>(
      ApiRoutes.personalMemoryPreferences,
      { method: "PATCH", body: JSON.stringify(payload) },
    );
    this.preferences.set(PersonalMemoryPreferencesSchema.parse(result));
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "จัดการ Memory ไม่สำเร็จ";
}
