package app.gfweb.secretary;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileDownloadPlugin.class);
        registerPlugin(DeviceCalendarPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
