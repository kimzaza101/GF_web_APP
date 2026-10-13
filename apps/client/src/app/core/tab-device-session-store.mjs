export const TAB_DEVICE_SESSION_KEY = "rev4-device-session";

export function restoreTabDeviceSession(
  storage,
  parseSession,
  now = Date.now(),
) {
  const serialized = storage.getItem(TAB_DEVICE_SESSION_KEY);
  if (!serialized) return null;

  let parsed;
  try {
    parsed = parseSession(JSON.parse(serialized));
  } catch {
    clearTabDeviceSession(storage);
    return null;
  }

  if (!parsed?.success) {
    clearTabDeviceSession(storage);
    return null;
  }

  const refreshExpiresAt = Date.parse(parsed.data.refreshExpiresAt);
  if (!Number.isFinite(refreshExpiresAt) || refreshExpiresAt <= now) {
    clearTabDeviceSession(storage);
    return null;
  }

  return parsed.data;
}

export function storeTabDeviceSession(storage, session) {
  storage.setItem(TAB_DEVICE_SESSION_KEY, JSON.stringify(session));
}

export function clearTabDeviceSession(storage) {
  storage.removeItem(TAB_DEVICE_SESSION_KEY);
}
