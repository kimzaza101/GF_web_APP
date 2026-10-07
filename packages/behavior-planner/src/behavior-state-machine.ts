import { CHARACTER_APP_STATES, CharacterAppState } from "./behavior-types.js";

// Blueprint section 7. Same-state re-entry is always allowed and `offline`
// is reachable from every state. Invalid transitions are ignored by the
// planner (documented assumption, decision D-BP08).
export const ALLOWED_STATE_TRANSITIONS: Readonly<
  Record<CharacterAppState, readonly CharacterAppState[]>
> = {
  idle: ["idle", "listening", "offline"],
  listening: ["listening", "thinking", "offline"],
  thinking: ["thinking", "speaking", "success", "error", "offline"],
  speaking: ["speaking", "idle", "offline"],
  success: ["success", "speaking", "offline"],
  error: ["error", "speaking", "offline"],
  offline: ["offline", "idle"],
};

export function isValidAppState(value: unknown): value is CharacterAppState {
  return (
    typeof value === "string" &&
    (CHARACTER_APP_STATES as readonly string[]).includes(value)
  );
}

export function canTransition(
  from: CharacterAppState,
  to: CharacterAppState,
): boolean {
  return from === to || ALLOWED_STATE_TRANSITIONS[from].includes(to);
}

export interface StateTransitionResult {
  state: CharacterAppState;
  changed: boolean;
  reason?: string;
}

export function resolveStateTransition(
  from: CharacterAppState,
  requested: unknown,
): StateTransitionResult {
  if (!isValidAppState(requested)) {
    return { state: from, changed: false, reason: "unknown_state_fallback" };
  }
  if (canTransition(from, requested)) {
    return { state: requested, changed: requested !== from };
  }
  return { state: from, changed: false, reason: "invalid_transition_ignored" };
}
