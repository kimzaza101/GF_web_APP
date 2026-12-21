package app.gfweb.secretary;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

/** Export a verified file through Android's document picker, without storage permissions. */
@CapacitorPlugin(name = "FileDownload")
public class FileDownloadPlugin extends Plugin {
    private static final int MAX_BYTES = 4 * 1024 * 1024;
    private byte[] pendingContent;

    @PluginMethod
    public void save(PluginCall call) {
        if (pendingContent != null) {
            call.reject("กำลังบันทึกไฟล์อื่น กรุณารอสักครู่");
            return;
        }
        String name = call.getString("fileName", "");
        String encoded = call.getString("contentBase64", "");
        if (name.isEmpty() || name.length() > 128 || name.equals(".") || name.equals("..") ||
            name.matches(".*[\\\\/\\x00-\\x1f\\x7f\\u202a-\\u202e\\u2066-\\u2069].*") ||
            encoded.length() > 5592408 || !encoded.matches("[A-Za-z0-9+/]*={0,2}")) {
            call.reject("ข้อมูลไฟล์ไม่ถูกต้อง");
            return;
        }
        try {
            byte[] content = Base64.decode(encoded, Base64.NO_WRAP);
            if (content.length > MAX_BYTES || !Base64.encodeToString(content, Base64.NO_WRAP).equals(encoded)) {
                call.reject("ข้อมูลไฟล์ไม่ถูกต้อง");
                return;
            }
            pendingContent = content;
            // Do not persist megabytes of plaintext in Android instance-state Bundles.
            // Process death cancels this export; the owner can download it again.
            call.getData().remove("contentBase64");
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/octet-stream");
            intent.putExtra(Intent.EXTRA_TITLE, name);
            startActivityForResult(call, intent, "saveResult");
        } catch (Exception error) {
            pendingContent = null;
            call.reject("เปิดหน้าบันทึกไฟล์ไม่สำเร็จ กรุณาลองใหม่");
        }
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        byte[] content = pendingContent;
        pendingContent = null;
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject response = new JSObject();
            response.put("saved", false);
            call.resolve(response);
            return;
        }
        if (content == null) {
            call.reject("การบันทึกถูกขัดจังหวะ กรุณาดาวน์โหลดอีกครั้ง");
            return;
        }
        Uri destination = data.getData();
        getBridge().execute(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(destination, "w")) {
                if (output == null) throw new java.io.IOException("No document output stream");
                output.write(content);
                output.flush();
            } catch (Exception error) {
                call.reject("บันทึกไฟล์ไม่สำเร็จ กรุณาลองใหม่");
                return;
            }
            JSObject response = new JSObject();
            response.put("saved", true);
            call.resolve(response);
        });
    }
}
