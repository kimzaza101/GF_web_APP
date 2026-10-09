import { Injectable } from "@nestjs/common";
import { LocalDatabase } from "../local-data/database.js";
import {
  readRequiredString,
  type SqliteRow,
} from "../local-data/sqlite-mapping.js";

export interface Rev4GrantExecutionResult<T> {
  receipt: T;
  replayed: boolean;
}

@Injectable()
export class Rev4GrantExecutionRepository {
  private readonly db = LocalDatabase.getInstance().db;

  executeOnce<T>(options: {
    jti: string;
    requestHash: string;
    execute: () => T;
    parseReceipt: (receipt: unknown) => T;
  }): Rev4GrantExecutionResult<T> | null {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        )
        .get(options.jti) as SqliteRow | undefined;
      if (row) {
        const sameRequest =
          readRequiredString(row, "request_hash") === options.requestHash;
        if (!sameRequest) {
          this.db.exec("COMMIT;");
          return null;
        }
        const serialized = readRequiredString(row, "receipt_json");
        const receipt = options.parseReceipt(JSON.parse(serialized) as unknown);
        this.db.exec("COMMIT;");
        return { receipt, replayed: true };
      }

      const receipt = options.parseReceipt(options.execute());
      this.db
        .prepare(
          `INSERT INTO rev4_tool_receipts (jti, request_hash, receipt_json, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(
          options.jti,
          options.requestHash,
          JSON.stringify(receipt),
          new Date().toISOString(),
        );
      this.db.exec("COMMIT;");
      return { receipt, replayed: false };
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }
}
