const DEVICE_SESSION_REQUIRED = /^a valid device session is required\.?$/iu;

export const DEVICE_PAIRING_REQUIRED_MESSAGE =
  "เว็บนี้ยังไม่ได้จับคู่กับเครื่องหลัก ไปที่ตั้งค่าเพื่อจับคู่อุปกรณ์ก่อน";

export function localApiErrorMessage(value, fallback) {
  const message = apiErrorMessage(value);
  if (!message) return fallback;
  if (DEVICE_SESSION_REQUIRED.test(message.trim())) {
    return DEVICE_PAIRING_REQUIRED_MESSAGE;
  }
  return message;
}

export function requiresDevicePairing(status, value) {
  return (
    (status === 401 || status === 403) &&
    DEVICE_SESSION_REQUIRED.test(apiErrorMessage(value)?.trim() ?? "")
  );
}

export async function recoverRejectedDeviceSession(
  response,
  rejectedAccessToken,
  { refreshAccessToken, retryRequest, clearSession },
) {
  const value = await response
    .clone()
    .json()
    .catch(() => null);
  if (!requiresDevicePairing(response.status, value)) return response;

  const accessToken = await refreshAccessToken(rejectedAccessToken);
  if (!accessToken) {
    await clearSession();
    return response;
  }

  const retriedResponse = await retryRequest(accessToken);
  if (!retriedResponse) return response;

  const retriedValue = await retriedResponse
    .clone()
    .json()
    .catch(() => null);
  if (requiresDevicePairing(retriedResponse.status, retriedValue)) {
    await clearSession();
  }
  return retriedResponse;
}

function apiErrorMessage(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  if (
    "error" in value &&
    value.error &&
    typeof value.error === "object" &&
    !Array.isArray(value.error) &&
    "message" in value.error &&
    typeof value.error.message === "string"
  ) {
    return value.error.message;
  }
  if ("message" in value && typeof value.message === "string") {
    return value.message;
  }
  return null;
}
