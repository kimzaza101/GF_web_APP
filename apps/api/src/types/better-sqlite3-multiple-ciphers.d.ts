declare module "better-sqlite3-multiple-ciphers" {
  type SqliteValue = string | number | bigint | Uint8Array | null;
  type SqliteRow = Record<string, unknown>;

  interface SqliteStatement {
    run(...params: SqliteValue[]): {
      changes: number;
      lastInsertRowid: number | bigint;
    };
    get(...params: SqliteValue[]): SqliteRow | undefined;
    all(...params: SqliteValue[]): SqliteRow[];
    iterate(...params: SqliteValue[]): IterableIterator<SqliteRow>;
  }

  namespace BetterSqlite3 {
    interface Database {
      readonly memory: boolean;
      readonly readonly: boolean;
      readonly name: string;
      readonly open: boolean;
      readonly inTransaction: boolean;
      prepare(source: string): SqliteStatement;
      exec(source: string): this;
      key(key: Buffer): number;
      rekey(key: Buffer): number;
      pragma(source: string, options?: { simple?: boolean }): unknown;
      close(): void;
    }
  }

  class BetterSqlite3 implements BetterSqlite3.Database {
    constructor(
      filename: string,
      options?: {
        readonly?: boolean;
        fileMustExist?: boolean;
        timeout?: number;
      },
    );
    readonly memory: boolean;
    readonly readonly: boolean;
    readonly name: string;
    readonly open: boolean;
    readonly inTransaction: boolean;
    prepare(source: string): SqliteStatement;
    exec(source: string): this;
    key(key: Buffer): number;
    rekey(key: Buffer): number;
    pragma(source: string, options?: { simple?: boolean }): unknown;
    close(): void;
  }

  export = BetterSqlite3;
}
