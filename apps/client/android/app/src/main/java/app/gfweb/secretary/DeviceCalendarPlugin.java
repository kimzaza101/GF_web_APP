package app.gfweb.secretary;

import android.Manifest;
import android.database.ContentObserver;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name="DeviceCalendar", permissions={ @Permission(alias="calendar",
    strings={ Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR }),
    @Permission(alias="calendarRead", strings={Manifest.permission.READ_CALENDAR}) })
public class DeviceCalendarPlugin extends Plugin {
    private ContentObserver observer;
    @Override public void load() {
        observer = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override public void onChange(boolean selfChange) { notifyListeners("changed", new JSObject()); }
        };
        // Calendar provider notifications contain no event content.
        if (getPermissionState("calendarRead") == PermissionState.GRANTED) observe();
    }
    private void observe() {
        getContext().getContentResolver().unregisterContentObserver(observer);
        getContext().getContentResolver().registerContentObserver(CalendarContract.Events.CONTENT_URI, true, observer);
    }
    @Override protected void handleOnDestroy() {
        if (observer != null) getContext().getContentResolver().unregisterContentObserver(observer);
    }
    @PluginMethod public void calendars(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) requestPermissionForAlias("calendar", call, "calendarPermission");
        else list(call);
    }
    @PermissionCallback private void calendarPermission(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) { observe(); list(call); }
        else call.reject("ยังไม่ได้อนุญาตปฏิทิน เปิดสิทธิ์ปฏิทินให้ ARIA ในการตั้งค่า Android แล้วลองใหม่");
    }
    private void list(PluginCall call) {
        getBridge().execute(() -> {
            try { JSObject result = new JSObject(); result.put("items", new DeviceCalendarStore(getContext().getContentResolver()).calendars()); call.resolve(result); }
            catch (Exception error) { call.reject("อ่านรายการปฏิทินไม่สำเร็จ ตรวจสิทธิ์ปฏิทินแล้วลองใหม่"); }
        });
    }
    @PluginMethod public void read(PluginCall call) {
        if (!permitted(call)) return;
        getBridge().execute(() -> {
            try { call.resolve(store(call).read(
                call.getString("calendarId"), call.getLong("start",0L), call.getLong("end",0L), call.getArray("tracked", new JSArray()))); }
            catch (Exception error) { call.reject(message(error)); }
        });
    }
    @PluginMethod public void allDay(PluginCall call) {
        if (getPermissionState("calendarRead") != PermissionState.GRANTED) {
            call.reject("เปิดสิทธิ์อ่านปฏิทินให้ ARIA เพื่อแสดงวันหยุดและรายการทั้งวัน"); return;
        }
        getBridge().execute(() -> {
            try { JSObject result=new JSObject(); result.put("items",new DeviceCalendarStore(getContext().getContentResolver()).allDay(call.getLong("start",0L),call.getLong("end",0L))); call.resolve(result); }
            catch (Exception error) { call.reject(message(error)); }
        });
    }
    @PluginMethod public void write(PluginCall call) {
        if (!permitted(call)) return;
        getBridge().execute(() -> {
            try { call.resolve(store(call).write(call.getString("calendarId"),
                call.getString("ariaId"), call.getObject("data"), call.getObject("expected"), call.getString("timezone"))); }
            catch (Exception error) { call.reject(message(error)); }
        });
    }
    private boolean permitted(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) return true;
        call.reject("สิทธิ์ปฏิทินถูกปิด กรุณาเชื่อมปฏิทินอีกครั้ง"); return false;
    }
    private DeviceCalendarStore store(PluginCall call) {
        String identity = call.getString("identity", "");
        if (!identity.matches("[a-f0-9]{64}")) throw new IllegalArgumentException("กรุณาเลือกปฏิทินที่จะเชื่อมใหม่");
        return new DeviceCalendarStore(getContext().getContentResolver(), identity);
    }
    private String message(Exception error) {
        return error instanceof IllegalStateException || error instanceof IllegalArgumentException ? error.getMessage() : "อ่านหรือบันทึกปฏิทินไม่สำเร็จ กรุณาตรวจสิทธิ์และลองใหม่";
    }
}
