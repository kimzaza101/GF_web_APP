package app.gfweb.secretary;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Events;
import android.provider.CalendarContract.Instances;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.Map;
import java.util.LinkedHashMap;
import org.json.JSONObject;

/** Selected writable-calendar sync and read-only local all-day display. */
public final class DeviceCalendarStore {
    private final ContentResolver resolver;
    private final String expectedIdentity;
    private static final String[] FIELDS = { Events._ID, Events.TITLE, Events.DESCRIPTION,
        Events.EVENT_LOCATION, Events.DTSTART, Events.DTEND, Events.ALL_DAY, Events.RRULE,
        Events.RDATE, Events.ORIGINAL_ID, Events.DELETED, Events.STATUS, Events.CUSTOM_APP_URI };

    public DeviceCalendarStore(ContentResolver resolver) { this(resolver, null); }
    public DeviceCalendarStore(ContentResolver resolver, String expectedIdentity) { this.resolver = resolver; this.expectedIdentity = expectedIdentity; }

    /** Local display only: never links or writes all-day/holiday calendars. */
    public JSArray allDay(long start, long end) throws Exception {
        if (end <= start || end - start > 70L * 86400000L)
            throw new IllegalArgumentException("ช่วงแสดงปฏิทินไม่ถูกต้อง");
        Map<String,String> visible = new LinkedHashMap<>();
        try (Cursor c = resolver.query(Calendars.CONTENT_URI,
            new String[]{Calendars._ID,Calendars.CALENDAR_DISPLAY_NAME},
            Calendars.VISIBLE + "=1 AND " + Calendars.CALENDAR_ACCESS_LEVEL + ">=?",
            new String[]{Integer.toString(Calendars.CAL_ACCESS_READ)}, Calendars._ID + " ASC")) {
            if (c != null) while (c.moveToNext()) {
                String id = c.getString(0);
                visible.put(id, empty(c.getString(1)) ? "ปฏิทิน " + id : c.getString(1));
            }
        }
        JSArray items = new JSArray();
        if (visible.isEmpty()) return items;
        String placeholders = String.join(",", java.util.Collections.nCopies(visible.size(), "?"));
        String[] args = new String[visible.size()];
        int i=0; for (String id : visible.keySet()) args[i++]=id;
        String where = Events.CALENDAR_ID + " IN (" + placeholders + ") AND " + Events.ALL_DAY + "=1 AND " +
            Events.DELETED + "=0 AND (" + Events.STATUS + " IS NULL OR " + Events.STATUS + "<>" + Events.STATUS_CANCELED + ")";
        // The provider expands RRULE/RDATE, duration-only birthdays and exceptions.
        // This remains a bounded, read-only overlay; timed two-way sync is unchanged.
        Uri.Builder range=Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(range,start); ContentUris.appendId(range,end);
        try (Cursor c = resolver.query(range.build(),
            new String[]{Instances.EVENT_ID,Events.CALENDAR_ID,Events.TITLE,Instances.BEGIN,Instances.END,Events.DESCRIPTION}, where,args,Instances.BEGIN + " ASC," + Instances.EVENT_ID + " ASC")) {
            if (c != null) while (c.moveToNext()) {
                if (items.length() >= 1000) throw new IllegalStateException("มีรายการทั้งวันเกิน 1,000 รายการ กรุณาซ่อนปฏิทินที่ไม่ใช้ในแอปปฏิทินมือถือ");
                String title=c.getString(2);
                if (empty(title) || title.length()>200 || c.isNull(3) || c.isNull(4) || c.getLong(4)<=c.getLong(3)) continue;
                JSObject item=new JSObject();
                item.put("id",c.getString(1)+":"+c.getString(0)+":"+c.getString(3)); item.put("title",title);
                String description=c.getString(5);
                item.put("description",empty(description) ? JSONObject.NULL : description.substring(0,Math.min(description.length(),5000)));
                // Android stores ALL_DAY boundaries as UTC dates, end exclusive.
                item.put("start_date",Instant.ofEpochMilli(c.getLong(3)).atOffset(java.time.ZoneOffset.UTC).toLocalDate().toString());
                item.put("end_date",Instant.ofEpochMilli(c.getLong(4)).atOffset(java.time.ZoneOffset.UTC).toLocalDate().toString());
                item.put("calendar",visible.get(c.getString(1)));
                items.put(item);
            }
        }
        return items;
    }

    public JSArray calendars() {
        JSArray items = new JSArray();
        try (Cursor cursor = resolver.query(Calendars.CONTENT_URI,
            new String[]{ Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE, Calendars.OWNER_ACCOUNT },
            Calendars.CALENDAR_ACCESS_LEVEL + ">=?", new String[]{ "500" }, Calendars._ID + " ASC")) {
            if (cursor != null) while (cursor.moveToNext()) {
                JSObject item = new JSObject();
                item.put("id", cursor.getString(0));
                item.put("name", empty(cursor.getString(1)) ? "ปฏิทิน " + cursor.getString(0) : cursor.getString(1));
                item.put("account", empty(cursor.getString(2)) ? "ในเครื่อง" : cursor.getString(2));
                item.put("identity", identity(cursor.getString(0),cursor.getString(2),cursor.getString(3),cursor.getString(4)));
                items.put(item);
            }
        }
        return items;
    }

    private void writable(String calendar) {
        if (calendar == null || !calendar.matches("[0-9]{1,18}")) throw new IllegalArgumentException("ปฏิทินไม่ถูกต้อง");
        try (Cursor cursor = resolver.query(Calendars.CONTENT_URI, new String[]{ Calendars._ID, Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE, Calendars.OWNER_ACCOUNT },
            Calendars._ID + "=? AND " + Calendars.CALENDAR_ACCESS_LEVEL + ">=?", new String[]{ calendar, "500" }, null)) {
            if (cursor == null || !cursor.moveToFirst()) throw new IllegalStateException("ปฏิทินนี้ถูกลบหรือไม่มีสิทธิ์แก้ไข กรุณาเลือกปฏิทินใหม่");
            if (expectedIdentity != null && !expectedIdentity.equals(identity(cursor.getString(0),cursor.getString(1),cursor.getString(2),cursor.getString(3))))
                throw new IllegalStateException("บัญชีปฏิทินเปลี่ยนแล้ว กรุณาหยุดเชื่อมต่อแล้วเลือกปฏิทินใหม่");
        }
    }

    public JSObject read(String calendar, long start, long end, JSArray tracked) throws Exception {
        writable(calendar);
        if (end <= start || end - start > 400L * 86400000L || tracked.length() > 1000)
            throw new IllegalArgumentException("ช่วงซิงก์ปฏิทินไม่ถูกต้อง");
        JSArray items = new JSArray();
        JSArray skipped = new JSArray();
        Set<String> seen = new HashSet<>();
        scan(calendar, Events.DTSTART + "<? AND COALESCE(" + Events.DTEND + "," + Events.DTSTART + ")>=CAST(? AS INTEGER)",
            new String[]{ Long.toString(end), Long.toString(start) }, items, skipped, seen);
        for (int i=0; i<tracked.length(); i++) {
            String id = tracked.getString(i);
            if (!id.matches("[0-9]{1,18}")) throw new IllegalArgumentException("รหัสนัดหมายไม่ถูกต้อง");
            if (!seen.contains(id)) scan(calendar, Events._ID + "=?", new String[]{ id }, items, skipped, seen);
        }
        JSObject result = new JSObject();
        result.put("items", items);
        result.put("skipped", skipped);
        return result;
    }

    private void scan(String calendar, String where, String[] args, JSArray items, JSArray skipped, Set<String> seen) throws Exception {
        String[] params = new String[args.length + 1];
        params[0] = calendar;
        System.arraycopy(args, 0, params, 1, args.length);
        try (Cursor cursor = resolver.query(Events.CONTENT_URI, FIELDS,
            Events.CALENDAR_ID + "=? AND (" + where + ")", params, Events._ID + " ASC")) {
            if (cursor != null) while (cursor.moveToNext()) {
                String id = cursor.getString(0);
                if (!seen.add(id)) continue;
                if (seen.size() > 1000) throw new IllegalStateException("มีนัดหมายเกิน 1,000 รายการในช่วงซิงก์ กรุณาเลือกปฏิทินที่มีรายการน้อยลง");
                // Series, exceptions and all-day events keep their original semantics.
                // Do not flatten them into ARIA's timed, non-recurring event model.
                if (cursor.getInt(10) != 0 || (!cursor.isNull(11) && cursor.getInt(11) == Events.STATUS_CANCELED)) continue;
                JSObject item = fromCursor(cursor);
                if (item == null) skipped.put(id); else items.put(item);
            }
        }
    }

    private JSObject fromCursor(Cursor cursor) throws Exception {
        String title = cursor.getString(1);
        String description = cursor.getString(2);
        String location = cursor.getString(3);
        if (cursor.getInt(10) != 0 || (!cursor.isNull(11) && cursor.getInt(11) == Events.STATUS_CANCELED) ||
            cursor.getInt(6) != 0 || !empty(cursor.getString(7)) || !empty(cursor.getString(8)) || !cursor.isNull(9) ||
            cursor.isNull(4) || cursor.isNull(5) || cursor.getLong(5) <= cursor.getLong(4) ||
            title == null || title.trim().isEmpty() || title.trim().length() > 200 ||
            (description != null && description.length() > 5000) || (location != null && location.length() > 500)) return null;
        JSObject data = new JSObject();
        data.put("title", title.trim());
        data.put("description", empty(description) ? JSONObject.NULL : description);
        data.put("location", empty(location) ? JSONObject.NULL : location);
        data.put("start_at", Instant.ofEpochMilli(cursor.getLong(4)).toString());
        data.put("end_at", Instant.ofEpochMilli(cursor.getLong(5)).toString());
        JSObject item = new JSObject();
        item.put("id", cursor.getString(0));
        String marker = cursor.getString(12);
        String ariaId = marker != null && marker.matches("aria://events/[a-f0-9-]{36}") ? marker.substring(14) : null;
        item.put("aria_id", ariaId == null ? JSONObject.NULL : ariaId);
        item.put("data", data);
        return item;
    }

    public JSObject write(String calendar, String ariaId, JSObject data, JSObject expected, String timezone) throws Exception {
        writable(calendar);
        if (ariaId == null || !ariaId.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
            throw new IllegalArgumentException("รหัสนัดหมายไม่ถูกต้อง");
        long start = Instant.parse(data.getString("start_at")).toEpochMilli();
        long end = Instant.parse(data.getString("end_at")).toEpochMilli();
        String title = data.getString("title").trim();
        String description = nullable(data, "description");
        String location = nullable(data, "location");
        if (title.isEmpty() || title.length() > 200 || end <= start ||
            (description != null && description.length() > 5000) || (location != null && location.length() > 500))
            throw new IllegalArgumentException("ข้อมูลนัดหมายไม่ถูกต้อง");
        String marker = "aria://events/" + ariaId;
        ContentValues values = new ContentValues();
        values.put(Events.TITLE, title);
        values.put(Events.DESCRIPTION, description);
        values.put(Events.EVENT_LOCATION, location);
        values.put(Events.DTSTART, start);
        values.put(Events.DTEND, end);
        String id;
        if (expected != null) {
            id = expected.getString("id");
            JSObject old = expected.getJSObject("data");
            JSObject current = readOne(calendar, id);
            if (current == null || !same(current.getJSObject("data"), old))
                throw new IllegalStateException("นัดหมายบนมือถือเปลี่ยนระหว่างซิงก์ กรุณาซิงก์อีกครั้ง");
            String selection = Events._ID + "=? AND " + Events.CALENDAR_ID + "=? AND " + Events.TITLE + " IS ? AND " +
                Events.DESCRIPTION + " IS ? AND " + Events.EVENT_LOCATION + " IS ? AND " + Events.DTSTART + "=? AND " + Events.DTEND + "=? AND " +
                Events.ALL_DAY + "=0 AND (" + Events.RRULE + " IS NULL OR " + Events.RRULE + "='') AND (" +
                Events.RDATE + " IS NULL OR " + Events.RDATE + "='') AND " + Events.ORIGINAL_ID + " IS NULL AND " +
                Events.DELETED + "=0 AND (" + Events.STATUS + " IS NULL OR " + Events.STATUS + "!=2)";
            // Re-read raw strings for a conditional provider update: no time-of-check overwrite.
            try (Cursor raw = resolver.query(Events.CONTENT_URI, FIELDS, Events._ID + "=? AND " + Events.CALENDAR_ID + "=?", new String[]{ id, calendar }, null)) {
                if (raw == null || !raw.moveToFirst() || !same(fromCursor(raw).getJSObject("data"), old))
                    throw new IllegalStateException("นัดหมายเปลี่ยนระหว่างซิงก์ กรุณาลองใหม่");
                String[] args = { id, calendar, raw.getString(1), raw.getString(2), raw.getString(3), raw.getString(4), raw.getString(5) };
                if (resolver.update(Events.CONTENT_URI, values, selection, args) != 1)
                    throw new IllegalStateException("นัดหมายเปลี่ยนระหว่างซิงก์ กรุณาลองใหม่");
            }
        } else {
            try (Cursor existing = resolver.query(Events.CONTENT_URI, new String[]{ Events._ID },
                Events.CALENDAR_ID + "=? AND " + Events.CUSTOM_APP_URI + "=? AND " + Events.DELETED + "=0", new String[]{ calendar, marker }, null)) {
                if (existing != null && existing.moveToFirst()) {
                    id = existing.getString(0);
                    JSObject item = readOne(calendar, id);
                    if (existing.getCount() != 1 || item == null || !same(item.getJSObject("data"), data))
                        throw new IllegalStateException("พบคู่รายการที่เปลี่ยนแล้ว กรุณาซิงก์ใหม่");
                    return item;
                }
            }
            values.put(Events.CALENDAR_ID, Long.parseLong(calendar));
            values.put(Events.EVENT_TIMEZONE, timezone == null ? "Asia/Bangkok" : timezone);
            values.put(Events.CUSTOM_APP_PACKAGE, "app.gfweb.secretary");
            values.put(Events.CUSTOM_APP_URI, marker);
            Uri uri = resolver.insert(Events.CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException("บันทึกลงปฏิทินไม่สำเร็จ");
            id = Long.toString(ContentUris.parseId(uri));
        }
        JSObject saved = readOne(calendar, id);
        if (saved == null || !same(saved.getJSObject("data"), data)) throw new IllegalStateException("ตรวจสอบผลบันทึกไม่สำเร็จ กรุณาซิงก์ใหม่");
        return saved;
    }

    private JSObject readOne(String calendar, String id) throws Exception {
        if (id == null || !id.matches("[0-9]{1,18}")) throw new IllegalArgumentException("รหัสนัดหมายไม่ถูกต้อง");
        try (Cursor cursor = resolver.query(Events.CONTENT_URI, FIELDS,
            Events._ID + "=? AND " + Events.CALENDAR_ID + "=? AND " + Events.DELETED + "=0", new String[]{ id, calendar }, null)) {
            return cursor != null && cursor.moveToFirst() ? fromCursor(cursor) : null;
        }
    }
    private static boolean empty(String value) { return value == null || value.isEmpty(); }
    private static String identity(String id, String account, String type, String owner) {
        try {
            JSArray parts = new JSArray(); parts.put(id); parts.put(account); parts.put(type); parts.put(owner);
            byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(parts.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(); for (byte b : hash) hex.append(String.format(java.util.Locale.ROOT,"%02x",b & 0xff)); return hex.toString();
        } catch (Exception error) { throw new IllegalStateException("ตรวจบัญชีปฏิทินไม่สำเร็จ"); }
    }
    private static String nullable(JSObject value, String key) { return value.isNull(key) ? null : value.optString(key, null); }
    private static boolean same(JSObject a, JSObject b) throws Exception {
        return a != null && b != null && a.getString("title").equals(b.getString("title")) &&
            java.util.Objects.equals(nullable(a,"description"), nullable(b,"description")) &&
            java.util.Objects.equals(nullable(a,"location"), nullable(b,"location")) &&
            Instant.parse(a.getString("start_at")).equals(Instant.parse(b.getString("start_at"))) &&
            Instant.parse(a.getString("end_at")).equals(Instant.parse(b.getString("end_at")));
    }
}
