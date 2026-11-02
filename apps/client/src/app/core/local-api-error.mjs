export function localApiErrorMessage(value, fallback) {
  return apiErrorMessage(value) || fallback;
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
