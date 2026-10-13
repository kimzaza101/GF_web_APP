export const MAX_RUN_GRANT_LIFETIME_MS = 10 * 60 * 1000;
export const RUN_GRANT_CLOCK_SKEW_MS = 30 * 1000;

export function deriveRunGrantExpiry(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + MAX_RUN_GRANT_LIFETIME_MS);
}
