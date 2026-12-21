/**
 * Tool Planner
 * Phase C0 Draft
 *
 * Evaluates actionable user requests against System-authorized ToolDefinitions.
 * Enforces:
 * - One call per run budget.
 * - Strict argument schema validation (arguments: {} for agenda.today.read).
 * - Exact model-facing name 'get_today_agenda' mapped to executorKey 'agenda.today.read'.
 * - Core never executes; calls SystemPort.executeTool for authoritative receipts.
 */

import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import {
  REV4_READONLY_CONNECTOR_TOOLS,
  REV4_WRITE_TOOLS,
} from "@secretary/contracts";
import {
  validateToolProposal,
  validateToolReceipt,
  ValidationError,
} from "./contracts.mjs";

const READ_TOOL_EXECUTORS = new Map([
  ["get_calendar_range", "calendar.range.read"],
  ["get_today_agenda", "agenda.today.read"],
  ["get_today_tasks", "tasks.today.read"],
  ["get_today_events", "events.today.read"],
  ...REV4_READONLY_CONNECTOR_TOOLS.map(({ publicName, executorKey }) => [
    publicName,
    executorKey,
  ]),
]);

const WRITE_TOOL_EXECUTORS = new Map(
  REV4_WRITE_TOOLS.map(({ publicName, executorKey }) => [
    publicName,
    executorKey,
  ]),
);

function getAuthorizedTools(coreInput, grant) {
  return (coreInput.allowedTools || []).filter((tool) => {
    const isRead =
      READ_TOOL_EXECUTORS.get(tool.publicName) === tool.executorKey &&
      tool.effect === "read";
    const isWrite =
      WRITE_TOOL_EXECUTORS.get(tool.publicName) === tool.executorKey &&
      tool.effect === "write";
    return (
      (isRead || isWrite) &&
      tool.schemaVersion === "1" &&
      tool.argumentsSchema?.type === "object" &&
      tool.argumentsSchema.additionalProperties === false &&
      grant.tools?.includes(tool.executorKey) &&
      grant.serviceScopes?.includes(tool.executorKey)
    );
  });
}

export class ToolPlanner {
  constructor(modelProvider, systemPort) {
    this.modelProvider = modelProvider;
    this.systemPort = systemPort;
    this.ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(this.ajv);
  }

  async planAndExecute({ coreInput, grant, signal = null, onProposal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Tool planning cancelled.");
    }

    const allowed = getAuthorizedTools(coreInput, grant);
    if (allowed.length === 0) {
      return null;
    }
    if (!Number.isSafeInteger(grant.toolBudget) || grant.toolBudget < 1) {
      throw new ValidationError(
        "TOOL_BUDGET_EXCEEDED",
        "The signed run grant does not authorize a tool call.",
      );
    }

    // Ask model provider if a tool call is needed
    const planned = await this.modelProvider.planTool({
      message: coreInput.input.text,
      allowedTools: allowed,
      signal,
    });

    if (!planned) {
      return null;
    }

    // Validate that model selected only the authorized tool
    const definition = allowed.find(
      (tool) =>
        tool.publicName === planned.publicName &&
        tool.executorKey === planned.executorKey,
    );
    if (!definition) {
      throw new ValidationError(
        "TOOL_NOT_ALLOWED",
        `Model proposed unauthorized tool: ${planned?.executorKey || planned?.publicName}`,
      );
    }

    if (
      !planned.arguments ||
      typeof planned.arguments !== "object" ||
      Array.isArray(planned.arguments)
    ) {
      throw new ValidationError(
        "INVALID_ARGUMENTS",
        `${definition.publicName} arguments must be an object.`,
      );
    }
    this.validateArguments(definition, planned.arguments);

    return this.proposeAndExecute({
      definition,
      arguments: planned.arguments,
      coreInput,
      grant,
      signal,
      onProposal,
    });
  }

  async executeDeterministic({
    action,
    arguments: deterministicArguments = {},
    coreInput,
    grant,
    signal = null,
    onProposal = null,
  }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Tool planning cancelled.");
    }
    if (!Number.isSafeInteger(grant.toolBudget) || grant.toolBudget < 1) {
      throw new ValidationError(
        "TOOL_BUDGET_EXCEEDED",
        "The signed run grant does not authorize a tool call.",
      );
    }

    const definition = getAuthorizedTools(coreInput, grant).find(
      (tool) => tool.executorKey === action,
    );
    if (!definition) {
      throw new ValidationError(
        "TOOL_NOT_ALLOWED",
        `The signed grant does not authorize deterministic action ${action}.`,
      );
    }

    this.validateArguments(definition, deterministicArguments);

    return this.proposeAndExecute({
      definition,
      arguments: deterministicArguments,
      coreInput,
      grant,
      signal,
      onProposal,
    });
  }

  async proposeAndExecute({
    definition,
    arguments: argumentsValue = {},
    coreInput,
    grant,
    signal = null,
    onProposal = null,
  }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Tool execution cancelled.");
    }
    const proposal = {
      runId: coreInput.runId,
      epoch: coreInput.epoch,
      stepId: crypto.randomUUID(),
      executorKey: definition.executorKey,
      schemaVersion: definition.schemaVersion,
      arguments: argumentsValue,
    };
    validateToolProposal(proposal);
    if (onProposal) onProposal(proposal);

    const receipt = await this.systemPort.executeTool(
      proposal,
      grant,
      coreInput,
    );
    validateToolReceipt(receipt);
    if (
      receipt.runId !== proposal.runId ||
      receipt.stepId !== proposal.stepId ||
      receipt.executorKey !== proposal.executorKey
    ) {
      throw new ValidationError(
        "CONTRACT_MISMATCH",
        "System receipt identity does not match the planned step.",
      );
    }

    return { proposal, receipt };
  }

  validateArguments(definition, argumentsValue) {
    let validate;
    try {
      validate = this.ajv.compile(definition.argumentsSchema);
    } catch (error) {
      throw new ValidationError(
        "CONTRACT_MISMATCH",
        `Invalid arguments schema for ${definition.executorKey}: ${error.message}`,
      );
    }
    if (!validate(argumentsValue)) {
      const reason =
        validate.errors?.[0]?.message || "schema validation failed";
      throw new ValidationError(
        "INVALID_ARGUMENTS",
        `Arguments for ${definition.executorKey} were rejected: ${reason}`,
      );
    }
  }
}
