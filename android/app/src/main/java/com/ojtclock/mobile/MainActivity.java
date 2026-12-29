package com.ojtclock.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OjtWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
