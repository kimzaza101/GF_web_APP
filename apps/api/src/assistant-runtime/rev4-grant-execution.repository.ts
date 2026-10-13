import { Inject, Injectable } from "@nestjs/common";
import { LocalDatabase } from "../local-data/database.js";
import {
  readRequiredString,
  type SqliteRow,
} from "../local-data/sqlite-mapping.js";

export interface Rev4GrantExecutionResult<T> {
  receipt: T;
  replayed: boolean;
}

export interface Rev4GrantExecutionRefusal {
  rejected: "grant_mismatch" | "budget_exceeded" | "in_progress";
}

interface StoredBudgetedStep {
  stepId: string;
  requestHash: string;
  status: "pending" | "complete";
  receipt?: unknown;
  claimedAt?: string;
}

function readBudgetedSteps(serialized: string): StoredBudgetedStep[] | null {
  try {
    const state = JSON.parse(serialized) as {
      version?: number;
      entries?: unknown;
    };
    if (
      ![2, 3].includes(state.version ?? -1) ||
      !Array.isArray(state.entries)
    ) {
      return null;
    }
    const entries: StoredBudgetedStep[] = [];
    for (const entry of state.entries) {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.stepId !== "string" ||
        typeof entry.requestHash !== "string"
      ) {
        return null;
      }
      if (state.version === 2) {
        if (!("receipt" in entry)) return null;
        entries.push({
          stepId: entry.stepId,
          requestHash: entry.requestHash,
          status: "complete",
          receipt: entry.receipt,
        });
        continue;
      }
      if (entry.status === "pending") {
        entries.push({
          stepId: entry.stepId,
          requestHash: entry.requestHash,
          status: "pending",
          claimedAt:
            typeof entry.claimedAt === "string" ? entry.claimedAt : undefined,
        });
        continue;
      }
      if (entry.status !== "complete" || !("receipt" in entry)) return null;
      entries.push({
        stepId: entry.stepId,
        requestHash: entry.requestHash,
        status: "complete",
        receipt: entry.receipt,
      });
    }
    return entries;
  } catch {
    return null;
  }
}

function persistBudgetedSteps(
  db: LocalDatabase["db"],
  args: { jti: string; runId: string; grantHash: string },
  entries: StoredBudgetedStep[],
  rowExists: boolean,
): void {
  const receiptJson = JSON.stringify({ version: 3, entries });
  if (rowExists) {
    db.prepare(
      "UPDATE rev4_tool_receipts SET receipt_json = ? WHERE jti = ? AND request_hash = ?",
    ).run(receiptJson, args.jti, args.grantHash);
  } else {
    db.prepare(
      `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      args.jti,
      args.runId,
      args.grantHash,
      receiptJson,
      new Date().toISOString(),
    );
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

@Injectable()
export class Rev4GrantExecutionRepository {
  private readonly db: LocalDatabase["db"];
  private readonly asyncSteps = new Map<
    string,
    {
      grantHash: string;
      requestHash: string;
      promise: Promise<
        Rev4GrantExecutionResult<unknown> | Rev4GrantExecutionRefusal | null
      >;
    }
  >();

  constructor(
    @Inject(LocalDatabase)
    localDatabase: LocalDatabase = LocalDatabase.getInstance(),
  ) {
    this.db = localDatabase.db;
  }

  executeBudgetedStep<T>(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
    execute: () => T;
    parseReceipt: (receipt: unknown) => T;
  }): Rev4GrantExecutionResult<T> | Rev4GrantExecutionRefusal | null {
    if (
      !Number.isSafeInteger(options.toolBudget) ||
      options.toolBudget < 1 ||
      options.toolBudget > 8
    ) {
      return null;
    }

    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        )
        .get(options.jti) as SqliteRow | undefined;
      let entries: StoredBudgetedStep[] = [];

      if (row) {
        if (readRequiredString(row, "request_hash") !== options.grantHash) {
          this.db.exec("COMMIT;");
          return { rejected: "grant_mismatch" };
        }
        const parsedEntries = readBudgetedSteps(
          readRequiredString(row, "receipt_json"),
        );
        if (!parsedEntries) {
          this.db.exec("COMMIT;");
          return { rejected: "grant_mismatch" };
        }
        entries = parsedEntries;
        const previous = entries.find(
          (entry) => entry.stepId === options.stepId,
        );
        if (previous) {
          if (previous.requestHash !== options.requestHash) {
            this.db.exec("COMMIT;");
            return { rejected: "grant_mismatch" };
          }
          if (previous.status === "pending") {
            this.db.exec("COMMIT;");
            return { rejected: "in_progress" };
          }
          const receipt = options.parseReceipt(previous.receipt);
          this.db.exec("COMMIT;");
          return { receipt, replayed: true };
        }
      }

      if (entries.length >= options.toolBudget) {
        this.db.exec("COMMIT;");
        return { rejected: "budget_exceeded" };
      }

      const receipt = options.parseReceipt(options.execute());
      entries.push({
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "complete",
        receipt,
      });
      persistBudgetedSteps(this.db, options, entries, Boolean(row));
      this.db.exec("COMMIT;");
      return { receipt, replayed: false };
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  async executeBudgetedStepAsync<T>(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
    waitTimeoutMs?: number;
    execute: () => Promise<T>;
    parseReceipt: (receipt: unknown) => T;
    onError: (error: unknown) => T;
  }): Promise<Rev4GrantExecutionResult<T> | Rev4GrantExecutionRefusal | null> {
    const key = `${options.jti}:${options.stepId}`;
    const current = this.asyncSteps.get(key);
    if (current) {
      if (
        current.grantHash !== options.grantHash ||
        current.requestHash !== options.requestHash
      ) {
        return { rejected: "grant_mismatch" };
      }
      const previous = await current.promise;
      return previous && "receipt" in previous
        ? { receipt: options.parseReceipt(previous.receipt), replayed: true }
        : previous;
    }

    const promise = this.executeBudgetedStepAsyncExclusive(options);
    this.asyncSteps.set(key, {
      grantHash: options.grantHash,
      requestHash: options.requestHash,
      promise,
    });
    try {
      return await promise;
    } finally {
      if (this.asyncSteps.get(key)?.promise === promise) {
        this.asyncSteps.delete(key);
      }
    }
  }

  private async executeBudgetedStepAsyncExclusive<T>(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
    waitTimeoutMs?: number;
    execute: () => Promise<T>;
    parseReceipt: (receipt: unknown) => T;
    onError: (error: unknown) => T;
  }): Promise<Rev4GrantExecutionResult<T> | Rev4GrantExecutionRefusal | null> {
    if (
      !Number.isSafeInteger(options.toolBudget) ||
      options.toolBudget < 1 ||
      options.toolBudget > 8
    ) {
      return null;
    }

    const reservation = this.reserveAsyncStep(options);
    if (reservation && "receipt" in reservation) {
      return {
        receipt: options.parseReceipt(reservation.receipt),
        replayed: true,
      };
    }
    if (reservation && "rejected" in reservation) {
      if (reservation.rejected !== "in_progress") return reservation;
      const deadline =
        Date.now() + Math.max(0, options.waitTimeoutMs ?? 16_000);
      while (Date.now() < deadline) {
        await wait(25);
        const state = this.readAsyncStep(options);
        if (!state) return null;
        if ("receipt" in state) {
          return {
            receipt: options.parseReceipt(state.receipt),
            replayed: true,
          };
        }
        if ("rejected" in state && state.rejected !== "in_progress") {
          return state;
        }
      }
      return { rejected: "in_progress" };
    }
    if (!reservation) return null;

    let receipt: T;
    try {
      receipt = options.parseReceipt(await options.execute());
    } catch (error) {
      receipt = options.parseReceipt(options.onError(error));
    }
    if (!this.completeAsyncStep(options, receipt)) {
      return { rejected: "grant_mismatch" };
    }
    return { receipt, replayed: false };
  }

  private reserveAsyncStep(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
  }):
    | { claimed: true }
    | { receipt: unknown }
    | Rev4GrantExecutionRefusal
    | null {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        )
        .get(options.jti) as SqliteRow | undefined;
      let entries: StoredBudgetedStep[] = [];
      if (row) {
        if (readRequiredString(row, "request_hash") !== options.grantHash) {
          this.db.exec("COMMIT;");
          return { rejected: "grant_mismatch" };
        }
        const parsed = readBudgetedSteps(
          readRequiredString(row, "receipt_json"),
        );
        if (!parsed) {
          this.db.exec("COMMIT;");
          return { rejected: "grant_mismatch" };
        }
        entries = parsed;
        const previous = entries.find(
          (entry) => entry.stepId === options.stepId,
        );
        if (previous) {
          if (previous.requestHash !== options.requestHash) {
            this.db.exec("COMMIT;");
            return { rejected: "grant_mismatch" };
          }
          this.db.exec("COMMIT;");
          return previous.status === "complete"
            ? { receipt: previous.receipt }
            : { rejected: "in_progress" };
        }
      }
      if (entries.length >= options.toolBudget) {
        this.db.exec("COMMIT;");
        return { rejected: "budget_exceeded" };
      }
      entries.push({
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "pending",
        claimedAt: new Date().toISOString(),
      });
      persistBudgetedSteps(this.db, options, entries, Boolean(row));
      this.db.exec("COMMIT;");
      return { claimed: true };
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  private readAsyncStep(options: {
    jti: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
  }): { receipt: unknown } | Rev4GrantExecutionRefusal | null {
    const row = this.db
      .prepare(
        "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
      )
      .get(options.jti) as SqliteRow | undefined;
    if (!row) return null;
    if (readRequiredString(row, "request_hash") !== options.grantHash) {
      return { rejected: "grant_mismatch" };
    }
    const entries = readBudgetedSteps(readRequiredString(row, "receipt_json"));
    if (!entries) return { rejected: "grant_mismatch" };
    const entry = entries.find((value) => value.stepId === options.stepId);
    if (!entry || entry.requestHash !== options.requestHash) {
      return { rejected: "grant_mismatch" };
    }
    return entry.status === "complete"
      ? { receipt: entry.receipt }
      : { rejected: "in_progress" };
  }

  private completeAsyncStep<T>(
    options: {
      jti: string;
      grantHash: string;
      stepId: string;
      requestHash: string;
    },
    receipt: T,
  ): boolean {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        )
        .get(options.jti) as SqliteRow | undefined;
      if (
        !row ||
        readRequiredString(row, "request_hash") !== options.grantHash
      ) {
        this.db.exec("COMMIT;");
        return false;
      }
      const entries = readBudgetedSteps(
        readRequiredString(row, "receipt_json"),
      );
      const index =
        entries?.findIndex((entry) => entry.stepId === options.stepId) ?? -1;
      if (
        !entries ||
        index < 0 ||
        entries[index].requestHash !== options.requestHash ||
        entries[index].status !== "pending"
      ) {
        this.db.exec("COMMIT;");
        return false;
      }
      entries[index] = {
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "complete",
        receipt,
      };
      persistBudgetedSteps(this.db, { ...options, runId: "" }, entries, true);
      this.db.exec("COMMIT;");
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  executeOnce<T>(options: {
    jti: string;
    runId?: string;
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
          `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          options.jti,
          options.runId ?? null,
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
