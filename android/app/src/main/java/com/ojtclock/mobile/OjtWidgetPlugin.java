package com.ojtclock.mobile;

import android.content.Context;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OjtWidget")
public class OjtWidgetPlugin extends Plugin {
    @PluginMethod
    public void updateSummary(PluginCall call) {
        String remaining = call.getString("remaining");
        String finish = call.getString("finish");
        if (remaining == null || finish == null) {
            call.reject("Remaining hours and expected finish are required.");
            return;
        }

        Context context = getContext();
        context.getSharedPreferences(
            OjtSummaryWidget.PREFERENCES,
            Context.MODE_PRIVATE
        ).edit()
            .putString(OjtSummaryWidget.REMAINING_KEY, remaining)
            .putString(OjtSummaryWidget.FINISH_KEY, finish)
            .apply();
        OjtSummaryWidget.updateAll(context);
        call.resolve();
    }
}
