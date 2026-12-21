package app.gfweb.secretary;

import static org.junit.Assert.*;
import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Events;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.time.Instant;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Real-provider round trip confined to a uniquely named disposable LOCAL calendar. */
@RunWith(AndroidJUnit4.class)
public class DeviceCalendarIntegrationTest {
    @Test public void selectedCalendarRoundTripAndRaces() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String pkg = context.getPackageName();
        ContentResolver resolver = context.getContentResolver();
        String account = "aria-test-" + UUID.randomUUID();
        Uri syncUri = Calendars.CONTENT_URI.buildUpon().appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER,"true")
            .appendQueryParameter(Calendars.ACCOUNT_NAME, account).appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL).build();
        String calendar = null;
        try {
            ContentValues values = new ContentValues();
            values.put(Calendars.ACCOUNT_NAME,account);
            values.put(Calendars.ACCOUNT_TYPE,CalendarContract.ACCOUNT_TYPE_LOCAL);
            values.put(Calendars.NAME,account);
            values.put(Calendars.CALENDAR_DISPLAY_NAME,"ARIA isolated integration test");
            values.put(Calendars.CALENDAR_COLOR,0xffbc567b);
            values.put(Calendars.CALENDAR_ACCESS_LEVEL,Calendars.CAL_ACCESS_OWNER);
            values.put(Calendars.OWNER_ACCOUNT,account);
            values.put(Calendars.VISIBLE,1);
            values.put(Calendars.SYNC_EVENTS,1);
            values.put(Calendars.CALENDAR_TIME_ZONE,"Asia/Bangkok");
            Uri created = resolver.insert(syncUri,values);
            assertNotNull(created);
            calendar = created.getLastPathSegment();
            DeviceCalendarStore store = new DeviceCalendarStore(resolver);
            JSArray calendars = store.calendars();
            String identity = null;
            for (int i=0; i<calendars.length(); i++) if (calendar.equals(calendars.getJSONObject(i).getString("id"))) identity = calendars.getJSONObject(i).getString("identity");
            assertNotNull(identity);
            store = new DeviceCalendarStore(resolver,identity);
            String id = UUID.randomUUID().toString();
            JSObject data = new JSObject();
            data.put("title","ARIA ทดสอบสองทาง"); data.put("description","คำอธิบาย"); data.put("location","ห้องทดสอบ");
            data.put("start_at","2026-10-22T02:00:00.000Z"); data.put("end_at","2026-10-22T03:00:00.000Z");
            JSObject first = store.write(calendar,id,data,null,"Asia/Bangkok");
            try { new DeviceCalendarStore(resolver,"0".repeat(64)).write(calendar,id,data,null,"Asia/Bangkok"); fail("changed account identity must not write"); }
            catch (IllegalStateException expected) { }
            assertEquals(id,first.getString("aria_id"));
            assertEquals(first.getString("id"), store.write(calendar,id,data,null,"Asia/Bangkok").getString("id"));
            JSObject snapshot = store.read(calendar,Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-11-01T00:00:00Z").toEpochMilli(),new JSArray());
            assertEquals(1,snapshot.getJSONArray("items").length());
            JSObject change = new JSObject(data.toString()); change.put("title","แก้จาก ARIA");
            JSObject second = store.write(calendar,id,change,first,"Asia/Bangkok");
            assertEquals("แก้จาก ARIA",second.getJSObject("data").getString("title"));
            ContentValues deviceChange = new ContentValues(); deviceChange.put(Events.EVENT_LOCATION,"แก้จากปฏิทินเครื่อง");
            resolver.update(Events.CONTENT_URI,deviceChange,Events._ID+"=? AND "+Events.CALENDAR_ID+"=?",new String[]{first.getString("id"),calendar});
            try { store.write(calendar,id,data,second,"Asia/Bangkok"); fail("stale snapshot must not overwrite native edit"); }
            catch (IllegalStateException expected) { }
            try { store.write("999999999999999999",id,data,first,"Asia/Bangkok"); fail("must not write another calendar"); }
            catch (IllegalStateException expected) { }
            JSObject after = store.read(calendar,Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-11-01T00:00:00Z").toEpochMilli(),new JSArray());
            assertEquals("แก้จากปฏิทินเครื่อง", after.getJSONArray("items").getJSONObject(0).getJSONObject("data").getString("location"));
            // Existing unsupported records are surfaced as skipped, never flattened.
            ContentValues allDay = new ContentValues();
            allDay.put(Events.CALENDAR_ID,Long.parseLong(calendar)); allDay.put(Events.TITLE,"all day fixture"); allDay.put(Events.ALL_DAY,1);
            allDay.put(Events.DTSTART,Instant.parse("2026-10-23T00:00:00Z").toEpochMilli()); allDay.put(Events.DTEND,Instant.parse("2026-10-24T00:00:00Z").toEpochMilli()); allDay.put(Events.EVENT_TIMEZONE,"UTC");
            resolver.insert(Events.CONTENT_URI,allDay);
            ContentValues birthday = new ContentValues(allDay);
            birthday.put(Events.TITLE,"annual birthday fixture");
            birthday.put(Events.DESCRIPTION,"birthday note fixture");
            birthday.put(Events.DTSTART,Instant.parse("2024-11-29T00:00:00Z").toEpochMilli());
            birthday.remove(Events.DTEND); birthday.put(Events.DURATION,"P1D");
            birthday.put(Events.RRULE,"FREQ=YEARLY;BYMONTH=11;BYMONTHDAY=29");
            birthday.put(Events.EXDATE,"20271129T000000Z");
            resolver.insert(Events.CONTENT_URI,birthday);
            JSObject skipped = store.read(calendar,Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-11-01T00:00:00Z").toEpochMilli(),new JSArray());
            assertEquals(1,skipped.getJSONArray("items").length()); assertEquals(1,skipped.getJSONArray("skipped").length());
            // Read-only calendars/all-day dates are shown locally, never flattened
            // into timed two-way writes. Other calendars are only read here.
            ContentValues readOnly = new ContentValues(); readOnly.put(Calendars.CALENDAR_ACCESS_LEVEL,Calendars.CAL_ACCESS_READ);
            resolver.update(syncUri,readOnly,Calendars._ID+"=?",new String[]{calendar});
            JSArray displayed = new DeviceCalendarStore(resolver).allDay(Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-11-01T00:00:00Z").toEpochMilli());
            int matches=0;
            for(int i=0;i<displayed.length();i++) {
                JSONObject item=displayed.getJSONObject(i);
                if(item.getString("id").startsWith(calendar+":")) {
                    matches++; assertEquals("2026-10-23",item.getString("start_date")); assertEquals("2026-10-24",item.getString("end_date"));
                    assertEquals("all day fixture",item.getString("title"));
                }
            }
            assertEquals(1,matches);
            JSArray november=new DeviceCalendarStore(resolver).allDay(Instant.parse("2026-11-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-12-01T00:00:00Z").toEpochMilli());
            int birthdayMatches=0;
            for(int i=0;i<november.length();i++) {
                JSONObject item=november.getJSONObject(i);
                if(item.getString("id").startsWith(calendar+":")) {
                    birthdayMatches++;
                    assertEquals("2026-11-29",item.getString("start_date")); assertEquals("2026-11-30",item.getString("end_date"));
                    assertEquals("birthday note fixture",item.getString("description"));
                }
            }
            assertEquals(1,birthdayMatches);
            JSArray excluded=new DeviceCalendarStore(resolver).allDay(Instant.parse("2027-11-01T00:00:00Z").toEpochMilli(),Instant.parse("2027-12-01T00:00:00Z").toEpochMilli());
            for(int i=0;i<excluded.length();i++) assertFalse(excluded.getJSONObject(i).getString("id").startsWith(calendar+":"));
            try { store.write(calendar,id,data,null,"Asia/Bangkok"); fail("read-only calendar must not be written"); }
            catch(IllegalStateException expected) { }
            ContentValues hidden=new ContentValues(); hidden.put(Calendars.VISIBLE,0);
            resolver.update(syncUri,hidden,Calendars._ID+"=?",new String[]{calendar});
            JSArray hiddenItems=new DeviceCalendarStore(resolver).allDay(Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(),Instant.parse("2026-11-01T00:00:00Z").toEpochMilli());
            for(int i=0;i<hiddenItems.length();i++) assertFalse(hiddenItems.getJSONObject(i).getString("id").startsWith(calendar+":"));
        } finally {
            if (calendar != null) {
                assertEquals(1,resolver.delete(syncUri,Calendars._ID+"=? AND "+Calendars.ACCOUNT_NAME+"=?",new String[]{calendar,account}));
                try (Cursor cursor=resolver.query(Calendars.CONTENT_URI,new String[]{Calendars._ID},Calendars._ID+"=?",new String[]{calendar},null)) { assertEquals(0,cursor.getCount()); }
            }
        }
    }
}
