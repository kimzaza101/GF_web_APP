import { Injectable, signal } from "@angular/core";
import { Capacitor } from "@capacitor/core";
import {
  LocalNotifications,
  type LocalNotificationSchema,
} from "@capacitor/local-notifications";
import type { Reminder } from "@secretary/contracts";

const NOTIFICATION_KIND = "gf-system-reminder";
const MAX_SCHEDULED_REMINDERS = 100;

@Injectable({ providedIn: "root" })
export class ReminderNotificationsService {
  readonly precisionWarning = signal(false);

  async enableExactAlarms(): Promise<boolean> {
    if (Capacitor.getPlatform() !== "android") return false;
    const result = await LocalNotifications.changeExactNotificationSetting();
    this.precisionWarning.set(result.exact_alarm !== "granted");
    return result.exact_alarm === "granted";
  }

  private async exactAllowed(): Promise<boolean> {
    return (
      Capacitor.getPlatform() !== "android" ||
      (await LocalNotifications.checkExactNotificationSetting()).exact_alarm ===
        "granted"
    );
  }
  get supportsNativeNotifications(): boolean {
    return Capacitor.isNativePlatform();
  }

  async schedule(reminder: Reminder): Promise<boolean> {
    if (!this.supportsNativeNotifications) return false;
    if (
      reminder.status !== "pending" ||
      Date.parse(reminder.remind_at) <= Date.now()
    ) {
      return false;
    }

    const permission = await this.requestPermissionIfNeeded();
    if (permission !== "granted") return false;

    const pending = await LocalNotifications.getPending();
    const existing = pending.notifications.find(
      (notification) => reminderIdOf(notification) === reminder.id,
    );
    if (existing) {
      await LocalNotifications.cancel({
        notifications: [{ id: existing.id }],
      });
    }

    const occupiedIds = new Set(
      pending.notifications
        .filter((notification) => notification.id !== existing?.id)
        .map((notification) => notification.id),
    );
    const id = existing?.id ?? notificationId(reminder.id, occupiedIds);
    const result = await LocalNotifications.schedule({
      notifications: [this.toNotification(reminder, id)],
    });
    this.precisionWarning.set(Boolean(result.warning));
    return true;
  }

  async reconcile(reminders: readonly Reminder[]): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== "granted") return;
    const exact = await this.exactAllowed();
    this.precisionWarning.set(!exact);

    const pending = await LocalNotifications.getPending();
    const now = Date.now();
    const desired = reminders
      .filter(
        (reminder) =>
          reminder.status === "pending" && Date.parse(reminder.remind_at) > now,
      )
      .sort(
        (left, right) =>
          Date.parse(left.remind_at) - Date.parse(right.remind_at),
      )
      .slice(0, MAX_SCHEDULED_REMINDERS);
    const desiredById = new Map(
      desired.map((reminder) => [reminder.id, reminder]),
    );
    const owned = pending.notifications.filter(isOwnedReminderNotification);
    const cancelIds = owned
      .filter((notification) => !desiredById.has(reminderIdOf(notification)!))
      .map((notification) => ({ id: notification.id }));
    if (cancelIds.length > 0) {
      await LocalNotifications.cancel({ notifications: cancelIds });
    }

    const occupiedIds = new Set(
      pending.notifications
        .filter((notification) => !isOwnedReminderNotification(notification))
        .map((notification) => notification.id),
    );
    for (const notification of owned) {
      if (desiredById.has(reminderIdOf(notification)!)) {
        occupiedIds.add(notification.id);
      }
    }

    const toSchedule: LocalNotificationSchema[] = [];
    for (const reminder of desired) {
      const existing = owned.find(
        (notification) => reminderIdOf(notification) === reminder.id,
      );
      if (
        existing &&
        scheduledAt(existing) === Date.parse(reminder.remind_at) &&
        (existing.extra as { exact?: boolean } | undefined)?.exact === exact
      ) {
        continue;
      }
      if (existing) {
        await LocalNotifications.cancel({
          notifications: [{ id: existing.id }],
        });
        occupiedIds.delete(existing.id);
      }
      const id = existing?.id ?? notificationId(reminder.id, occupiedIds);
      occupiedIds.add(id);
      toSchedule.push(this.toNotification(reminder, id, exact));
    }
    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({ notifications: toSchedule });
    }
  }

  async cancel(reminderId: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const pending = await LocalNotifications.getPending();
    const notifications = pending.notifications
      .filter((notification) => reminderIdOf(notification) === reminderId)
      .map((notification) => ({ id: notification.id }));
    if (notifications.length > 0) {
      await LocalNotifications.cancel({ notifications });
    }
  }

  async clearOwned(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const pending = await LocalNotifications.getPending();
    const notifications = pending.notifications
      .filter(isOwnedReminderNotification)
      .map((notification) => ({ id: notification.id }));
    if (notifications.length > 0) {
      await LocalNotifications.cancel({ notifications });
    }
  }

  private async requestPermissionIfNeeded(): Promise<string> {
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== "granted") {
      permission = await LocalNotifications.requestPermissions();
    }
    return permission.display;
  }

  private toNotification(
    reminder: Reminder,
    id: number,
    exact = true,
  ): LocalNotificationSchema {
    return {
      id,
      title: "เตือนจากผู้ช่วย",
      body: "มีการเตือนถึงเวลาแล้ว เปิดแอปเพื่อดูรายละเอียด",
      schedule: { at: new Date(reminder.remind_at), allowWhileIdle: true },
      isExactNotification: exact,
      extra: { kind: NOTIFICATION_KIND, reminderId: reminder.id, exact },
    };
  }
}

function isOwnedReminderNotification(
  notification: LocalNotificationSchema,
): boolean {
  const extra: unknown = notification.extra;
  return (
    extra !== null &&
    typeof extra === "object" &&
    "kind" in extra &&
    extra.kind === NOTIFICATION_KIND &&
    "reminderId" in extra &&
    typeof extra.reminderId === "string"
  );
}

function reminderIdOf(notification: LocalNotificationSchema): string | null {
  return isOwnedReminderNotification(notification)
    ? (notification.extra as { reminderId: string }).reminderId
    : null;
}

function scheduledAt(notification: LocalNotificationSchema): number | null {
  const value: unknown = notification.schedule?.at;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return Date.parse(value);
  return null;
}

function notificationId(reminderId: string, occupiedIds: Set<number>): number {
  let value = 0x811c9dc5;
  for (const character of reminderId) {
    value ^= character.charCodeAt(0);
    value = Math.imul(value, 0x01000193);
  }
  let id = (value >>> 0) & 0x7fffffff;
  if (id === 0) id = 1;
  while (occupiedIds.has(id)) {
    id = id === 0x7fffffff ? 1 : id + 1;
  }
  occupiedIds.add(id);
  return id;
}
