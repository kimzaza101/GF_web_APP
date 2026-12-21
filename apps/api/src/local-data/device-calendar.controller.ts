import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  calendarDataKey,
  DeviceCalendarSyncSchema,
  toDeviceCalendarData,
  type DeviceCalendarData,
  type DeviceCalendarResult,
  type DeviceCalendarSync,
} from "@secretary/contracts";
import {
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "../local-auth/local-session.guard.js";
import { LocalDatabase } from "./database.js";
import { EventsRepository } from "./events.repository.js";

type Link = {
  event_id: string;
  native_id: string | null;
  base_hash: string | null;
};
const fingerprint = (data: DeviceCalendarData) =>
  createHash("sha256").update(calendarDataKey(data)).digest("hex");
const calendarId = /^\d{1,18}(?:\.[a-f0-9]{64})?$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** Each item is a small, retryable transaction within the encrypted relay limit. */
@Controller("system-data/v1/events/device-calendar")
@UseGuards(LocalSessionGuard)
export class DeviceCalendarController {
  constructor(
    @Inject(LocalDatabase) private readonly database: LocalDatabase,
    private readonly events: EventsRepository,
  ) {}

  @Get()
  manifest(
    @Req() request: LocalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    const principal = this.principal(request);
    const {
      calendar_id: calendar,
      start_at: start,
      end_at: end,
      cursor,
    } = query;
    if (
      Object.keys(query).some(
        (k) => !["calendar_id", "start_at", "end_at", "cursor"].includes(k),
      ) ||
      !calendar ||
      !calendarId.test(calendar) ||
      !start ||
      !end ||
      !Number.isFinite(Date.parse(start)) ||
      !Number.isFinite(Date.parse(end)) ||
      Date.parse(end) <= Date.parse(start) ||
      Date.parse(end) - Date.parse(start) > 400 * 86400000 ||
      (cursor && !uuid.test(cursor))
    )
      throw new BadRequestException("ช่วงซิงก์ปฏิทินไม่ถูกต้อง");
    const rows = this.database.db
      .prepare(
        `
      SELECT event_id, native_id, base_hash FROM device_calendar_links
      WHERE owner_id = ? AND device_id = ? AND calendar_id = ?
      UNION ALL
      SELECT id AS event_id, NULL AS native_id, NULL AS base_hash FROM events
      WHERE user_id = ? AND start_at < ? AND COALESCE(end_at, start_at) >= ?
      AND id NOT IN (SELECT event_id FROM device_calendar_links WHERE owner_id = ? AND device_id = ? AND calendar_id = ?)
    `,
      )
      .all(
        principal.ownerId,
        principal.deviceId,
        calendar,
        principal.ownerId,
        new Date(end).toISOString(),
        new Date(start).toISOString(),
        principal.ownerId,
        principal.deviceId,
        calendar,
      ) as Link[];
    const page = rows
      .filter((r) => !cursor || r.event_id > cursor)
      .sort((a, b) => a.event_id.localeCompare(b.event_id))
      .slice(0, 101);
    return {
      items: page.slice(0, 100).map((r) => {
        const event = this.events.getById(principal.ownerId, r.event_id);
        return {
          ...r,
          aria_hash: event ? fingerprint(toDeviceCalendarData(event)) : null,
        };
      }),
      next_cursor: page.length > 100 ? page[99].event_id : null,
    };
  }

  @Post()
  sync(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ): DeviceCalendarResult {
    const parsed = DeviceCalendarSyncSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException("ข้อมูลซิงก์ปฏิทินไม่ถูกต้อง");
    const principal = this.principal(request);
    if (parsed.data.native)
      parsed.data.native.data = toDeviceCalendarData(parsed.data.native.data);
    this.database.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.reconcile(
        principal.ownerId,
        principal.deviceId,
        parsed.data,
      );
      this.database.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.db.exec("ROLLBACK");
      throw error;
    }
  }

  private reconcile(
    owner: string,
    device: string,
    input: DeviceCalendarSync,
  ): DeviceCalendarResult {
    const db = this.database.db;
    const scope = [owner, device, input.calendar_id];
    const native = input.native;
    let link = native
      ? (db
          .prepare(
            `SELECT event_id, native_id, base_hash FROM device_calendar_links
      WHERE owner_id=? AND device_id=? AND calendar_id=? AND native_id=?`,
          )
          .get(...scope, native.id) as Link | undefined)
      : undefined;
    const requestedId = input.event_id ?? native?.aria_id;
    if (link && requestedId && link.event_id !== requestedId)
      throw new ConflictException("คู่นัดหมายเปลี่ยนแล้ว กรุณาซิงก์ใหม่");
    if (!link && requestedId)
      link = db
        .prepare(
          `SELECT event_id, native_id, base_hash FROM device_calendar_links
      WHERE owner_id=? AND device_id=? AND calendar_id=? AND event_id=?`,
        )
        .get(...scope, requestedId) as Link | undefined;
    if (link?.native_id && native && link.native_id !== native.id)
      throw new ConflictException(
        "พบรายการซ้ำในปฏิทิน กรุณาตรวจสอบรายการต้นทาง",
      );
    let event =
      link?.event_id || requestedId
        ? this.events.getById(owner, link?.event_id ?? requestedId!)
        : null;
    if (!event && input.event_id && !link)
      throw new BadRequestException("ไม่พบนัดหมายของบัญชีนี้");
    if (!event && !link && native) {
      // Only merge an existing exact match when it is unambiguous and unlinked.
      const candidates = this.events
        .list(owner, native.data.start_at, native.data.end_at)
        .filter(
          (e) =>
            fingerprint(toDeviceCalendarData(e)) === fingerprint(native.data),
        )
        .filter(
          (e) =>
            !db
              .prepare(
                `SELECT 1 FROM device_calendar_links WHERE owner_id=? AND device_id=? AND calendar_id=? AND event_id=?`,
              )
              .get(...scope, e.id),
        );
      event =
        candidates.length === 1
          ? candidates[0]
          : this.events.create(owner, native.data);
      this.saveLink(scope, event.id, native.id, fingerprint(native.data));
      return {
        event_id: event.id,
        version: event.version,
        status: "linked",
        native_id: native.id,
        aria: toDeviceCalendarData(event),
        native: native.data,
      };
    }
    const id = event?.id ?? link!.event_id;
    const aria = event ? toDeviceCalendarData(event) : null;
    const result = (
      status: DeviceCalendarResult["status"],
    ): DeviceCalendarResult => ({
      event_id: id,
      version: event?.version ?? 0,
      status,
      native_id: native?.id ?? link?.native_id ?? null,
      aria,
      native: native?.data ?? null,
    });
    // Deletions are retained as missing pairs, never silently resurrected.
    if (!event || (!native && link?.native_id)) return result("missing");
    if (!native) {
      this.saveLink(scope, id, null, link?.base_hash ?? null);
      return result("write");
    }
    const ariaHash = fingerprint(aria!);
    const nativeHash = fingerprint(native.data);
    if (ariaHash === nativeHash) {
      this.saveLink(scope, id, native.id, ariaHash);
      return result("linked");
    }
    const resolution = input.resolution;
    if (
      resolution &&
      (resolution.aria_version !== event.version ||
        resolution.native_hash !== nativeHash)
    )
      throw new ConflictException(
        "มีการแก้นัดหมายเพิ่ม กรุณาตรวจสอบข้อมูลล่าสุดก่อนเลือกอีกครั้ง",
      );
    const base = link?.base_hash;
    const side =
      resolution?.side ??
      (base === ariaHash ? "device" : base === nativeHash ? "aria" : null);
    if (side === "device") {
      event = this.events.patch(owner, id, native.data, event.version)!;
      this.saveLink(scope, id, native.id, nativeHash);
      return {
        ...result("linked"),
        version: event.version,
        aria: toDeviceCalendarData(event),
      };
    }
    if (side === "aria") return result("write");
    return result("conflict");
  }

  private saveLink(
    scope: string[],
    id: string,
    nativeId: string | null,
    hash: string | null,
  ) {
    this.database.db
      .prepare(
        `INSERT INTO device_calendar_links(owner_id,device_id,calendar_id,event_id,native_id,base_hash)
      VALUES(?,?,?,?,?,?) ON CONFLICT(owner_id,device_id,calendar_id,event_id)
      DO UPDATE SET native_id=excluded.native_id,base_hash=excluded.base_hash`,
      )
      .run(...scope, id, nativeId, hash);
  }
  private principal(request: LocalAuthenticatedRequest) {
    if (!request.rev4Principal) throw new UnauthorizedException();
    return request.rev4Principal;
  }
}
