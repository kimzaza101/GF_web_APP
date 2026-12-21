export interface DeviceAllDayItem {
  id: string;
  title: string;
  calendar: string;
  description?: string | null;
  start_date: string;
  end_date: string;
}

function dateKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T00:00:00Z")) &&
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value
  );
}

export function parseDeviceAllDay(value: unknown): DeviceAllDayItem[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("items" in value) ||
    !Array.isArray(value.items) ||
    value.items.length > 1000
  )
    throw new Error("ข้อมูลรายการทั้งวันจากมือถือไม่ถูกต้อง");
  const unique = new Map<string, DeviceAllDayItem>();
  for (const item of value.items) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      !/^\d{1,18}:\d{1,18}(?::-?\d{1,16})?$/.test(item.id) ||
      typeof item.title !== "string" ||
      !item.title.trim() ||
      item.title.length > 200 ||
      typeof item.calendar !== "string" ||
      item.calendar.length > 500 ||
      (item.description != null &&
        (typeof item.description !== "string" ||
          item.description.length > 5000)) ||
      !dateKey(item.start_date) ||
      !dateKey(item.end_date) ||
      item.end_date <= item.start_date
    )
      throw new Error("ข้อมูลรายการทั้งวันจากมือถือไม่ถูกต้อง");
    const key = JSON.stringify([
      item.title.normalize("NFC").trim(),
      item.start_date,
      item.end_date,
      item.description ?? null,
    ]);
    if (!unique.has(key))
      unique.set(key, {
        id: item.id,
        title: item.title,
        calendar: item.calendar,
        ...(item.description == null ? {} : { description: item.description }),
        start_date: item.start_date,
        end_date: item.end_date,
      });
  }
  return [...unique.values()].sort(
    (a, b) =>
      a.start_date.localeCompare(b.start_date) ||
      a.title.localeCompare(b.title, "th"),
  );
}

export function allDayOnDate(item: DeviceAllDayItem, day: string): boolean {
  return item.start_date <= day && day < item.end_date;
}
