import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";

export interface ApiRequest {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  authUser?: User;
  supabase?: SupabaseClient;
}

export function extractBearerToken(
  value: string | string[] | undefined,
): string {
  if (typeof value !== "string") {
    throw new UnauthorizedException("A bearer access token is required.");
  }
  const match = value.trim().match(/^Bearer\s+([^\s,]+)$/iu);
  if (!match || match[1].length > 16_384) {
    throw new UnauthorizedException("A valid bearer access token is required.");
  }
  return match[1];
}

@Injectable()
export class SupabaseRequestAuthenticator {
  async authenticate(
    authorization: string | string[] | undefined,
  ): Promise<{ user: User; supabase: SupabaseClient }> {
    const token = extractBearerToken(authorization);
    const { url, publishableKey } = this.readConfig();
    const supabase = createClient(url, publishableKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error) {
        if (error.status && error.status >= 400 && error.status < 500) {
          throw new UnauthorizedException(
            "The access token is invalid or expired.",
          );
        }
        throw new ServiceUnavailableException(
          "Supabase Auth could not verify the access token.",
        );
      }
      return { user: data.user, supabase };
    } catch (error) {
      if (
        error instanceof UnauthorizedException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      throw new ServiceUnavailableException(
        "Supabase Auth could not be reached.",
      );
    }
  }

  private readConfig(): { url: string; publishableKey: string } {
    const url = process.env["SUPABASE_URL"]?.trim();
    const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"]?.trim();
    if (!url || !publishableKey) {
      throw new ServiceUnavailableException(
        "Supabase Auth is not configured on the API.",
      );
    }
    if (
      publishableKey.startsWith("sb_secret_") ||
      hasServiceRoleClaim(publishableKey)
    ) {
      throw new ServiceUnavailableException(
        "The API requires a publishable Supabase key.",
      );
    }
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^\[|\]$/gu, "");
      const localHttpHosts = new Set(["localhost", "127.0.0.1", "::1"]);
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        (parsed.protocol === "http:" && !localHttpHosts.has(host))
      ) {
        throw new Error("Invalid URL.");
      }
    } catch {
      throw new ServiceUnavailableException("SUPABASE_URL is invalid.");
    }
    return { url: url.replace(/\/$/u, ""), publishableKey };
  }
}

function hasServiceRoleClaim(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    return Boolean(
      payload &&
      typeof payload === "object" &&
      "role" in payload &&
      payload.role === "service_role",
    );
  } catch {
    return false;
  }
}
