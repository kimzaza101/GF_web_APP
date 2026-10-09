import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { LocalDatabase } from "../local-data/database.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PAIRING_TTL_MS = 10 * 60 * 1000;
const PAIRING_RATE_WINDOW_MS = 15 * 60 * 1000;
const PAIRING_ATTEMPT_LIMIT = 10;
const MAX_CODE_ATTEMPTS = 5;

function assertUuid(value: string, name: string): void {
  if (!UUID_REGEX.test(value)) throw new Error(`INVALID_${name.toUpperCase()}`);
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function isoAfter(milliseconds: number): string {
  return new Date(Date.now() + milliseconds).toISOString();
}

export interface SessionInfo {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  sessionId: string;
  userId: string;
  ownerId: string;
  deviceId: string;
}

export interface LocalSessionPrincipal {
  sessionId: string;
  userId: string;
  ownerId: string;
  deviceId: string;
}

interface SessionRow {
  session_id: string;
  owner_id: string;
  device_id: string;
  refresh_token_hash: string;
  refresh_expires_at: string;
  revoked_at: string | null;
}

@Injectable()
export class LocalSessionService {
  constructor(@Inject(LocalDatabase) private readonly localDatabase: LocalDatabase) {}

  private get db() {
    return this.localDatabase.db;
  }

  /** Generate a one-time pairing code for an owner selected by local administration. */
  public createPairingCode(ownerId: string): string {
    assertUuid(ownerId, "owner_id");
    const now = new Date().toISOString();
    const expiresAt = isoAfter(PAIRING_TTL_MS);
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO rev4_device_pairings
        (code_hash, owner_id, created_at, expires_at, used_at, failed_attempts)
      VALUES (?, ?, ?, ?, NULL, 0)
    `);

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const code = crypto.randomInt(100000, 1000000).toString();
      if (insert.run(sha256(code), ownerId, now, expiresAt).changes === 1) {
        return code;
      }
    }
    throw new Error("Unable to allocate a unique device pairing code.");
  }

  /** Redeem a short-lived code once, creating a token-hash-only device session. */
  public redeemPairingCode(
    code: string,
    deviceId: string,
    sourceAddress: string,
  ): SessionInfo | null {
    assertUuid(deviceId, "device_id");
    if (!/^\d{6}$/.test(code)) {
      this.recordPairingFailure(sourceAddress);
      return null;
    }

    const sourceHash = sha256(sourceAddress || "unknown-source");
    const now = new Date().toISOString();
    const nowMs = Date.now();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const bucket = this.db
        .prepare(
          "SELECT window_started_at, attempts FROM rev4_pairing_rate_limits WHERE source_hash = ?",
        )
        .get(sourceHash) as
        | { window_started_at: string; attempts: number }
        | undefined;
      if (
        bucket &&
        nowMs - Date.parse(bucket.window_started_at) < PAIRING_RATE_WINDOW_MS &&
        bucket.attempts >= PAIRING_ATTEMPT_LIMIT
      ) {
        this.db.exec("COMMIT;");
        return null;
      }

      const row = this.db
        .prepare(
          `SELECT code_hash, owner_id FROM rev4_device_pairings
           WHERE code_hash = ? AND used_at IS NULL AND expires_at > ? AND failed_attempts < ?`,
        )
        .get(sha256(code), now, MAX_CODE_ATTEMPTS) as
        | { code_hash: string; owner_id: string }
        | undefined;

      this.bumpPairingRateLimit(sourceHash, bucket, now, nowMs);
      if (!row) {
        this.db
          .prepare(
            `UPDATE rev4_device_pairings SET failed_attempts = failed_attempts + 1
             WHERE code_hash = ? AND used_at IS NULL`,
          )
          .run(sha256(code));
        this.db.exec("COMMIT;");
        return null;
      }

      const consumed = this.db
        .prepare(
          `UPDATE rev4_device_pairings SET used_at = ?
           WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?`,
        )
        .run(now, row.code_hash, now);
      if (consumed.changes !== 1) {
        this.db.exec("COMMIT;");
        return null;
      }

      const info = this.insertSession(row.owner_id, deviceId, now);
      this.db.exec("COMMIT;");
      return info;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  public validateAccessToken(token: string): LocalSessionPrincipal | null {
    if (!token || token.length > 256) return null;
    const row = this.db
      .prepare(
        `SELECT session_id, owner_id, device_id FROM rev4_device_sessions
         WHERE access_token_hash = ? AND access_expires_at > ?
           AND refresh_expires_at > ? AND revoked_at IS NULL`,
      )
      .get(sha256(token), new Date().toISOString(), new Date().toISOString()) as
      | { session_id: string; owner_id: string; device_id: string }
      | undefined;
    if (!row) return null;
    return {
      sessionId: row.session_id,
      userId: row.owner_id,
      ownerId: row.owner_id,
      deviceId: row.device_id,
    };
  }

  /** Refresh tokens are single-use. Replaying a consumed token revokes its session. */
  public rotateRefreshToken(refreshToken: string): SessionInfo | null {
    if (!refreshToken || refreshToken.length > 256) return null;
    const oldHash = sha256(refreshToken);
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          `SELECT session_id, owner_id, device_id, refresh_token_hash,
                  refresh_expires_at, revoked_at
           FROM rev4_device_sessions WHERE refresh_token_hash = ?`,
        )
        .get(oldHash) as SessionRow | undefined;

      if (row) {
        if (
          row.revoked_at ||
          Date.parse(row.refresh_expires_at) <= Date.parse(now)
        ) {
          this.db.exec("COMMIT;");
          return null;
        }

        const nextAccess = newToken();
        const nextRefresh = newToken();
        const accessExpiresAt = isoAfter(ACCESS_TTL_MS);
        this.db
          .prepare(
            `INSERT INTO rev4_consumed_refresh_tokens(token_hash, session_id, consumed_at)
             VALUES (?, ?, ?)`,
          )
          .run(oldHash, row.session_id, now);
        const changed = this.db
          .prepare(
            `UPDATE rev4_device_sessions
             SET access_token_hash = ?, access_expires_at = ?, refresh_token_hash = ?, last_refreshed_at = ?
             WHERE session_id = ? AND refresh_token_hash = ? AND revoked_at IS NULL`,
          )
          .run(
            sha256(nextAccess),
            accessExpiresAt,
            sha256(nextRefresh),
            now,
            row.session_id,
            oldHash,
          );
        if (changed.changes !== 1) {
          this.db.exec("ROLLBACK;");
          return null;
        }
        this.db.exec("COMMIT;");
        return {
          accessToken: nextAccess,
          refreshToken: nextRefresh,
          accessExpiresAt,
          refreshExpiresAt: row.refresh_expires_at,
          sessionId: row.session_id,
          userId: row.owner_id,
          ownerId: row.owner_id,
          deviceId: row.device_id,
        };
      }

      const consumed = this.db
        .prepare(
          "SELECT session_id FROM rev4_consumed_refresh_tokens WHERE token_hash = ?",
        )
        .get(oldHash) as { session_id: string } | undefined;
      if (consumed) {
        this.db
          .prepare(
            `UPDATE rev4_device_sessions SET revoked_at = ?
             WHERE session_id = ? AND revoked_at IS NULL`,
          )
          .run(now, consumed.session_id);
      }
      this.db.exec("COMMIT;");
      return null;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  public revokeAccessToken(token: string): boolean {
    if (!token || token.length > 256) return false;
    const result = this.db
      .prepare(
        `UPDATE rev4_device_sessions SET revoked_at = ?
         WHERE access_token_hash = ? AND revoked_at IS NULL`,
      )
      .run(new Date().toISOString(), sha256(token));
    return result.changes > 0;
  }

  public revokeDevice(ownerId: string, deviceId: string): number {
    assertUuid(ownerId, "owner_id");
    assertUuid(deviceId, "device_id");
    return Number(
      this.db
        .prepare(
          `UPDATE rev4_device_sessions SET revoked_at = ?
           WHERE owner_id = ? AND device_id = ? AND revoked_at IS NULL`,
        )
        .run(new Date().toISOString(), ownerId, deviceId).changes,
    );
  }

  private insertSession(
    ownerId: string,
    deviceId: string,
    now: string,
  ): SessionInfo {
    const sessionId = crypto.randomUUID();
    const accessToken = newToken();
    const refreshToken = newToken();
    const accessExpiresAt = isoAfter(ACCESS_TTL_MS);
    const refreshExpiresAt = isoAfter(REFRESH_TTL_MS);
    this.db
      .prepare(
        `INSERT INTO rev4_device_sessions
          (session_id, owner_id, device_id, access_token_hash, access_expires_at,
           refresh_token_hash, refresh_expires_at, created_at, last_refreshed_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        sessionId,
        ownerId,
        deviceId,
        sha256(accessToken),
        accessExpiresAt,
        sha256(refreshToken),
        refreshExpiresAt,
        now,
      );
    return {
      accessToken,
      refreshToken,
      accessExpiresAt,
      refreshExpiresAt,
      sessionId,
      userId: ownerId,
      ownerId,
      deviceId,
    };
  }

  private recordPairingFailure(sourceAddress: string): void {
    const sourceHash = sha256(sourceAddress || "unknown-source");
    const now = new Date().toISOString();
    const nowMs = Date.now();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const bucket = this.db
        .prepare(
          "SELECT window_started_at, attempts FROM rev4_pairing_rate_limits WHERE source_hash = ?",
        )
        .get(sourceHash) as
        | { window_started_at: string; attempts: number }
        | undefined;
      this.bumpPairingRateLimit(sourceHash, bucket, now, nowMs);
      this.db.exec("COMMIT;");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  private bumpPairingRateLimit(
    sourceHash: string,
    bucket: { window_started_at: string; attempts: number } | undefined,
    now: string,
    nowMs: number,
  ): void {
    const activeWindow =
      bucket &&
      nowMs - Date.parse(bucket.window_started_at) < PAIRING_RATE_WINDOW_MS;
    this.db
      .prepare(
        `INSERT INTO rev4_pairing_rate_limits(source_hash, window_started_at, attempts)
         VALUES (?, ?, ?)
         ON CONFLICT(source_hash) DO UPDATE SET
           window_started_at = excluded.window_started_at,
           attempts = excluded.attempts`,
      )
      .run(
        sourceHash,
        activeWindow ? bucket.window_started_at : now,
        activeWindow ? bucket.attempts + 1 : 1,
      );
  }
}
