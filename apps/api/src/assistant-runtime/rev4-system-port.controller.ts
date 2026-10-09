import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  Rev4ExecuteToolRequestSchema,
  Rev4ToolReceiptSchema,
  type Rev4AgendaTodayData,
  type Rev4ToolReceipt,
} from "@secretary/contracts";
import type { AgendaTodayResult } from "../local-data/agenda-executor.js";
import { AgendaExecutor } from "../local-data/agenda-executor.js";
import { ProfilesRepository } from "../local-data/profiles.repository.js";
import { Rev4GrantExecutionRepository } from "./rev4-grant-execution.repository.js";
import {
  Rev4GrantKeyConfigurationError,
  verifyRev4RunGrantSignature,
} from "./rev4-grant-signature.js";
import { Rev4SystemPortGuard } from "./rev4-system-port.guard.js";

const MAX_TOOL_RECEIPT_BYTES = 16 * 1024;
const MAX_GRANT_LIFETIME_MS = 10 * 60 * 1000;
const GRANT_CLOCK_SKEW_MS = 30 * 1000;

function formatLocalDateTime(value: string, timezone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new BadRequestException("Agenda contains an invalid timestamp.");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  const zone = values["timeZoneName"];
  const offset =
    zone === "GMT" || zone === "UTC"
      ? "+00:00"
      : /^(?:GMT|UTC)([+-]\d{2}:\d{2})$/.exec(zone || "")?.[1];

  if (!offset) {
    throw new BadRequestException("Agenda timezone offset is unsupported.");
  }

  return (
    String(values["year"]).padStart(4, "0") +
    "-" +
    values["month"] +
    "-" +
    values["day"] +
    "T" +
    values["hour"] +
    ":" +
    values["minute"] +
    ":" +
    values["second"] +
    offset
  );
}

function mapAgendaData(
  result: AgendaTodayResult,
  runId: string,
  stepId: string,
  receiptId: string,
): Rev4AgendaTodayData {
  const candidates = {
    tasks: result.tasks.map((task) => ({
      title: task.title,
      status: task.status,
      priority: task.priority,
      due_date: task.due_date,
      due_at_local: task.due_at
        ? formatLocalDateTime(task.due_at, result.timezone)
        : null,
    })),
    events: result.events.map((event) => ({
      title: event.title,
      start_at_local: formatLocalDateTime(event.start_at, result.timezone),
      end_at_local: event.end_at
        ? formatLocalDateTime(event.end_at, result.timezone)
        : null,
    })),
  };
  const selected: Pick<Rev4AgendaTodayData, "tasks" | "events"> = {
    tasks: [],
    events: [],
  };
  let taskIndex = 0;
  let eventIndex = 0;
  let taskBlocked = false;
  let eventBlocked = false;
  let nextKind: "tasks" | "events" = "tasks";

  const makeReceipt = (data: Rev4AgendaTodayData): Rev4ToolReceipt =>
    Rev4ToolReceiptSchema.parse({
      runId,
      stepId,
      receiptId,
      status: "succeeded",
      effect: "read",
      data,
    });

  while (true) {
    const canTakeTask = !taskBlocked && taskIndex < candidates.tasks.length;
    const canTakeEvent = !eventBlocked && eventIndex < candidates.events.length;
    if (!canTakeTask && !canTakeEvent) break;

    let kind: "tasks" | "events" = nextKind;
    if (kind === "tasks" ? !canTakeTask : !canTakeEvent) {
      kind = kind === "tasks" ? "events" : "tasks";
    }
    nextKind = kind === "tasks" ? "events" : "tasks";

    if (kind === "tasks") {
      selected.tasks.push(candidates.tasks[taskIndex]);
    } else {
      selected.events.push(candidates.events[eventIndex]);
    }

    const probeData: Rev4AgendaTodayData = {
      agenda_date: result.date,
      timezone: result.timezone,
      tasks: selected.tasks,
      events: selected.events,
      truncated: { tasks: true, events: true },
    };
    const probe = Rev4ToolReceiptSchema.safeParse({
      runId,
      stepId,
      receiptId,
      status: "succeeded",
      effect: "read",
      data: probeData,
    });
    if (!probe.success) {
      const lastIndex = selected[kind].length - 1;
      const currentCandidateInvalid = probe.error.issues.some(
        (issue) =>
          issue.path[0] === "data" &&
          issue.path[1] === kind &&
          issue.path[2] === lastIndex,
      );
      if (!currentCandidateInvalid) {
        throw new Error("Rev4 agenda receipt failed contract validation.");
      }
      if (kind === "tasks") {
        selected.tasks.pop();
        taskBlocked = true;
      } else {
        selected.events.pop();
        eventBlocked = true;
      }
      continue;
    }

    const encodedBytes = Buffer.byteLength(JSON.stringify(probe.data), "utf8");
    if (encodedBytes > MAX_TOOL_RECEIPT_BYTES) {
      if (kind === "tasks") {
        selected.tasks.pop();
        taskBlocked = true;
      } else {
        selected.events.pop();
        eventBlocked = true;
      }
      continue;
    }

    if (kind === "tasks") taskIndex += 1;
    else eventIndex += 1;
  }

  const data: Rev4AgendaTodayData = {
    agenda_date: result.date,
    timezone: result.timezone,
    tasks: selected.tasks,
    events: selected.events,
    truncated: {
      tasks:
        result.truncated.tasks ||
        taskBlocked ||
        taskIndex < candidates.tasks.length,
      events:
        result.truncated.events ||
        eventBlocked ||
        eventIndex < candidates.events.length,
    },
  };
  const receipt = makeReceipt(data);
  if (
    Buffer.byteLength(JSON.stringify(receipt), "utf8") > MAX_TOOL_RECEIPT_BYTES
  ) {
    throw new Error("Rev4 agenda receipt exceeded its byte budget.");
  }
  return receipt.data!;
}

@Controller("internal/rev4")
@UseGuards(Rev4SystemPortGuard)
export class Rev4SystemPortController {
  constructor(
    private readonly agendaExecutor: AgendaExecutor,
    @Inject(ProfilesRepository)
    private readonly profilesRepository: ProfilesRepository = new ProfilesRepository(),
    @Inject(Rev4GrantExecutionRepository)
    private readonly grantExecutionRepository: Rev4GrantExecutionRepository = new Rev4GrantExecutionRepository(),
  ) {}

  @Post("execute-tool")
  async executeTool(@Body() body: unknown): Promise<Rev4ToolReceipt> {
    const parsed = Rev4ExecuteToolRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 execute-tool request.");
    }
    const { proposal, grant } = parsed.data;

    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    if (!validSignature) {
      return Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "UNAUTHORIZED",
      });
    }

    if (proposal.runId !== grant.runId || proposal.epoch !== grant.epoch) {
      return Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "UNAUTHORIZED",
      });
    }

    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    const now = Date.now();
    if (
      issuedAt > now + GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_GRANT_LIFETIME_MS
    ) {
      return Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "RUN_EXPIRED",
      });
    }

    if (
      grant.tools.length !== 1 ||
      grant.tools[0] !== "agenda.today.read" ||
      grant.serviceScopes.length !== 1 ||
      grant.serviceScopes[0] !== "agenda.today.read" ||
      proposal.executorKey !== "agenda.today.read"
    ) {
      return Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "TOOL_NOT_ALLOWED",
      });
    }

    const timezone =
      this.profilesRepository.get(grant.ownerId)?.timezone || "Asia/Bangkok";
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          proposal.runId,
          proposal.epoch,
          proposal.stepId,
          proposal.executorKey,
          proposal.schemaVersion,
          proposal.arguments,
          grant.issuer,
          grant.audience,
          grant.runId,
          grant.requestId,
          grant.ownerId,
          grant.deviceId,
          grant.epoch,
          grant.tools,
          grant.serviceScopes,
          grant.issuedAt,
          grant.expiresAt,
          grant.jti,
          grant.keyId,
        ]),
      )
      .digest("hex");
    const execution =
      this.grantExecutionRepository.executeOnce<Rev4ToolReceipt>({
        jti: grant.jti,
        requestHash,
        execute: () => {
          const agendaResult = this.agendaExecutor.executeTodayAgenda({
            ownerId: grant.ownerId,
            referenceNow: grant.issuedAt,
            timezone,
          });
          const receiptId = randomUUID();
          const data = mapAgendaData(
            agendaResult,
            proposal.runId,
            proposal.stepId,
            receiptId,
          );
          return {
            runId: proposal.runId,
            stepId: proposal.stepId,
            receiptId,
            status: "succeeded" as const,
            effect: "read" as const,
            data,
          };
        },
        parseReceipt: (receipt) => Rev4ToolReceiptSchema.parse(receipt),
      });
    if (!execution) {
      return Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        status: "rejected",
        effect: "read",
        errorCode: "UNAUTHORIZED",
      });
    }
    return execution.receipt;
  }
}
