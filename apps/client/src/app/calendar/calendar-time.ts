export interface CalendarMonth {
  year: number;
  month: number;
}

export interface CalendarDay {
  key: string;
  day: number;
  inMonth: boolean;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();
const dayBoundsCache = new Map<string, { start: number; end: number }>();

export function getMonthAt(instant: Date, timeZone: string): CalendarMonth {
  const parts = zonedParts(instant, timeZone);
  return { year: parts.year, month: parts.month };
}

export function getDateKeyAt(instant: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(instant, timeZone);
  return dateKey(year, month, day);
}

export function buildCalendarGrid(year: number, month: number): CalendarDay[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const mondayOffset = (firstOfMonth.getUTCDay() + 6) % 7;
  const firstCell = new Date(Date.UTC(year, month - 1, 1 - mondayOffset));
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstCell.getTime() + index * 86_400_000);
    return {
      key: dateKey(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      ),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() + 1 === month,
    };
  });
}

export function addDaysToDateKey(value: string, days: number): string {
  const [year, month, day] = parseDateKey(value);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return dateKey(
    result.getUTCFullYear(),
    result.getUTCMonth() + 1,
    result.getUTCDate(),
  );
}

export function monthRange(
  year: number,
  month: number,
  timeZone: string,
): { start_at: string; end_at: string } {
  const grid = buildCalendarGrid(year, month);
  const firstVisibleDay = grid[0]?.key;
  const lastVisibleDay = grid.at(-1)?.key;
  if (!firstVisibleDay || !lastVisibleDay)
    throw new Error("Calendar grid is empty.");
  return {
    start_at: convertZonedDateTime(`${firstVisibleDay}T00:00`, timeZone, false),
    end_at: convertZonedDateTime(
      `${addDaysToDateKey(lastVisibleDay, 1)}T00:00`,
      timeZone,
      false,
    ),
  };
}

export function zonedDateTimeToIso(
  localDateTime: string,
  timeZone: string,
): string {
  return convertZonedDateTime(localDateTime, timeZone, true);
}

function convertZonedDateTime(
  localDateTime: string,
  timeZone: string,
  rejectAmbiguous: boolean,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(
    localDateTime,
  );
  if (!match) throw new Error("Enter a complete date and time.");
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(naiveUtc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    throw new Error("Enter a valid date and time.");
  }

  let candidate = naiveUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actualParts = zonedParts(new Date(candidate), timeZone);
    const actualAsUtc = Date.UTC(
      actualParts.year,
      actualParts.month - 1,
      actualParts.day,
      actualParts.hour,
      actualParts.minute,
    );
    const difference = naiveUtc - actualAsUtc;
    if (difference === 0) {
      if (
        rejectAmbiguous &&
        isAmbiguousLocalTime(
          candidate,
          timeZone,
          year,
          month,
          day,
          hour,
          minute,
        )
      ) {
        throw new Error(
          "That local time occurs twice in the selected timezone. Choose another time.",
        );
      }
      return new Date(candidate).toISOString();
    }
    candidate += difference;
  }
  throw new Error("That local time does not exist in the selected timezone.");
}

export function instantToZonedInput(instant: string, timeZone: string): string {
  const parts = zonedParts(new Date(instant), timeZone);
  return `${dateKey(parts.year, parts.month, parts.day)}T${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function formatInstant(
  instant: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat("th-TH", { ...options, timeZone }).format(
    new Date(instant),
  );
}

export function formatDateKey(value: string): string {
  const [year, month, day] = parseDateKey(value);
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function zonedDayBounds(
  dateKeyValue: string,
  timeZone: string,
): { start: number; end: number } {
  const cacheKey = `${timeZone}:${dateKeyValue}`;
  const cached = dayBoundsCache.get(cacheKey);
  if (cached) return cached;
  const bounds = {
    start: Date.parse(
      convertZonedDateTime(`${dateKeyValue}T00:00`, timeZone, false),
    ),
    end: Date.parse(
      convertZonedDateTime(
        `${addDaysToDateKey(dateKeyValue, 1)}T00:00`,
        timeZone,
        false,
      ),
    ),
  };
  dayBoundsCache.set(cacheKey, bounds);
  if (dayBoundsCache.size > 256) {
    const oldest = dayBoundsCache.keys().next().value;
    if (oldest) dayBoundsCache.delete(oldest);
  }
  return bounds;
}

function zonedParts(
  date: Date,
  timeZone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
  };
}

function isAmbiguousLocalTime(
  instant: number,
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): boolean {
  for (let minutes = 15; minutes <= 180; minutes += 15) {
    for (const direction of [-1, 1]) {
      const alternative = zonedParts(
        new Date(instant + direction * minutes * 60_000),
        timeZone,
      );
      if (
        alternative.year === year &&
        alternative.month === month &&
        alternative.day === day &&
        alternative.hour === hour &&
        alternative.minute === minute
      ) {
        return true;
      }
    }
  }
  return false;
}

function dateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDateKey(value: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) throw new Error("Invalid calendar date.");
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}
