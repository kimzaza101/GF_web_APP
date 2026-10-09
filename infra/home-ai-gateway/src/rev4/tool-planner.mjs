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
import { validateToolProposal, validateToolReceipt, ValidationError } from "./contracts.mjs";

export class ToolPlanner {
  constructor(modelProvider, systemPort) {
    this.modelProvider = modelProvider;
    this.systemPort = systemPort;
  }

  async planAndExecute({ coreInput, grant, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Tool planning cancelled.");
    }

    const allowed = coreInput.allowedTools || [];
    if (allowed.length === 0) {
      return null;
    }

    // Find authorized agenda definition
    const agendaDef = allowed.find(
      (t) => t.publicName === "get_today_agenda" && t.executorKey === "agenda.today.read",
    );
    if (!agendaDef) {
      return null;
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
    if (planned.executorKey !== "agenda.today.read" && planned.publicName !== "get_today_agenda") {
      throw new ValidationError("TOOL_NOT_ALLOWED", `Model proposed unauthorized tool: ${planned.executorKey || planned.publicName}`);
    }

    // Arguments must match schema (empty object {})
    if (planned.arguments && Object.keys(planned.arguments).length > 0) {
      throw new ValidationError("INVALID_ARGUMENTS", "get_today_agenda does not accept parameters.");
    }

    const proposal = {
      runId: coreInput.runId,
      epoch: coreInput.epoch,
      stepId: crypto.randomUUID(),
      executorKey: "agenda.today.read",
      schemaVersion: "1",
      arguments: {},
    };

    validateToolProposal(proposal);

    // Call SystemPort for authoritative receipt
    const receipt = await this.systemPort.executeTool(proposal, grant, coreInput);
    validateToolReceipt(receipt);

    return { proposal, receipt };
  }
}
