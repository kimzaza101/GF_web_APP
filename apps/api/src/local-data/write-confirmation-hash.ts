import { createHash, timingSafeEqual } from "node:crypto";

const MAX_BINDING_BYTES = 16 * 1024;
const MAX_JSON_DEPTH = 32;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WRITE_TOOLS = new Set([
  "tasks.create",
  "tasks.complete",
  "tasks.update",
  "events.create",
  "events.update",
  "notes.create",
  "notes.update",
]);

export interface WriteConfirmationBinding {
  ownerId: string;
  runId: string;
  toolName: string;
  args: Record<string, unknown>;
  expiresAt: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isPlainDataRecord(value: unknown): value is Record<string, unknown> {
  return (
    isPlainRecord(value) &&
    Reflect.ownKeys(value).every((key) => {
      if (typeof key !== "string") return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true && Object.hasOwn(descriptor, "value")
      );
    })
  );
}

function canonicalJson(
  value: unknown,
  depth = 0,
  active = new Set<object>(),
): string {
  if (depth > MAX_JSON_DEPTH) {
    throw new Error("Invalid write-confirmation binding.");
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new Error("Invalid write-confirmation binding.");
  }
  if (active.has(value)) {
    throw new Error("Invalid write-confirmation binding.");
  }
  active.add(value);
  try {
    if (Array.isArray(value)) {
      const ownKeys = Reflect.ownKeys(value);
      if (
        Object.getPrototypeOf(value) !== Array.prototype ||
        value.length > MAX_BINDING_BYTES ||
        ownKeys.length !== value.length + 1 ||
        ownKeys.some(
          (key) =>
            typeof key === "symbol" ||
            (key !== "length" &&
              (!/^\d+$/u.test(key) || Number(key) >= value.length)),
        )
      ) {
        throw new Error("Invalid write-confirmation binding.");
      }
      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(
          value,
          String(index),
        );
        if (
          descriptor?.enumerable !== true ||
          !Object.hasOwn(descriptor, "value")
        ) {
          throw new Error("Invalid write-confirmation binding.");
        }
        items.push(canonicalJson(descriptor.value, depth + 1, active));
      }
      return `[${items.join(",")}]`;
    }
    if (!isPlainDataRecord(value)) {
      throw new Error("Invalid write-confirmation binding.");
    }
    const entries = Object.keys(value)
      .sort()
      .map((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !Object.hasOwn(descriptor, "value")) {
          throw new Error("Invalid write-confirmation binding.");
        }
        return `${JSON.stringify(key)}:${canonicalJson(descriptor.value, depth + 1, active)}`;
      });
    return `{${entries.join(",")}}`;
  } finally {
    active.delete(value);
  }
}

function canonicalBinding(binding: WriteConfirmationBinding): string {
  if (
    !isPlainDataRecord(binding) ||
    Object.keys(binding).sort().join(",") !==
      "args,expiresAt,ownerId,runId,toolName" ||
    !UUID_PATTERN.test(binding.ownerId) ||
    !UUID_PATTERN.test(binding.runId) ||
    !WRITE_TOOLS.has(binding.toolName) ||
    !isPlainDataRecord(binding.args) ||
    typeof binding.expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(binding.expiresAt) ||
    new Date(binding.expiresAt).toISOString() !== binding.expiresAt
  ) {
    throw new Error("Invalid write-confirmation binding.");
  }

  const canonical = canonicalJson(binding);
  if (Buffer.byteLength(canonical, "utf8") > MAX_BINDING_BYTES) {
    throw new Error("Write-confirmation binding exceeds the size limit.");
  }
  return canonical;
}

/** Computes a stable fingerprint; it is not a credential or user authorization. */
export function computeWriteConfirmationActionHash(
  binding: WriteConfirmationBinding,
): string {
  return createHash("sha256")
    .update(canonicalBinding(binding), "utf8")
    .digest("hex");
}

/** Compares a submitted fingerprint without leaking equality through timing. */
export function verifyWriteConfirmationActionHash(
  binding: WriteConfirmationBinding,
  submittedHash: unknown,
): boolean {
  if (
    typeof submittedHash !== "string" ||
    !/^[0-9a-f]{64}$/iu.test(submittedHash)
  ) {
    return false;
  }
  try {
    const expected = Buffer.from(
      computeWriteConfirmationActionHash(binding),
      "hex",
    );
    const submitted = Buffer.from(submittedHash, "hex");
    return (
      submitted.length === expected.length &&
      timingSafeEqual(expected, submitted)
    );
  } catch {
    return false;
  }
}
