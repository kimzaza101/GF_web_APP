/**
 * Deep Planner
 *
 * Converts a bounded model plan into validated proposals only. It never calls
 * SystemPort or executes a tool. The signed grant's toolBudget and exact
 * tool/scope lists are authoritative under R4-IPC v0.2.
 */

import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { validateToolReceipt, ValidationError } from "./contracts.mjs";

const MAX_PLAN_STEPS = 20;
const MAX_ARGUMENT_BYTES = 8192;
const MAX_REPLAN_RECEIPT_BYTES = 8 * 1024;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (!isPlainObject(value)) return JSON.stringify(value);
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    .join(",")}}`;
}

export class DeepPlanner {
  constructor(modelProvider, options = {}) {
    this.modelProvider = modelProvider;
    this.ajv = options.ajv || new Ajv({ allErrors: true, strict: true });
    if (!options.ajv) addFormats(this.ajv);
    this.maxSteps = options.maxSteps ?? MAX_PLAN_STEPS;

    if (!modelProvider || typeof modelProvider.planSteps !== "function") {
      throw new TypeError("DeepPlanner requires modelProvider.planSteps.");
    }
    if (
      !Number.isSafeInteger(this.maxSteps) ||
      this.maxSteps < 1 ||
      this.maxSteps > MAX_PLAN_STEPS
    ) {
      throw new TypeError(
        `DeepPlanner maxSteps must be between 1 and ${MAX_PLAN_STEPS}.`,
      );
    }
  }

  async propose({
    coreInput,
    grant,
    signal = null,
    maxProposals = this.maxSteps,
    remainingToolBudget = null,
    previousReceipts = [],
    excludedCalls = [],
    replan = false,
  } = {}) {
    if (!coreInput?.input || typeof coreInput.input.text !== "string") {
      throw new ValidationError(
        "INVALID_ARGUMENTS",
        "DeepPlanner requires a normalized CoreInput.",
      );
    }
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Deep planning cancelled.");
    }

    const budget = grant?.toolBudget;
    if (!Number.isSafeInteger(budget) || budget < 1) {
      return [];
    }
    if (
      !Number.isSafeInteger(maxProposals) ||
      maxProposals < 1 ||
      maxProposals > this.maxSteps
    ) {
      throw new ValidationError(
        "INVALID_ARGUMENTS",
        "Deep plan proposal limit is invalid.",
      );
    }
    const effectiveRemainingBudget = remainingToolBudget ?? budget;
    if (
      !Number.isSafeInteger(effectiveRemainingBudget) ||
      effectiveRemainingBudget < 1 ||
      effectiveRemainingBudget > budget
    ) {
      throw new ValidationError(
        "TOOL_NOT_ALLOWED",
        "Deep plan remaining budget must fit within the signed toolBudget.",
      );
    }
    const boundedBudget = Math.min(
      effectiveRemainingBudget,
      this.maxSteps,
      maxProposals,
    );
    const definitions = (coreInput.allowedTools || []).filter(
      (definition) =>
        typeof definition.executorKey === "string" &&
        typeof definition.publicName === "string" &&
        typeof definition.schemaVersion === "string" &&
        isPlainObject(definition.argumentsSchema) &&
        grant.tools?.includes(definition.executorKey) &&
        grant.serviceScopes?.includes(definition.executorKey),
    );
    if (definitions.length === 0) return [];
    if (definitions.length > 50) {
      throw new ValidationError(
        "CONTEXT_LIMIT",
        "Deep plan tool registry exceeds 50 definitions.",
      );
    }

    const publicNames = definitions.map((definition) => definition.publicName);
    const executorKeys = definitions.map(
      (definition) => definition.executorKey,
    );
    if (
      new Set(publicNames).size !== publicNames.length ||
      new Set(executorKeys).size !== executorKeys.length
    ) {
      throw new ValidationError(
        "CONTRACT_MISMATCH",
        "Deep plan tool registry contains duplicate names or executor keys.",
      );
    }

    const validators = new Map();
    for (const definition of definitions) {
      try {
        validators.set(
          definition.executorKey,
          this.ajv.compile(definition.argumentsSchema),
        );
      } catch (error) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          `Invalid arguments schema for ${definition.executorKey}: ${error.message}`,
        );
      }
    }

    const definitionsByName = new Map(
      definitions.map((definition) => [definition.publicName, definition]),
    );
    if (
      !Array.isArray(previousReceipts) ||
      previousReceipts.length > this.maxSteps
    ) {
      throw new ValidationError(
        "CONTEXT_LIMIT",
        `Deep replan receipt history exceeds ${this.maxSteps} entries.`,
      );
    }
    const signedExecutorKeys = new Set(
      (grant.tools || []).filter((executorKey) =>
        grant.serviceScopes?.includes(executorKey),
      ),
    );
    const plannerReceipts = previousReceipts.map((receipt) => {
      validateToolReceipt(receipt);
      if (
        receipt.runId !== coreInput.runId ||
        receipt.status !== "succeeded" ||
        !signedExecutorKeys.has(receipt.executorKey)
      ) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "Deep replan receipts must be successful System receipts from this run and tool registry.",
        );
      }
      return {
        executorKey: receipt.executorKey,
        status: receipt.status,
        effect: receipt.effect,
        data: receipt.data,
      };
    });
    if (
      Buffer.byteLength(JSON.stringify(plannerReceipts), "utf8") >
      MAX_REPLAN_RECEIPT_BYTES
    ) {
      throw new ValidationError(
        "CONTEXT_LIMIT",
        `Deep replan receipts exceed the ${MAX_REPLAN_RECEIPT_BYTES}-byte context limit.`,
      );
    }

    if (!Array.isArray(excludedCalls) || excludedCalls.length > this.maxSteps) {
      throw new ValidationError(
        "CONTEXT_LIMIT",
        `Deep replan call history exceeds ${this.maxSteps} entries.`,
      );
    }
    const usedCalls = new Set();
    for (const call of excludedCalls) {
      if (
        !isPlainObject(call) ||
        !signedExecutorKeys.has(call.executorKey) ||
        !isPlainObject(call.arguments) ||
        Buffer.byteLength(JSON.stringify(call.arguments), "utf8") >
          MAX_ARGUMENT_BYTES
      ) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "Deep replan call history contains an invalid completed call.",
        );
      }
      usedCalls.add(`${call.executorKey}:${stableJson(call.arguments)}`);
    }

    // Only successful, same-run System receipts reach the model. IDs and grant
    // metadata are omitted; receipt data remains untrusted planning context.
    const plannedSteps = await this.modelProvider.planSteps({
      message: coreInput.input.text,
      allowedTools: definitions,
      toolBudget: boundedBudget,
      remainingToolBudget: effectiveRemainingBudget,
      stepOrdinal: plannerReceipts.length + 1,
      previousReceipts: plannerReceipts,
      replan,
      signal,
    });
    if (plannedSteps === null || plannedSteps === undefined) return [];
    if (!Array.isArray(plannedSteps) || plannedSteps.length > boundedBudget) {
      throw new ValidationError(
        "TOOL_NOT_ALLOWED",
        "Deep plan must be an array within the signed toolBudget.",
      );
    }

    const proposals = [];

    for (const step of plannedSteps) {
      if (!isPlainObject(step)) {
        throw new ValidationError(
          "INVALID_ARGUMENTS",
          "Each planned step must be an object.",
        );
      }
      const allowedKeys = new Set(["publicName", "executorKey", "arguments"]);
      if (Object.keys(step).some((key) => !allowedKeys.has(key))) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "Deep plan step contains unknown fields.",
        );
      }

      const definition = definitionsByName.get(step.publicName);
      if (!definition || step.executorKey !== definition.executorKey) {
        throw new ValidationError(
          "TOOL_NOT_ALLOWED",
          `Deep plan selected an unauthorized tool: ${step.executorKey || step.publicName}`,
        );
      }
      if (!isPlainObject(step.arguments)) {
        throw new ValidationError(
          "INVALID_ARGUMENTS",
          "Tool arguments must be an object.",
        );
      }
      if (
        Buffer.byteLength(JSON.stringify(step.arguments), "utf8") >
        MAX_ARGUMENT_BYTES
      ) {
        throw new ValidationError(
          "CONTEXT_LIMIT",
          "Tool arguments exceed the 8192-byte limit.",
        );
      }

      const validateArguments = validators.get(definition.executorKey);
      if (!validateArguments(step.arguments)) {
        const reason =
          validateArguments.errors?.[0]?.message || "schema validation failed";
        throw new ValidationError(
          "INVALID_ARGUMENTS",
          `Arguments for ${definition.executorKey} were rejected: ${reason}`,
        );
      }

      const callKey = `${definition.executorKey}:${stableJson(step.arguments)}`;
      if (usedCalls.has(callKey)) continue;
      usedCalls.add(callKey);

      proposals.push({
        runId: coreInput.runId,
        epoch: coreInput.epoch,
        stepId: crypto.randomUUID(),
        executorKey: definition.executorKey,
        schemaVersion: definition.schemaVersion,
        arguments: step.arguments,
      });
    }

    return proposals;
  }

  async proposeNext({
    coreInput,
    grant,
    remainingToolBudget,
    previousReceipts = [],
    excludedCalls = [],
    signal = null,
  } = {}) {
    if (!Number.isSafeInteger(remainingToolBudget) || remainingToolBudget < 1) {
      return [];
    }
    return this.propose({
      coreInput,
      grant,
      signal,
      maxProposals: 1,
      remainingToolBudget,
      previousReceipts,
      excludedCalls,
      replan: true,
    });
  }
}
