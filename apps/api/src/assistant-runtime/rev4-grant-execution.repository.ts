import { Injectable, Optional } from "@nestjs/common";
import { PostgresDatabase } from "../local-data/postgres-database.js";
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

async function persistBudgetedSteps(
  db: PostgresDatabase,
  args: { jti: string; runId: string; grantHash: string },
  entries: StoredBudgetedStep[],
  rowExists: boolean,
): Promise<void> {
  const receiptJson = JSON.stringify({ version: 3, entries });
  if (rowExists) {
    await db.run(
      "UPDATE rev4_tool_receipts SET receipt_json = ? WHERE jti = ? AND request_hash = ?",
      [receiptJson, args.jti, args.grantHash],
    );
  } else {
    await db.run(
      `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        args.jti,
        args.runId,
        args.grantHash,
        receiptJson,
        new Date().toISOString(),
      ],
    );
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

@Injectable()
export class Rev4GrantExecutionRepository {
  private readonly db: PostgresDatabase;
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

  constructor(@Optional() database?: PostgresDatabase) {
    this.db = database ?? PostgresDatabase.getInstance();
  }

  // Serializes all ledger work for one grant, as SQLite's BEGIN IMMEDIATE did.
  private async lockGrant(jti: string): Promise<void> {
    await this.db.run("SELECT pg_advisory_xact_lock(hashtext(?))", [jti]);
  }

  async executeBudgetedStep<T>(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
    execute: () => T | Promise<T>;
    parseReceipt: (receipt: unknown) => T;
  }): Promise<Rev4GrantExecutionResult<T> | Rev4GrantExecutionRefusal | null> {
    if (
      !Number.isSafeInteger(options.toolBudget) ||
      options.toolBudget < 1 ||
      options.toolBudget > 8
    ) {
      return null;
    }

    return this.db.transaction(async () => {
      await this.lockGrant(options.jti);
      const row = (await this.db.get(
        "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        [options.jti],
      )) as SqliteRow | undefined;
      let entries: StoredBudgetedStep[] = [];

      if (row) {
        if (readRequiredString(row, "request_hash") !== options.grantHash) {
          return { rejected: "grant_mismatch" };
        }
        const parsedEntries = readBudgetedSteps(
          readRequiredString(row, "receipt_json"),
        );
        if (!parsedEntries) {
          return { rejected: "grant_mismatch" };
        }
        entries = parsedEntries;
        const previous = entries.find(
          (entry) => entry.stepId === options.stepId,
        );
        if (previous) {
          if (previous.requestHash !== options.requestHash) {
            return { rejected: "grant_mismatch" };
          }
          if (previous.status === "pending") {
            return { rejected: "in_progress" };
          }
          const receipt = options.parseReceipt(previous.receipt);
          return { receipt, replayed: true };
        }
      }

      if (entries.length >= options.toolBudget) {
        return { rejected: "budget_exceeded" };
      }

      const receipt = options.parseReceipt(await options.execute());
      entries.push({
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "complete",
        receipt,
      });
      await persistBudgetedSteps(this.db, options, entries, Boolean(row));
      return { receipt, replayed: false };
    });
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

    const reservation = await this.reserveAsyncStep(options);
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
        const state = await this.readAsyncStep(options);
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
    if (!(await this.completeAsyncStep(options, receipt))) {
      return { rejected: "grant_mismatch" };
    }
    return { receipt, replayed: false };
  }

  private async reserveAsyncStep(options: {
    jti: string;
    runId: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
    toolBudget: number;
  }): Promise<
    { claimed: true } | { receipt: unknown } | Rev4GrantExecutionRefusal | null
  > {
    return this.db.transaction(async () => {
      await this.lockGrant(options.jti);
      const row = (await this.db.get(
        "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        [options.jti],
      )) as SqliteRow | undefined;
      let entries: StoredBudgetedStep[] = [];
      if (row) {
        if (readRequiredString(row, "request_hash") !== options.grantHash) {
          return { rejected: "grant_mismatch" };
        }
        const parsed = readBudgetedSteps(
          readRequiredString(row, "receipt_json"),
        );
        if (!parsed) {
          return { rejected: "grant_mismatch" };
        }
        entries = parsed;
        const previous = entries.find(
          (entry) => entry.stepId === options.stepId,
        );
        if (previous) {
          if (previous.requestHash !== options.requestHash) {
            return { rejected: "grant_mismatch" };
          }
          return previous.status === "complete"
            ? { receipt: previous.receipt }
            : { rejected: "in_progress" };
        }
      }
      if (entries.length >= options.toolBudget) {
        return { rejected: "budget_exceeded" };
      }
      entries.push({
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "pending",
        claimedAt: new Date().toISOString(),
      });
      await persistBudgetedSteps(this.db, options, entries, Boolean(row));
      return { claimed: true };
    });
  }

  private async readAsyncStep(options: {
    jti: string;
    grantHash: string;
    stepId: string;
    requestHash: string;
  }): Promise<{ receipt: unknown } | Rev4GrantExecutionRefusal | null> {
    const row = (await this.db.get(
      "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
      [options.jti],
    )) as SqliteRow | undefined;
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

  private async completeAsyncStep<T>(
    options: {
      jti: string;
      grantHash: string;
      stepId: string;
      requestHash: string;
    },
    receipt: T,
  ): Promise<boolean> {
    return this.db.transaction(async () => {
      await this.lockGrant(options.jti);
      const row = (await this.db.get(
        "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        [options.jti],
      )) as SqliteRow | undefined;
      if (
        !row ||
        readRequiredString(row, "request_hash") !== options.grantHash
      ) {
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
        return false;
      }
      entries[index] = {
        stepId: options.stepId,
        requestHash: options.requestHash,
        status: "complete",
        receipt,
      };
      await persistBudgetedSteps(
        this.db,
        { ...options, runId: "" },
        entries,
        true,
      );
      return true;
    });
  }

  async executeOnce<T>(options: {
    jti: string;
    runId?: string;
    requestHash: string;
    execute: () => T | Promise<T>;
    parseReceipt: (receipt: unknown) => T;
  }): Promise<Rev4GrantExecutionResult<T> | null> {
    return this.db.transaction(async () => {
      await this.lockGrant(options.jti);
      const row = (await this.db.get(
        "SELECT request_hash, receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        [options.jti],
      )) as SqliteRow | undefined;
      if (row) {
        const sameRequest =
          readRequiredString(row, "request_hash") === options.requestHash;
        if (!sameRequest) {
          return null;
        }
        const serialized = readRequiredString(row, "receipt_json");
        const receipt = options.parseReceipt(JSON.parse(serialized) as unknown);
        return { receipt, replayed: true };
      }

      const receipt = options.parseReceipt(await options.execute());
      await this.db.run(
        `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        [
          options.jti,
          options.runId ?? null,
          options.requestHash,
          JSON.stringify(receipt),
          new Date().toISOString(),
        ],
      );
      return { receipt, replayed: false };
    });
  }
}
