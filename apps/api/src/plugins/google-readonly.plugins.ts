import {
  Rev4GoogleCalendarInputSchema as CalendarInputSchema,
  Rev4GoogleCalendarOutputSchema as CalendarOutputSchema,
  Rev4GoogleDriveInputSchema as DriveInputSchema,
  Rev4GoogleDriveOutputSchema as DriveOutputSchema,
  Rev4GmailInputSchema as GmailInputSchema,
  Rev4GmailOutputSchema as GmailOutputSchema,
} from "@secretary/contracts";
import { createHash } from "node:crypto";
import type {
  PluginExecutionContext,
  PluginManifest,
  SystemPlugin,
} from "./plugin-registry.js";
import { readBoundedJson } from "./bounded-json.js";

const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_API_ORIGIN = "https://www.googleapis.com";
const GMAIL_API_ORIGIN = "https://gmail.googleapis.com";
const GOOGLE_API_ORIGINS = [GOOGLE_API_ORIGIN, GMAIL_API_ORIGIN];
const GOOGLE_HOSTS = [
  "oauth2.googleapis.com",
  "www.googleapis.com",
  "gmail.googleapis.com",
];
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const GoogleCalendarScope =
  "https://www.googleapis.com/auth/calendar.events.readonly";
const GoogleGmailScope = "https://www.googleapis.com/auth/gmail.readonly";
const GoogleDriveScope =
  "https://www.googleapis.com/auth/drive.metadata.readonly";

type Environment = NodeJS.ProcessEnv;
type Fetcher = typeof fetch;

function isGoogleEnabled(refreshTokenRef: string, env: Environment): boolean {
  return (
    env["SYSTEM_READONLY_PLUGINS_ENABLED"] === "true" &&
    Boolean(env["SYSTEM_CONNECTOR_OWNER_ID"]?.match(UUID_PATTERN)) &&
    Boolean(env["GOOGLE_OAUTH_CLIENT_ID"]) &&
    Boolean(env["GOOGLE_OAUTH_CLIENT_SECRET"]) &&
    Boolean(env[refreshTokenRef])
  );
}

function googleManifest(
  id: string,
  capability: string,
  refreshTokenRef: string,
  env: Environment,
): PluginManifest {
  return {
    id,
    version: "1.0.0",
    providerType: id.includes("calendar")
      ? "google-calendar"
      : id.includes("gmail")
        ? "gmail"
        : "drive",
    capabilities: [capability],
    effect: "read",
    timeoutMs: 15_000,
    maxRetries: 1,
    enabled: isGoogleEnabled(refreshTokenRef, env),
    secretRefs: [
      "GOOGLE_OAUTH_CLIENT_ID",
      "GOOGLE_OAUTH_CLIENT_SECRET",
      refreshTokenRef,
    ],
    allowedExternalHosts: [...GOOGLE_HOSTS],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok)
    throw new Error(
      `External read request failed with HTTP ${response.status}.`,
    );
  let result: Record<string, unknown>;
  try {
    result = await readBoundedJson(response);
  } catch {
    throw new Error(
      "External read request returned invalid or oversized JSON.",
    );
  }
  if (typeof result["error"] === "string")
    throw new Error("External provider rejected the read request.");
  return result;
}

export class GoogleReadOnlyApi {
  private readonly accessTokens = new Map<
    string,
    { token: string; expiresAt: number; refreshTokenFingerprint: string }
  >();

  public constructor(
    private readonly request: Fetcher = fetch,
    private readonly env: Environment = process.env,
  ) {}

  public async getJson(
    path: string,
    query: URLSearchParams,
    refreshTokenRef: string,
    signal: AbortSignal,
    apiOrigin = GOOGLE_API_ORIGIN,
  ): Promise<Record<string, unknown>> {
    const token = await this.getAccessToken(refreshTokenRef, signal);
    let origin: URL;
    try {
      origin = new URL(apiOrigin);
    } catch {
      throw new Error("Google API origin is invalid.");
    }
    if (
      !GOOGLE_API_ORIGINS.includes(origin.origin) ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash
    ) {
      throw new Error("Google API origin is outside the fixed allow-list.");
    }
    const url = new URL(path, origin);
    if (
      url.origin !== origin.origin ||
      !url.pathname.startsWith("/") ||
      url.username ||
      url.password
    ) {
      throw new Error(
        "Google API path is outside the fixed Google API origin.",
      );
    }
    url.search = query.toString();
    return readJson(
      await this.request(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        redirect: "error",
        signal,
      }),
    );
  }

  private async getAccessToken(
    refreshTokenRef: string,
    signal: AbortSignal,
  ): Promise<string> {
    const clientId = this.env["GOOGLE_OAUTH_CLIENT_ID"];
    const clientSecret = this.env["GOOGLE_OAUTH_CLIENT_SECRET"];
    const refreshToken = this.env[refreshTokenRef];
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error(
        "Google read-only connector is not configured; supply its OAuth refresh token and restart the API.",
      );
    }
    const refreshTokenFingerprint = createHash("sha256")
      .update(refreshToken)
      .digest("hex");
    const cached = this.accessTokens.get(refreshTokenRef);
    if (
      cached &&
      cached.refreshTokenFingerprint === refreshTokenFingerprint &&
      cached.expiresAt > Date.now() + 30_000
    ) {
      return cached.token;
    }
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    const tokenResponse = await this.request(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      redirect: "error",
      signal,
    });
    const tokenData = await readJson(tokenResponse);
    if (
      typeof tokenData["access_token"] !== "string" ||
      !tokenData["access_token"]
    ) {
      throw new Error("Google OAuth refresh did not return an access token.");
    }
    const expiresIn =
      typeof tokenData["expires_in"] === "number" &&
      Number.isFinite(tokenData["expires_in"])
        ? Math.max(60, Math.min(3600, tokenData["expires_in"]))
        : 300;
    const token = tokenData["access_token"];
    this.accessTokens.set(refreshTokenRef, {
      token,
      expiresAt: Date.now() + expiresIn * 1000,
      refreshTokenFingerprint,
    });
    return token;
  }
}

function mapCalendarDate(value: unknown): string | null {
  if (!isRecord(value)) return null;
  if (typeof value["dateTime"] === "string") {
    const parsed = new Date(value["dateTime"]);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (
    typeof value["date"] === "string" &&
    /^\d{4}-\d{2}-\d{2}$/u.test(value["date"])
  ) {
    return `${value["date"]}T00:00:00.000Z`;
  }
  return null;
}

export class GoogleCalendarReadOnlyPlugin implements SystemPlugin {
  public readonly manifest: PluginManifest;
  public readonly inputSchema = CalendarInputSchema;
  public readonly outputSchema = CalendarOutputSchema;

  public constructor(
    private readonly api = new GoogleReadOnlyApi(),
    env: Environment = process.env,
  ) {
    this.manifest = googleManifest(
      "google-calendar.readonly",
      "calendar.events.read",
      "GOOGLE_CALENDAR_REFRESH_TOKEN",
      env,
    );
  }

  public async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    const queryInput = CalendarInputSchema.parse(input);
    const params = new URLSearchParams({
      timeMin: new Date(queryInput.startAt).toISOString(),
      timeMax: new Date(queryInput.endAt).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(queryInput.limit),
    });
    const result = await this.api.getJson(
      "/calendar/v3/calendars/primary/events",
      params,
      "GOOGLE_CALENDAR_REFRESH_TOKEN",
      context.signal,
    );
    const events = Array.isArray(result["items"]) ? result["items"] : [];
    const items = events.slice(0, queryInput.limit).flatMap((event) => {
      if (!isRecord(event)) return [];
      const startAt = mapCalendarDate(event["start"]);
      if (!startAt) return [];
      const endAt = mapCalendarDate(event["end"]);
      const summary =
        typeof event["summary"] === "string" ? event["summary"].trim() : "";
      return [{ title: summary.slice(0, 200) || "(untitled)", startAt, endAt }];
    });
    return {
      items,
      truncated:
        typeof result["nextPageToken"] === "string" ||
        events.length > items.length,
    };
  }
}

function getHeader(headers: unknown, name: string): string | null {
  if (!Array.isArray(headers)) return null;
  const header = headers.find(
    (item) =>
      isRecord(item) &&
      typeof item["name"] === "string" &&
      item["name"].toLowerCase() === name,
  );
  if (!isRecord(header) || typeof header["value"] !== "string") return null;
  return header["value"].slice(0, name === "subject" ? 240 : 160);
}

export class GmailReadOnlyPlugin implements SystemPlugin {
  public readonly manifest: PluginManifest;
  public readonly inputSchema = GmailInputSchema;
  public readonly outputSchema = GmailOutputSchema;

  public constructor(
    private readonly api = new GoogleReadOnlyApi(),
    env: Environment = process.env,
  ) {
    this.manifest = googleManifest(
      "gmail.readonly",
      "mail.messages.read",
      "GOOGLE_GMAIL_REFRESH_TOKEN",
      env,
    );
  }

  public async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    const queryInput = GmailInputSchema.parse(input);
    const list = await this.api.getJson(
      "/gmail/v1/users/me/messages",
      new URLSearchParams({
        q: queryInput.query,
        maxResults: String(queryInput.limit),
      }),
      "GOOGLE_GMAIL_REFRESH_TOKEN",
      context.signal,
      GMAIL_API_ORIGIN,
    );
    const listedMessages = Array.isArray(list["messages"])
      ? list["messages"]
      : [];
    const refs = listedMessages.slice(0, queryInput.limit);
    const metadata = new URLSearchParams({ format: "metadata" });
    metadata.append("metadataHeaders", "From");
    metadata.append("metadataHeaders", "Subject");
    metadata.append("metadataHeaders", "Date");
    const messages = await Promise.all(
      refs.map(async (ref) => {
        if (!isRecord(ref) || typeof ref["id"] !== "string") return null;
        const detail = await this.api.getJson(
          `/gmail/v1/users/me/messages/${encodeURIComponent(ref["id"])}`,
          metadata,
          "GOOGLE_GMAIL_REFRESH_TOKEN",
          context.signal,
        );
        return {
          id: String(detail["id"] || ref["id"]).slice(0, 128),
          threadId:
            typeof detail["threadId"] === "string"
              ? detail["threadId"].slice(0, 128)
              : null,
          from: getHeader(
            detail["payload"] && isRecord(detail["payload"])
              ? detail["payload"]["headers"]
              : null,
            "from",
          ),
          subject: getHeader(
            detail["payload"] && isRecord(detail["payload"])
              ? detail["payload"]["headers"]
              : null,
            "subject",
          ),
          date: getHeader(
            detail["payload"] && isRecord(detail["payload"])
              ? detail["payload"]["headers"]
              : null,
            "date",
          ),
          snippet:
            typeof detail["snippet"] === "string"
              ? detail["snippet"].slice(0, 512)
              : "",
        };
      }),
    );
    return {
      messages: messages.filter((message) => message !== null),
      truncated:
        (typeof list["nextPageToken"] === "string" &&
          list["nextPageToken"].length > 0) ||
        listedMessages.length > refs.length,
    };
  }
}

export class GoogleDriveMetadataReadOnlyPlugin implements SystemPlugin {
  public readonly manifest: PluginManifest;
  public readonly inputSchema = DriveInputSchema;
  public readonly outputSchema = DriveOutputSchema;

  public constructor(
    private readonly api = new GoogleReadOnlyApi(),
    env: Environment = process.env,
  ) {
    this.manifest = googleManifest(
      "drive.metadata.readonly",
      "drive.files.metadata.read",
      "GOOGLE_DRIVE_REFRESH_TOKEN",
      env,
    );
  }

  public async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    const queryInput = DriveInputSchema.parse(input);
    const result = await this.api.getJson(
      "/drive/v3/files",
      new URLSearchParams({
        q: `trashed = false and name contains '${queryInput.query.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`,
        pageSize: String(queryInput.limit),
        orderBy: "modifiedTime desc",
        spaces: "drive",
        fields:
          "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)",
      }),
      "GOOGLE_DRIVE_REFRESH_TOKEN",
      context.signal,
    );
    const files = Array.isArray(result["files"]) ? result["files"] : [];
    return {
      truncated:
        (typeof result["nextPageToken"] === "string" &&
          result["nextPageToken"].length > 0) ||
        result["incompleteSearch"] === true ||
        files.length > queryInput.limit,
      files: files.slice(0, queryInput.limit).flatMap((file) => {
        if (
          !isRecord(file) ||
          typeof file["id"] !== "string" ||
          typeof file["name"] !== "string"
        )
          return [];
        const modifiedTime =
          typeof file["modifiedTime"] === "string" &&
          !Number.isNaN(Date.parse(file["modifiedTime"]))
            ? new Date(file["modifiedTime"]).toISOString()
            : null;
        let webViewLink: string | null = null;
        if (typeof file["webViewLink"] === "string") {
          try {
            const link = new URL(file["webViewLink"]);
            if (
              link.protocol === "https:" &&
              [
                "drive.google.com",
                "docs.google.com",
                "sheets.google.com",
                "slides.google.com",
              ].includes(link.hostname)
            ) {
              webViewLink = link.toString().slice(0, 512);
            }
          } catch {
            /* untrusted provider link is omitted */
          }
        }
        return [
          {
            id: file["id"].slice(0, 128),
            name: file["name"].slice(0, 300),
            mimeType:
              typeof file["mimeType"] === "string"
                ? file["mimeType"].slice(0, 128)
                : null,
            modifiedTime,
            webViewLink,
          },
        ];
      }),
    };
  }
}

export const GOOGLE_READONLY_SCOPES = {
  calendar: GoogleCalendarScope,
  gmail: GoogleGmailScope,
  drive: GoogleDriveScope,
} as const;
