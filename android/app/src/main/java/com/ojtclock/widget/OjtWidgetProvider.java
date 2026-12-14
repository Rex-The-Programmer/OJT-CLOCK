package com.ojtclock.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Log;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public final class OjtWidgetProvider extends AppWidgetProvider {
    private static final String TAG = "OjtClockWidget";
    private static final String ACTION_REFRESH = "com.ojtclock.widget.REFRESH";
    private static final DateTimeFormatter CLOCK_FORMAT =
            DateTimeFormatter.ofPattern("h:mm a", Locale.getDefault());

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION_REFRESH.equals(action)
                || AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(action)) {
            int[] ids = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS);
            if (ids == null || ids.length == 0) {
                ids = AppWidgetManager.getInstance(context).getAppWidgetIds(
                        new ComponentName(context, OjtWidgetProvider.class));
            }
            refresh(context, ids);
            return;
        }
        super.onReceive(context, intent);
    }

    private void refresh(Context context, int[] ids) {
        if (ids.length == 0) return;

        PendingResult pendingResult = goAsync();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : ids) {
            RemoteViews loading = baseViews(context, id);
            loading.setTextViewText(
                    R.id.widget_status,
                    context.getString(R.string.widget_loading));
            manager.updateAppWidget(id, loading);
        }

        Thread worker = new Thread(() -> {
            try {
                Summary summary = fetchSummary();
                for (int id : ids) {
                    manager.updateAppWidget(id, render(context, id, summary));
                }
            } catch (Exception error) {
                Log.e(TAG, "Unable to refresh the OJT Clock widget", error);
                for (int id : ids) {
                    RemoteViews views = baseViews(context, id);
                    views.setTextViewText(
                            R.id.widget_status,
                            context.getString(R.string.widget_error));
                    views.setChronometer(
                            R.id.widget_timer,
                            SystemClock.elapsedRealtime(),
                            "%s",
                            false);
                    views.setTextViewText(R.id.widget_timer, context.getString(R.string.widget_off_duty));
                    views.setTextViewText(R.id.widget_remaining, "--");
                    views.setProgressBar(R.id.widget_progress, 100, 0, false);
                    views.setTextViewText(R.id.widget_progress_text, "");
                    manager.updateAppWidget(id, views);
                }
            } finally {
                pendingResult.finish();
            }
        }, "ojt-clock-widget-refresh");
        worker.start();
    }

    private static RemoteViews baseViews(Context context, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ojt_widget);
        Intent openSite = new Intent(
                Intent.ACTION_VIEW,
                Uri.parse(BuildConfig.SITE_URL));
        PendingIntent openPendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId,
                openSite,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent refresh = new Intent(context, OjtWidgetProvider.class)
                .setAction(ACTION_REFRESH);
        PendingIntent refreshPendingIntent = PendingIntent.getBroadcast(
                context,
                appWidgetId,
                refresh,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, openPendingIntent);
        views.setOnClickPendingIntent(R.id.widget_refresh, refreshPendingIntent);
        return views;
    }

    private static RemoteViews render(Context context, int appWidgetId, Summary summary) {
        RemoteViews views = baseViews(context, appWidgetId);
        if (summary.onDuty) {
            String startedAt = CLOCK_FORMAT.format(
                    Instant.ofEpochMilli(summary.shiftStart).atZone(ZoneId.systemDefault()));
            views.setTextViewText(
                    R.id.widget_status,
                    context.getString(R.string.widget_on_duty_format, startedAt));
            long elapsed = Math.max(0, System.currentTimeMillis() - summary.shiftStart);
            views.setChronometer(
                    R.id.widget_timer,
                    SystemClock.elapsedRealtime() - elapsed,
                    "%s",
                    true);
        } else {
            views.setTextViewText(
                    R.id.widget_status,
                    context.getString(R.string.widget_off_duty));
            views.setChronometer(
                    R.id.widget_timer,
                    SystemClock.elapsedRealtime(),
                    "%s",
                    false);
            views.setTextViewText(R.id.widget_timer, context.getString(R.string.widget_off_duty));
        }

        views.setTextViewText(
                R.id.widget_remaining,
                context.getString(
                        R.string.widget_remaining_format,
                        formatMinutes(summary.remainingMinutes)));
        views.setProgressBar(R.id.widget_progress, 100, summary.progressPercent, false);
        views.setTextViewText(
                R.id.widget_progress_text,
                context.getString(
                        R.string.widget_progress_format,
                        formatMinutes(summary.totalMinutes),
                        formatMinutes(summary.requiredMinutes)));
        return views;
    }

    private static Summary fetchSummary() throws Exception {
        String baseUrl = BuildConfig.SITE_URL.endsWith("/")
                ? BuildConfig.SITE_URL
                : BuildConfig.SITE_URL + "/";
        HttpURLConnection connection =
                (HttpURLConnection) new URL(baseUrl + "api/records").openConnection();
        connection.setRequestMethod("GET");
        connection.setConnectTimeout(5000);
        connection.setReadTimeout(5000);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Cache-Control", "no-cache");

        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IOException("Attendance service returned HTTP " + status);
            }

            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    body.append(line);
                }
            }
            return summarize(new JSONObject(body.toString()).getJSONArray("records"));
        } finally {
            connection.disconnect();
        }
    }

    private static Summary summarize(JSONArray records) throws Exception {
        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        long nowMillis = System.currentTimeMillis();
        double requiredHours = 486;
        int workWeek = 5;
        boolean automatic = false;
        String shift = "8-5";
        String since = "";
        Set<String> skippedDates = new HashSet<>();
        Set<String> loggedDates = new HashSet<>();
        double loggedMinutes = 0;
        JSONObject live = null;

        for (int i = 0; i < records.length(); i++) {
            JSONObject record = records.optJSONObject(i);
            if (record == null) continue;

            String id = record.optString("id", "");
            if ("settings".equals(id)) {
                requiredHours = Math.max(0, record.optDouble("req", requiredHours));
                workWeek = record.optInt("week", workWeek);
                automatic = record.optBoolean("auto", false);
                shift = record.optString("shift", shift);
                since = record.optString("since", "");
                JSONArray skipped = record.optJSONArray("skip");
                if (skipped != null) {
                    for (int j = 0; j < skipped.length(); j++) {
                        String date = skipped.optString(j, "");
                        if (!date.isEmpty()) skippedDates.add(date);
                    }
                }
                continue;
            }
            if ("live".equals(id)) {
                live = record;
                continue;
            }

            String date = record.optString("date", "");
            double worked = workedMinutes(record);
            if (!date.isEmpty()) {
                loggedMinutes += worked;
                loggedDates.add(date);
            }
        }

        long shiftStart = live == null ? 0 : live.optLong("start", 0);
        double breakMinutes = live == null ? 0 : Math.max(0, live.optDouble("brk", 0));
        if (shiftStart <= 0 && automatic && shouldStartAutomaticShift(
                today, now, since, workWeek, shift, skippedDates, loggedDates)) {
            int startHour = "10-7".equals(shift) ? 10 : 8;
            shiftStart = today.atTime(startHour, 0)
                    .atZone(ZoneId.systemDefault())
                    .toInstant()
                    .toEpochMilli();
            breakMinutes = 60;
        }

        boolean onDuty = shiftStart > 0 && shiftStart <= nowMillis;
        double activeMinutes = 0;
        if (onDuty) {
            double elapsed = Math.max(0, (nowMillis - shiftStart) / 60000.0);
            activeMinutes = Math.max(
                    0,
                    elapsed - Math.min(breakMinutes, Math.max(0, elapsed - 240)));
        }

        double totalMinutes = loggedMinutes + activeMinutes;
        double requiredMinutes = requiredHours * 60;
        double remainingMinutes = Math.max(0, requiredMinutes - totalMinutes);
        int progress = requiredMinutes <= 0
                ? 100
                : (int) Math.round(Math.min(1, totalMinutes / requiredMinutes) * 100);
        return new Summary(
                shiftStart,
                onDuty,
                totalMinutes,
                requiredMinutes,
                remainingMinutes,
                progress);
    }

    private static boolean shouldStartAutomaticShift(
            LocalDate today,
            LocalDateTime now,
            String since,
            int workWeek,
            String shift,
            Set<String> skippedDates,
            Set<String> loggedDates) {
        String todayString = today.toString();
        if (since.isEmpty()
                || todayString.compareTo(since) < 0
                || skippedDates.contains(todayString)
                || loggedDates.contains(todayString)) {
            return false;
        }

        DayOfWeek weekday = today.getDayOfWeek();
        if (weekday == DayOfWeek.SUNDAY
                || (weekday == DayOfWeek.SATURDAY && workWeek != 6)) {
            return false;
        }

        int startHour = "10-7".equals(shift) ? 10 : 8;
        int endHour = "10-7".equals(shift) ? 19 : 17;
        return !now.toLocalTime().isBefore(LocalTime.of(startHour, 0))
                && now.toLocalTime().isBefore(LocalTime.of(endHour, 0));
    }

    private static double workedMinutes(JSONObject record) {
        try {
            LocalTime start = LocalTime.parse(record.getString("tin"));
            LocalTime end = LocalTime.parse(record.getString("tout"));
            double minutes = Duration.between(start, end).toMinutes();
            if (minutes < 0) minutes += 24 * 60;
            return Math.max(0, minutes - Math.max(0, record.optDouble("brk", 0)));
        } catch (DateTimeParseException | org.json.JSONException error) {
            return 0;
        }
    }

    private static String formatMinutes(double minutes) {
        long rounded = Math.max(0, Math.round(minutes));
        return (rounded / 60) + "h " + String.format(
                Locale.getDefault(),
                "%02dm",
                rounded % 60);
    }

    private static final class Summary {
        final long shiftStart;
        final boolean onDuty;
        final double totalMinutes;
        final double requiredMinutes;
        final double remainingMinutes;
        final int progressPercent;

        Summary(
                long shiftStart,
                boolean onDuty,
                double totalMinutes,
                double requiredMinutes,
                double remainingMinutes,
                int progressPercent) {
            this.shiftStart = shiftStart;
            this.onDuty = onDuty;
            this.totalMinutes = totalMinutes;
            this.requiredMinutes = requiredMinutes;
            this.remainingMinutes = remainingMinutes;
            this.progressPercent = progressPercent;
        }
    }
}
