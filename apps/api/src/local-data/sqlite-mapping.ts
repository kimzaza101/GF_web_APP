export type SqliteRow = Record<string, unknown>;
export type SqliteParameter = string | number | null;

export function readRequiredString(row: SqliteRow, column: string): string {
  const value = row[column];
  if (typeof value !== "string") {
    throw new Error(`SQLite row has an invalid '${column}' value.`);
  }
  return value;
}

export function readOptionalString(
  row: SqliteRow,
  column: string,
): string | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new Error(`SQLite row has an invalid '${column}' value.`);
  }
  return value;
}

export function readNumber(row: SqliteRow, column: string): number {
  const value = row[column];
  if (typeof value !== "number" && typeof value !== "bigint") {
    throw new Error(`SQLite row has an invalid '${column}' value.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`SQLite row has an out-of-range '${column}' value.`);
  }
  return parsed;
}

export function readEnum<T extends string>(
  row: SqliteRow,
  column: string,
  allowed: readonly T[],
): T {
  const value = readRequiredString(row, column);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`SQLite row has an unsupported '${column}' value.`);
  }
  return value as T;
}
export type { SqlParameter } from "./postgres-database.js";
