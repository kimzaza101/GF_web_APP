import { createHmac, timingSafeEqual } from "node:crypto";

export interface AiRunTokenClaims {
  iss: "gf-web-app-api";
  aud: "assistant-ai-finalize";
  run_id: string;
  request_id: string;
  user_id: string;
  allowed_tools: string[];
  iat: number;
  exp: number;
  jti: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function signAiRunToken(
  claims: AiRunTokenClaims,
  secret: string,
): string {
  assertSecret(secret);
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString(
    "base64url",
  );
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAiRunToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): AiRunTokenClaims | null {
  try {
    assertSecret(secret);
    if (token.length > 8192) return null;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return null;

    const expected = createHmac("sha256", secret).update(payload).digest();
    const received = Buffer.from(signature, "base64url");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return null;
    }

    const value: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      !isClaims(value) ||
      value.iat > nowSeconds + 30 ||
      value.exp <= nowSeconds
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function isClaims(value: unknown): value is AiRunTokenClaims {
  if (!value || typeof value !== "object") return false;
  const claims = value as Partial<AiRunTokenClaims>;
  return (
    claims.iss === "gf-web-app-api" &&
    claims.aud === "assistant-ai-finalize" &&
    typeof claims.run_id === "string" &&
    UUID_PATTERN.test(claims.run_id) &&
    typeof claims.request_id === "string" &&
    UUID_PATTERN.test(claims.request_id) &&
    typeof claims.user_id === "string" &&
    UUID_PATTERN.test(claims.user_id) &&
    Array.isArray(claims.allowed_tools) &&
    claims.allowed_tools.length <= 16 &&
    claims.allowed_tools.every(
      (tool) => typeof tool === "string" && tool.length <= 80,
    ) &&
    Number.isInteger(claims.iat) &&
    Number.isInteger(claims.exp) &&
    (claims.exp as number) > (claims.iat as number) &&
    typeof claims.jti === "string" &&
    UUID_PATTERN.test(claims.jti)
  );
}

function assertSecret(secret: string): void {
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("AI_RUN_TOKEN_SECRET must contain at least 32 bytes.");
  }
}
