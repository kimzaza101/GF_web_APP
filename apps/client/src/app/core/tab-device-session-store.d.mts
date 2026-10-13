export const TAB_DEVICE_SESSION_KEY: string;

export interface DeviceSessionParseResult<T> {
  success: boolean;
  data?: T;
}

export interface TabSessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function restoreTabDeviceSession<T extends { refreshExpiresAt: string }>(
  storage: TabSessionStorage,
  parseSession: (value: unknown) => DeviceSessionParseResult<T>,
  now?: number,
): T | null;
export function storeTabDeviceSession<T>(
  storage: TabSessionStorage,
  session: T,
): void;
export function clearTabDeviceSession(storage: TabSessionStorage): void;
