/**
 * R4-IPC v0.1 Logical Contracts & Validators
 * Phase C0 Draft
 *
 * Implements structural validation for shared contract R4-IPC v0.1:
 * CoreInput, ToolDefinition, ToolProposal, ToolReceipt, CoreEvent, RunGrant.
 */

export const CONTRACT_VERSION = "r4-ipc/0.1";

export const ERROR_CODES = [
  "UNAUTHORIZED",
  "DEVICE_REVOKED",
  "RUN_EXPIRED",
  "RUN_CANCELLED",
  "CONTRACT_MISMATCH",
  "TOOL_NOT_ALLOWED",
  "INVALID_ARGUMENTS",
  "VERSION_CONFLICT",
  "CONFIRMATION_REQUIRED",
  "MODEL_UNAVAILABLE",
  "CONTEXT_LIMIT",
  "AUDIO_UNAVAILABLE",
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export function isUuid(val) {
  return typeof val === "string" && UUID_REGEX.test(val);
}

export function isUtcTimestamp(val) {
  return typeof val === "string" && UTC_TIMESTAMP_REGEX.test(val);
}

export function validateCoreInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError("CONTRACT_MISMATCH", "CoreInput must be an object.");
  }

  if (input.contractVersion !== CONTRACT_VERSION) {
    throw new ValidationError("CONTRACT_MISMATCH", `Unsupported contractVersion: ${input.contractVersion}`);
  }

  for (const field of ["runId", "requestId", "conversationId", "messageId", "grantId"]) {
    if (!isUuid(input[field])) {
      throw new ValidationError("INVALID_ARGUMENTS", `Field '${field}' must be a valid UUID.`);
    }
  }

  if (typeof input.epoch !== "number" || !Number.isInteger(input.epoch) || input.epoch < 1) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'epoch' must be an integer >= 1.");
  }

  if (!input.principal || typeof input.principal !== "object") {
    throw new ValidationError("UNAUTHORIZED", "Missing principal object.");
  }
  if (!isUuid(input.principal.ownerId) || !isUuid(input.principal.deviceId)) {
    throw new ValidationError("UNAUTHORIZED", "Principal must contain valid ownerId and deviceId UUIDs.");
  }

  if (!input.input || typeof input.input !== "object") {
    throw new ValidationError("INVALID_ARGUMENTS", "Missing input payload object.");
  }
  if (typeof input.input.text !== "string") {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'input.text' must be a string.");
  }
  const byteLength = Buffer.byteLength(input.input.text, "utf8");
  if (byteLength > 8192) {
    throw new ValidationError("CONTEXT_LIMIT", `input.text exceeds 8192 bytes limit (${byteLength} bytes).`);
  }

  if (input.input.source !== "text" && input.input.source !== "voice") {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'input.source' must be 'text' or 'voice'.");
  }
  if (input.input.source === "voice" && !isUuid(input.input.audioObjectId)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Voice input requires a valid audioObjectId UUID.");
  }
  if (input.input.source === "text" && input.input.audioObjectId !== undefined) {
    throw new ValidationError("INVALID_ARGUMENTS", "Text input must not have audioObjectId.");
  }

  if (!isUtcTimestamp(input.referenceNow)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'referenceNow' must be RFC3339 UTC ending in 'Z'.");
  }
  if (!isUtcTimestamp(input.deadlineAt)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'deadlineAt' must be RFC3339 UTC ending in 'Z'.");
  }
  if (Date.parse(input.deadlineAt) <= Date.parse(input.referenceNow)) {
    throw new ValidationError("RUN_EXPIRED", "deadlineAt must be strictly later than referenceNow.");
  }

  if (typeof input.timezone !== "string" || !input.timezone.trim()) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'timezone' must be a non-empty string.");
  }
  if (typeof input.locale !== "string" || !input.locale.trim()) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'locale' must be a non-empty string.");
  }

  if (!Array.isArray(input.allowedTools)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'allowedTools' must be an array.");
  }
  if (input.allowedTools.length > 1) {
    throw new ValidationError("INVALID_ARGUMENTS", "allowedTools can contain at most 1 tool in Rev4 first slice.");
  }
  for (const tool of input.allowedTools) {
    if (tool.publicName !== "get_today_agenda" || tool.executorKey !== "agenda.today.read" || tool.effect !== "read") {
      throw new ValidationError("TOOL_NOT_ALLOWED", `Tool '${tool.executorKey || tool.publicName}' is not allowed in v0.1.`);
    }
  }

  if (!Array.isArray(input.history)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'history' must be an array.");
  }
  if (input.history.length > 20) {
    throw new ValidationError("CONTEXT_LIMIT", "History exceeds max 20 messages limit.");
  }

  if (typeof input.personaKey !== "string" || !input.personaKey.trim()) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'personaKey' must be a non-empty string.");
  }

  return true;
}

export function validateClientRunRequest(req) {
  if (!req || typeof req !== "object" || Array.isArray(req)) {
    throw new ValidationError("CONTRACT_MISMATCH", "ClientRunRequest must be an object.");
  }
  // Client must never supply principal, even though every derived field is also rejected below.
  if ("principal" in req) {
    throw new ValidationError("UNAUTHORIZED", "Client must not supply principal identity.");
  }
  const allowedRequestKeys = new Set(["contractVersion", "idempotencyKey", "conversationId", "input"]);
  if (Object.keys(req).some((key) => !allowedRequestKeys.has(key))) {
    throw new ValidationError("CONTRACT_MISMATCH", "ClientRunRequest contains unknown fields.");
  }
  if (req.contractVersion !== CONTRACT_VERSION) {
    throw new ValidationError("CONTRACT_MISMATCH", `Unsupported contractVersion: ${req.contractVersion}`);
  }
  if (!isUuid(req.idempotencyKey)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'idempotencyKey' must be a valid UUID mapped from the Idempotency-Key header.");
  }
  if (!isUuid(req.conversationId)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Field 'conversationId' must be a valid UUID.");
  }
  if (!req.input || typeof req.input !== "object" || Array.isArray(req.input)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Missing input payload object.");
  }
  const allowedInputKeys = new Set(["text", "source", "audioObjectId"]);
  if (Object.keys(req.input).some((key) => !allowedInputKeys.has(key))) {
    throw new ValidationError("CONTRACT_MISMATCH", "Client input contains unknown fields.");
  }
  if (typeof req.input.text !== "string" || Buffer.byteLength(req.input.text, "utf8") > 8192) {
    throw new ValidationError("CONTEXT_LIMIT", "Client input text must be a string no larger than 8192 UTF-8 bytes.");
  }
  if (req.input.source !== "text" && req.input.source !== "voice") {
    throw new ValidationError("INVALID_ARGUMENTS", "Client input source must be 'text' or 'voice'.");
  }
  if (req.input.source === "voice" && !isUuid(req.input.audioObjectId)) {
    throw new ValidationError("INVALID_ARGUMENTS", "Voice input requires a valid audioObjectId UUID.");
  }
  if (req.input.source === "text" && req.input.audioObjectId !== undefined) {
    throw new ValidationError("INVALID_ARGUMENTS", "Text input must not include audioObjectId.");
  }
  return true;
}

export function validateRunGrant(grant, coreInput) {
  if (!grant || typeof grant !== "object") {
    throw new ValidationError("UNAUTHORIZED", "Missing RunGrant object.");
  }
  if (grant.issuer !== "rev4-system" || grant.audience !== "rev4-ai-core") {
    throw new ValidationError("UNAUTHORIZED", "Invalid grant issuer or audience.");
  }
  if (grant.runId !== coreInput.runId || grant.requestId !== coreInput.requestId) {
    throw new ValidationError("UNAUTHORIZED", "Grant runId or requestId mismatch with CoreInput.");
  }
  if (grant.ownerId !== coreInput.principal.ownerId || grant.deviceId !== coreInput.principal.deviceId) {
    throw new ValidationError("UNAUTHORIZED", "Grant ownerId or deviceId mismatch with CoreInput principal.");
  }
  if (grant.epoch !== coreInput.epoch) {
    throw new ValidationError("UNAUTHORIZED", "Grant epoch mismatch.");
  }

  if (!isUtcTimestamp(grant.issuedAt) || !isUtcTimestamp(grant.expiresAt)) {
    throw new ValidationError("UNAUTHORIZED", "Grant timestamps must be RFC3339 UTC.");
  }

  const nowMs = Date.parse(coreInput.referenceNow);
  const expiresMs = Date.parse(grant.expiresAt);
  if (expiresMs <= nowMs) {
    throw new ValidationError("RUN_EXPIRED", "RunGrant has expired before referenceNow.");
  }

  if (!isUuid(grant.jti) || typeof grant.keyId !== "string" || typeof grant.signature !== "string") {
    throw new ValidationError("UNAUTHORIZED", "Grant missing jti, keyId, or signature.");
  }

  return true;
}

export function validateToolProposal(proposal) {
  if (!proposal || typeof proposal !== "object") {
    throw new ValidationError("INVALID_ARGUMENTS", "ToolProposal must be an object.");
  }
  if (!isUuid(proposal.runId) || !isUuid(proposal.stepId)) {
    throw new ValidationError("INVALID_ARGUMENTS", "ToolProposal requires valid runId and stepId.");
  }
  if (typeof proposal.epoch !== "number" || proposal.epoch < 1) {
    throw new ValidationError("INVALID_ARGUMENTS", "ToolProposal epoch must be integer >= 1.");
  }
  if (proposal.executorKey !== "agenda.today.read") {
    throw new ValidationError("TOOL_NOT_ALLOWED", `Unsupported executorKey: ${proposal.executorKey}`);
  }
  if (proposal.schemaVersion !== "1") {
    throw new ValidationError("CONTRACT_MISMATCH", `Unsupported schemaVersion: ${proposal.schemaVersion}`);
  }
  if (!proposal.arguments || typeof proposal.arguments !== "object" || Object.keys(proposal.arguments).length > 0) {
    throw new ValidationError("INVALID_ARGUMENTS", "agenda.today.read arguments must be empty object {}.");
  }
  return true;
}

export function validateToolReceipt(receipt) {
  if (!receipt || typeof receipt !== "object") {
    throw new ValidationError("INVALID_ARGUMENTS", "ToolReceipt must be an object.");
  }
  if (!isUuid(receipt.runId) || !isUuid(receipt.stepId) || !isUuid(receipt.receiptId)) {
    throw new ValidationError("INVALID_ARGUMENTS", "ToolReceipt requires valid UUIDs for runId, stepId, receiptId.");
  }
  if (!["succeeded", "rejected", "failed", "awaiting_confirmation"].includes(receipt.status)) {
    throw new ValidationError("INVALID_ARGUMENTS", `Invalid receipt status: ${receipt.status}`);
  }
  if (receipt.effect !== "read" && receipt.effect !== "write") {
    throw new ValidationError("INVALID_ARGUMENTS", `Invalid receipt effect: ${receipt.effect}`);
  }
  if (receipt.status === "succeeded") {
    if (!receipt.data || typeof receipt.data !== "object") {
      throw new ValidationError("CONTRACT_MISMATCH", "Successful receipt must contain data object.");
    }
    if (receipt.errorCode) {
      throw new ValidationError("CONTRACT_MISMATCH", "Successful receipt must not contain errorCode.");
    }
  } else {
    if (!receipt.errorCode || !ERROR_CODES.includes(receipt.errorCode)) {
      throw new ValidationError("CONTRACT_MISMATCH", `Failed/rejected receipt requires valid errorCode: ${receipt.errorCode}`);
    }
  }
  return true;
}

export function validateCoreEvent(event) {
  if (!event || typeof event !== "object") {
    throw new ValidationError("CONTRACT_MISMATCH", "CoreEvent must be an object.");
  }
  if (event.contractVersion !== CONTRACT_VERSION) {
    throw new ValidationError("CONTRACT_MISMATCH", `Event contractVersion must be ${CONTRACT_VERSION}`);
  }
  if (!isUuid(event.runId)) {
    throw new ValidationError("CONTRACT_MISMATCH", "Event runId must be a valid UUID.");
  }
  if (typeof event.epoch !== "number" || event.epoch < 1) {
    throw new ValidationError("CONTRACT_MISMATCH", "Event epoch must be integer >= 1.");
  }
  if (typeof event.seq !== "number" || event.seq < 1) {
    throw new ValidationError("CONTRACT_MISMATCH", "Event seq must be integer >= 1.");
  }

  const validTypes = [
    "run.state",
    "text.delta",
    "text.final",
    "tool.proposal",
    "behavior.intent",
    "audio.chunk",
    "memory.candidate",
    "run.error",
  ];
  if (!validTypes.includes(event.type)) {
    throw new ValidationError("CONTRACT_MISMATCH", `Unknown event type: ${event.type}`);
  }

  if (!event.data || typeof event.data !== "object") {
    throw new ValidationError("CONTRACT_MISMATCH", "Event data must be an object.");
  }

  return true;
}

export class ValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ValidationError";
    this.code = code;
  }
}
