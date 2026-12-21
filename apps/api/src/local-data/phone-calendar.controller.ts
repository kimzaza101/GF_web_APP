import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  PHONE_CALENDAR_MAX_BYTES,
  PhoneCalendarRequestSchema,
  PhoneCalendarUploadSchema,
  PhoneCalendarViewSchema,
  phoneCalendarRange,
} from "@secretary/contracts";
import {
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "../local-auth/local-session.guard.js";
import { LocalDatabase } from "./database.js";

type Snapshot = {
  device_id: string;
  captured_at: string;
  received_at: string;
  calendar_name: string | null;
  payload: string;
};

/** Paired browsers share read-only phone observations; canonical events stay separate. */
@Controller("system-data/v1/events/phone-calendar")
@UseGuards(LocalSessionGuard)
export class PhoneCalendarController {
  constructor(
    @Inject(LocalDatabase) private readonly database: LocalDatabase,
  ) {}

  @Get()
  view(@Req() request: LocalAuthenticatedRequest, @Query() query: unknown) {
    const parsed = PhoneCalendarRequestSchema.safeParse(query);
    if (!parsed.success)
      throw new BadRequestException("เดือนหรืออุปกรณ์ไม่ถูกต้อง");
    const { ownerId } = this.principal(request);
    const { month, device_id: device } = parsed.data;
    const sources = this.database.db
      .prepare(
        `SELECT device_id, calendar_name, received_at FROM (
      SELECT *, ROW_NUMBER() OVER(PARTITION BY device_id ORDER BY received_at DESC) AS position
      FROM phone_calendar_snapshots WHERE owner_id=?) WHERE position=1 ORDER BY received_at DESC LIMIT 16`,
      )
      .all(ownerId) as Omit<Snapshot, "payload" | "captured_at">[];
    const selected = device ?? sources[0]?.device_id ?? null;
    const snapshot = selected
      ? (this.database.db
          .prepare(
            `SELECT device_id,captured_at,received_at,calendar_name,payload
      FROM phone_calendar_snapshots WHERE owner_id=? AND device_id=? AND month=?`,
          )
          .get(ownerId, selected, month) as Snapshot | undefined)
      : undefined;
    const pending = this.database.db
      .prepare(
        `SELECT 1 FROM phone_calendar_requests WHERE owner_id=? AND month=?
      AND (device_key='' OR device_key=?) AND expires_at>?`,
      )
      .get(ownerId, month, selected ?? "", new Date().toISOString());
    const data = snapshot
      ? PhoneCalendarUploadSchema.parse(JSON.parse(snapshot.payload))
      : null;
    return PhoneCalendarViewSchema.parse({
      month,
      sources,
      device_id: selected,
      pending: !!pending,
      snapshot: data
        ? {
            captured_at: snapshot!.captured_at,
            received_at: snapshot!.received_at,
            truncated: data.truncated,
            items: data.items,
          }
        : null,
    });
  }

  @Post("request")
  request(@Req() request: LocalAuthenticatedRequest, @Body() body: unknown) {
    const parsed = PhoneCalendarRequestSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException("เดือนหรืออุปกรณ์ไม่ถูกต้อง");
    const { ownerId } = this.principal(request);
    const { month, device_id: device } = parsed.data;
    const db = this.database.db;
    const now = new Date().toISOString();
    if (
      device &&
      !db
        .prepare(
          "SELECT 1 FROM phone_calendar_snapshots WHERE owner_id=? AND device_id=?",
        )
        .get(ownerId, device)
    )
      throw new NotFoundException("ยังไม่พบปฏิทินจากมือถือที่เลือก");
    db.prepare("DELETE FROM phone_calendar_requests WHERE expires_at<=?").run(
      now,
    );
    const existing = db
      .prepare(
        "SELECT request_id FROM phone_calendar_requests WHERE owner_id=? AND month=? AND device_key=?",
      )
      .get(ownerId, month, device ?? "") as { request_id: string } | undefined;
    if (existing) return existing;
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM phone_calendar_requests WHERE owner_id=?",
      )
      .get(ownerId) as { n: number };
    if (count.n >= 12)
      throw new ConflictException(
        "มีคำขอปฏิทินหลายเดือนอยู่ กรุณารอให้มือถือส่งข้อมูลก่อน",
      );
    const id = randomUUID();
    db.prepare("INSERT INTO phone_calendar_requests VALUES(?,?,?,?,?,?)").run(
      ownerId,
      month,
      device ?? "",
      id,
      now,
      new Date(Date.now() + 120000).toISOString(),
    );
    return { request_id: id };
  }

  @Get("pending")
  pending(@Req() request: LocalAuthenticatedRequest) {
    const { ownerId, deviceId } = this.principal(request);
    return {
      items: this.database.db
        .prepare(
          `SELECT request_id,month FROM phone_calendar_requests
      WHERE owner_id=? AND (device_key='' OR device_key=?) AND expires_at>? ORDER BY requested_at LIMIT 3`,
        )
        .all(ownerId, deviceId, new Date().toISOString()),
    };
  }

  @Post()
  publish(@Req() request: LocalAuthenticatedRequest, @Body() body: unknown) {
    const parsed = PhoneCalendarUploadSchema.safeParse(body);
    if (
      !parsed.success ||
      Buffer.byteLength(JSON.stringify(body), "utf8") > PHONE_CALENDAR_MAX_BYTES
    )
      throw new BadRequestException(
        "ข้อมูลจากปฏิทินมือถือไม่ถูกต้องหรือใหญ่เกินขอบเขต",
      );
    const { ownerId, deviceId } = this.principal(request);
    const value = parsed.data;
    const db = this.database.db;
    const now = new Date().toISOString();
    const range = phoneCalendarRange(value.month);
    if (
      Date.parse(value.captured_at) > Date.now() + 30000 ||
      Date.parse(value.captured_at) < Date.now() - 120000 ||
      value.items.some(
        (item) =>
          Date.parse(item.start_date) >= range.end ||
          Date.parse(item.end_date) <= range.start,
      )
    )
      throw new BadRequestException("ข้อมูลปฏิทินเก่าหรือไม่ตรงเดือนที่ขอ");
    const pending = db
      .prepare(
        `SELECT 1 FROM phone_calendar_requests WHERE owner_id=? AND request_id=? AND month=?
      AND (device_key='' OR device_key=?) AND expires_at>?`,
      )
      .get(ownerId, value.request_id, value.month, deviceId, now);
    const existing = db
      .prepare(
        "SELECT captured_at,payload FROM phone_calendar_snapshots WHERE owner_id=? AND device_id=? AND month=?",
      )
      .get(ownerId, deviceId, value.month) as
      Pick<Snapshot, "captured_at" | "payload"> | undefined;
    // An identical retry after an acknowledged-or-lost commit is safe; never move time backwards.
    if (!pending) {
      if (existing?.payload === JSON.stringify(value)) return { saved: true };
      throw new ConflictException(
        "คำขอหมดอายุแล้ว กรุณาขอข้อมูลจากเว็บอีกครั้ง",
      );
    }
    if (
      existing &&
      existing.captured_at > new Date(value.captured_at).toISOString()
    )
      throw new ConflictException("มีข้อมูลปฏิทินใหม่กว่านี้แล้ว");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        `INSERT INTO phone_calendar_snapshots VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(owner_id,device_id,month) DO UPDATE SET captured_at=excluded.captured_at,received_at=excluded.received_at,
        calendar_name=excluded.calendar_name,payload=excluded.payload`,
      ).run(
        ownerId,
        deviceId,
        value.month,
        new Date(value.captured_at).toISOString(),
        now,
        value.calendar_name,
        JSON.stringify(value),
      );
      db.prepare(
        "DELETE FROM phone_calendar_requests WHERE owner_id=? AND request_id=?",
      ).run(ownerId, value.request_id);
      db.prepare(
        `DELETE FROM phone_calendar_snapshots WHERE owner_id=? AND device_id=? AND month NOT IN (
        SELECT month FROM phone_calendar_snapshots WHERE owner_id=? AND device_id=? ORDER BY received_at DESC LIMIT 24)`,
      ).run(ownerId, deviceId, ownerId, deviceId);
      db.exec("COMMIT");
      return { saved: true };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  private principal(request: LocalAuthenticatedRequest) {
    if (!request.rev4Principal) throw new UnauthorizedException();
    return request.rev4Principal;
  }
}
