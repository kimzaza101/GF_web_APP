import {
  calendarDataKey,
  DeviceCalendarManifestSchema,
  DeviceCalendarNativeSchema,
  DeviceCalendarResultSchema,
  type DeviceCalendarData,
  type DeviceCalendarNative,
  type DeviceCalendarResult,
  type DeviceCalendarSync,
} from "@secretary/contracts";

export interface CalendarSyncPort {
  calendarId: string;
  manifest(cursor: string | null): Promise<unknown>;
  read(
    tracked: string[],
  ): Promise<{ items: DeviceCalendarNative[]; skipped: string[] }>;
  post(input: DeviceCalendarSync): Promise<unknown>;
  write(
    result: DeviceCalendarResult,
    expected: DeviceCalendarNative | null,
  ): Promise<unknown>;
  assertCurrent(): void;
  touched(): void;
  /** Observed canonical contents, including a commit whose response was lost. */
  manifestObserved?(signature: string): void;
  resolution?: { conflict: DeviceCalendarResult; side: "aria" | "device" };
}

export async function calendarFingerprint(
  data: DeviceCalendarData,
): Promise<string> {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(calendarDataKey(data)),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Foreground reconciliation: each completed item can be replayed after interruption. */
export async function syncDeviceCalendar(port: CalendarSyncPort): Promise<{
  conflicts: DeviceCalendarResult[];
  missing: number;
  skipped: number;
}> {
  const manifest: ReturnType<
    typeof DeviceCalendarManifestSchema.parse
  >["items"] = [];
  let cursor: string | null = null;
  do {
    port.assertCurrent();
    const page = DeviceCalendarManifestSchema.parse(
      await port.manifest(cursor),
    );
    port.assertCurrent();
    manifest.push(...page.items);
    if (
      manifest.length > 1000 ||
      (cursor && page.next_cursor && page.next_cursor <= cursor)
    )
      throw new Error(
        "มีนัดหมายเกินขอบเขตซิงก์ กรุณาเลือกปฏิทินที่มีรายการน้อยลง",
      );
    cursor = page.next_cursor;
  } while (cursor);
  port.assertCurrent();
  port.manifestObserved?.(JSON.stringify(manifest));
  const snapshot = await port.read(
    manifest.flatMap((m) => (m.native_id ? [m.native_id] : [])),
  );
  port.assertCurrent();
  const native = snapshot.items.map((v) => DeviceCalendarNativeSchema.parse(v));
  const byNative = new Map(
    manifest.filter((m) => m.native_id).map((m) => [m.native_id!, m]),
  );
  const byAria = new Map(manifest.map((m) => [m.event_id, m]));
  const processed = new Set<string>();
  const conflicts: DeviceCalendarResult[] = [];
  let missing = 0;
  const post = async (input: DeviceCalendarSync) => {
    port.assertCurrent();
    const result = DeviceCalendarResultSchema.parse(await port.post(input));
    port.assertCurrent();
    return result;
  };
  const reconcile = async (
    item: DeviceCalendarNative | null,
    eventId?: string,
  ) => {
    const input: DeviceCalendarSync = {
      calendar_id: port.calendarId,
      native: item,
      ...(eventId ? { event_id: eventId } : {}),
    };
    const resolution = port.resolution;
    if (resolution && resolution.conflict.event_id === eventId && item) {
      input.resolution = {
        side: resolution.side,
        aria_version: resolution.conflict.version,
        native_hash: await calendarFingerprint(resolution.conflict.native!),
      };
      if (
        (await calendarFingerprint(item.data)) !== input.resolution.native_hash
      )
        throw new Error(
          "นัดหมายเปลี่ยนแล้ว กรุณาตรวจสอบข้อมูลล่าสุดก่อนเลือกอีกครั้ง",
        );
    }
    let result = await post(input);
    processed.add(result.event_id);
    if (result.status === "write" && result.aria) {
      port.assertCurrent();
      const saved = DeviceCalendarNativeSchema.parse(
        await port.write(result, item),
      );
      port.assertCurrent();
      port.touched();
      result = await post({
        calendar_id: port.calendarId,
        event_id: result.event_id,
        native: saved,
      });
      if (result.status === "write")
        throw new Error("มีการแก้นัดหมายเพิ่มระหว่างซิงก์ กรุณาซิงก์อีกครั้ง");
    } else if (result.status === "linked") port.touched();
    if (result.status === "conflict") conflicts.push(result);
    if (result.status === "missing") missing++;
  };
  for (const item of native) {
    const known =
      byNative.get(item.id) ??
      (item.aria_id ? byAria.get(item.aria_id) : undefined);
    if (known) {
      processed.add(known.event_id);
      const hash = await calendarFingerprint(item.data);
      if (
        !port.resolution &&
        hash === known.base_hash &&
        hash === known.aria_hash
      )
        continue;
    } else item.aria_id = null;
    await reconcile(item, known?.event_id);
  }
  for (const item of manifest) {
    if (
      processed.has(item.event_id) ||
      (item.native_id && snapshot.skipped.includes(item.native_id))
    )
      continue;
    await reconcile(null, item.event_id);
  }
  port.assertCurrent();
  return { conflicts, missing, skipped: snapshot.skipped.length };
}
