package com.ojtclock.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class OjtSummaryWidget extends AppWidgetProvider {
    static final String PREFERENCES = "ojt_widget_summary";
    static final String REMAINING_KEY = "remaining";
    static final String FINISH_KEY = "finish";

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(
            new ComponentName(context, OjtSummaryWidget.class)
        );
        for (int id : ids) {
            manager.updateAppWidget(id, views(context));
        }
    }

    private static RemoteViews views(Context context) {
        SharedPreferences saved = context.getSharedPreferences(
            PREFERENCES,
            Context.MODE_PRIVATE
        );
        RemoteViews view = new RemoteViews(
            context.getPackageName(),
            R.layout.ojt_summary_widget
        );
        view.setTextViewText(
            R.id.widget_remaining,
            saved.getString(REMAINING_KEY, "Open OJT Clock")
        );
        view.setTextViewText(
            R.id.widget_finish,
            saved.getString(FINISH_KEY, "Not available yet")
        );
        return view;
    }

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager manager,
        int[] appWidgetIds
    ) {
        for (int id : appWidgetIds) {
            manager.updateAppWidget(id, views(context));
        }
    }
}
