import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";

// Keep row values in the shapes the SQLite repositories already read:
// ISO-8601 UTC timestamps, YYYY-MM-DD dates and plain numbers for bigint.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) =>
  new Date(value).toISOString(),
);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export type SqlRow = Record<string, unknown>;
export type SqlParameter = string | number | boolean | null | Buffer | string[];

/** Rewrites `?` placeholders to `$1..$n`, leaving quoted text untouched. */
export function toPgPlaceholders(sql: string): string {
  let index = 0;
  let quote: string | null = null;
  let output = "";
  for (const char of sql) {
    if (quote) {
      if (char === quote) quote = null;
      output += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      output += char;
    } else if (char === "?") {
      index += 1;
      output += `$${index}`;
    } else {
      output += char;
    }
  }
  return output;
}

export class PostgresDatabase {
  private static instance: PostgresDatabase | null = null;
  private readonly pool: pg.Pool;
  private readonly transactionClient = new AsyncLocalStorage<pg.PoolClient>();

  public constructor(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for the System database.");
    }
    this.pool = new pg.Pool({
      connectionString,
      max: Number(process.env.DATABASE_POOL_MAX || 5),
    });
  }

  public static getInstance(): PostgresDatabase {
    PostgresDatabase.instance ??= new PostgresDatabase();
    return PostgresDatabase.instance;
  }

  /** Test hook: replaces the shared instance (pass null to reset). */
  public static setInstance(database: PostgresDatabase | null): void {
    PostgresDatabase.instance = database;
  }

  public async all<T extends SqlRow = SqlRow>(
    sql: string,
    params: SqlParameter[] = [],
  ): Promise<T[]> {
    const executor = this.transactionClient.getStore() ?? this.pool;
    const result = await executor.query(toPgPlaceholders(sql), params);
    return result.rows as T[];
  }

  public async get<T extends SqlRow = SqlRow>(
    sql: string,
    params: SqlParameter[] = [],
  ): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  /** Executes a write and returns the affected row count. */
  public async run(sql: string, params: SqlParameter[] = []): Promise<number> {
    const executor = this.transactionClient.getStore() ?? this.pool;
    const result = await executor.query(toPgPlaceholders(sql), params);
    return result.rowCount ?? 0;
  }

  /**
   * Runs `operation` in one transaction. Calls made inside it (including
   * nested transactions) reuse the same client, like SQLite's nested
   * `db.transaction`, so repository methods compose without passing a handle.
   */
  public async transaction<T>(operation: () => Promise<T>): Promise<T> {
    if (this.transactionClient.getStore()) return operation();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await this.transactionClient.run(client, operation);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }
}
