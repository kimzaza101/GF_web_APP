export function assertValidTimeZone(value: string): void {
  if (typeof value !== "string" || !value.trim() || value.length > 64) {
    throw new Error("INVALID_TIMEZONE");
  }

  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format(0);
  } catch {
    throw new Error("INVALID_TIMEZONE");
  }
}

export function assertValidLocale(value: string): void {
  if (typeof value !== "string" || !value.trim() || value.length > 64) {
    throw new Error("INVALID_LOCALE");
  }

  try {
    if (Intl.getCanonicalLocales(value).length !== 1) {
      throw new Error("INVALID_LOCALE");
    }
  } catch {
    throw new Error("INVALID_LOCALE");
  }
}

export function assertValidTimeSettings(
  timezone: string,
  locale: string,
): void {
  assertValidTimeZone(timezone);
  assertValidLocale(locale);
}
