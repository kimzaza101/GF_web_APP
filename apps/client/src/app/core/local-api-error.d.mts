export const DEVICE_PAIRING_REQUIRED_MESSAGE: string;
export function localApiErrorMessage(value: unknown, fallback: string): string;
export function requiresDevicePairing(status: number, value: unknown): boolean;
export interface RejectedDeviceSessionRecovery {
  refreshAccessToken(rejectedAccessToken: string): Promise<string | null>;
  retryRequest(accessToken: string): Promise<Response | null>;
  clearSession(): void | Promise<void>;
}
export function recoverRejectedDeviceSession(
  response: Response,
  rejectedAccessToken: string,
  recovery: RejectedDeviceSessionRecovery,
): Promise<Response>;
