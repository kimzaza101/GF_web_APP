import crypto from "node:crypto";

export function validateAuthorization(authHeader, expectedToken) {
  if (
    !expectedToken ||
    typeof expectedToken !== "string" ||
    expectedToken.trim() === ""
  ) {
    return {
      valid: false,
      status: 500,
      code: "SERVER_MISCONFIGURED",
      message: "Gateway token is not configured on the server.",
    };
  }

  if (!authHeader || typeof authHeader !== "string") {
    return {
      valid: false,
      status: 401,
      code: "MISSING_AUTHORIZATION",
      message: "Missing Authorization header. Expected Bearer token.",
    };
  }

  const parts = authHeader.trim().split(" ");
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") {
    return {
      valid: false,
      status: 401,
      code: "INVALID_AUTHORIZATION_FORMAT",
      message: "Invalid Authorization format. Expected: Bearer <token>",
    };
  }

  const providedToken = parts[1];
  const expectedBuf = Buffer.from(expectedToken, "utf8");
  const providedBuf = Buffer.from(providedToken, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return {
      valid: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid gateway authorization token.",
    };
  }

  const matches = crypto.timingSafeEqual(expectedBuf, providedBuf);
  if (!matches) {
    return {
      valid: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid gateway authorization token.",
    };
  }

  return { valid: true };
}
