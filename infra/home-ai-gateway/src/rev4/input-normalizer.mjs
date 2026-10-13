/**
 * Input Normalizer
 * Phase C0 Draft
 *
 * Validates, sanitizes, and normalizes incoming CoreInput payloads according to R4-IPC v0.2.
 */

import { validateCoreInput, ValidationError } from "./contracts.mjs";

export function normalizeCoreInput(rawInput) {
  validateCoreInput(rawInput);

  const text = rawInput.input.text.normalize("NFC").trim();
  if (text.length === 0) {
    throw new ValidationError(
      "INVALID_ARGUMENTS",
      "User input text must not be empty after trimming.",
    );
  }

  const normalized = {
    ...rawInput,
    input: {
      ...rawInput.input,
      text,
    },
    history: rawInput.history.map((turn) => ({
      id: turn.id,
      role: turn.role,
      text: turn.text.normalize("NFC").trim(),
    })),
  };

  return normalized;
}
