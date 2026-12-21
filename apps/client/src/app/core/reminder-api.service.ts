import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  ReminderListSchema,
  ReminderSchema,
  type Reminder,
  type ReminderCreate,
  type ReminderStatus,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";
import { ReminderNotificationsService } from "./reminder-notifications.service";

@Injectable({ providedIn: "root" })
export class ReminderApiService {
  private readonly api = inject(ApiClientService);
  private readonly localNotifications = inject(ReminderNotificationsService);

  readonly due = signal<Reminder[]>([]);
  readonly reminders = signal<Reminder[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly notificationMessage = signal<string | null>(null);

  async load(status?: ReminderStatus): Promise<Reminder[]> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const query = status ? `?status=${encodeURIComponent(status)}` : "";
      const value = await this.api.requestLocal<unknown>(
        `${ApiRoutes.reminders}${query}`,
      );
      const parsed = ReminderListSchema.parse(value);
      this.reminders.set(parsed);
      if (!status || status === "pending") {
        void this.localNotifications.reconcile(parsed).catch(() => {
          this.notificationMessage.set(
            "ซิงก์การแจ้งเตือนบนอุปกรณ์ไม่สำเร็จ รายการเตือนในแอปยังใช้งานได้",
          );
        });
      }
      return parsed;
    } catch (cause) {
      this.error.set(errorMessage(cause));
      throw cause;
    } finally {
      this.loading.set(false);
    }
  }

  async refreshDue(): Promise<Reminder[]> {
    try {
      const value = await this.api.requestLocal<unknown>(
        `${ApiRoutes.reminders}/due`,
      );
      const parsed = ReminderListSchema.parse(value);
      this.due.set(parsed);
      return parsed;
    } catch (cause) {
      this.error.set(errorMessage(cause));
      return [];
    }
  }

  async create(input: ReminderCreate): Promise<Reminder> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const value = await this.api.requestLocal<unknown>(ApiRoutes.reminders, {
        method: "POST",
        body: JSON.stringify(input),
      });
      const created = ReminderSchema.parse(value);
      this.reminders.update((items) =>
        [created, ...items].sort(compareReminders),
      );
      this.notificationMessage.set(null);
      void this.localNotifications
        .schedule(created)
        .then((scheduled) => {
          if (
            created.status !== "pending" ||
            Date.parse(created.remind_at) <= Date.now()
          ) {
            this.notificationMessage.set(null);
          } else if (!scheduled) {
            this.notificationMessage.set(
              this.localNotifications.supportsNativeNotifications
                ? "บันทึกแล้ว แต่ไม่ได้ตั้งการแจ้งเตือนของระบบ อาจยังไม่ได้อนุญาตหรือเวลาเตือนผ่านไปแล้ว"
                : "บันทึกแล้ว เว็บจะตรวจรายการเตือนเมื่อเปิดแอปอยู่",
            );
          } else if (this.localNotifications.precisionWarning()) {
            this.notificationMessage.set(
              "บันทึกแล้ว แต่ยังไม่ได้อนุญาตปลุกและเตือน การแจ้งเตือนอาจล่าช้า เปิดสิทธิ์ในตั้งค่าเพื่อเตือนตรงเวลา",
            );
          }
        })
        .catch(() => {
          this.notificationMessage.set(
            "บันทึกแล้ว แต่ตั้งการแจ้งเตือนบนอุปกรณ์ไม่สำเร็จ",
          );
        });
      await this.refreshDue();
      return created;
    } catch (cause) {
      this.error.set(errorMessage(cause));
      throw cause;
    } finally {
      this.loading.set(false);
    }
  }

  async cancel(id: string): Promise<Reminder> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.reminders}/${id}/cancel`,
      { method: "POST" },
    );
    const cancelled = ReminderSchema.parse(value);
    await this.localNotifications.cancel(id).catch(() => undefined);
    this.reminders.update((items) => items.filter((item) => item.id !== id));
    this.due.update((items) => items.filter((item) => item.id !== id));
    return cancelled;
  }

  async markFired(id: string): Promise<Reminder> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.reminders}/${id}/fired`,
      { method: "POST" },
    );
    const fired = ReminderSchema.parse(value);
    await this.localNotifications.cancel(id).catch(() => undefined);
    this.reminders.update((items) => items.filter((item) => item.id !== id));
    this.due.update((items) => items.filter((item) => item.id !== id));
    return fired;
  }

  clear(): void {
    void this.localNotifications.clearOwned().catch(() => undefined);
    this.due.set([]);
    this.reminders.set([]);
    this.error.set(null);
    this.notificationMessage.set(null);
  }
}

function compareReminders(left: Reminder, right: Reminder): number {
  return (
    Date.parse(left.remind_at) - Date.parse(right.remind_at) ||
    left.id.localeCompare(right.id)
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "โหลดการเตือนไม่สำเร็จ";
}
