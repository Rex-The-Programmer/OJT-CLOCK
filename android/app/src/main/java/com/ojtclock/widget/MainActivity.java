package com.ojtclock.widget;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_VERTICAL);
        content.setPadding(dp(24), dp(28), dp(24), dp(28));
        content.setBackgroundColor(Color.rgb(243, 246, 251));

        TextView title = new TextView(this);
        title.setText(R.string.main_title);
        title.setTextColor(Color.rgb(23, 36, 58));
        title.setTextSize(28);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        content.addView(title, matchWrap());

        TextView description = new TextView(this);
        description.setText(R.string.main_description);
        description.setTextColor(Color.rgb(74, 88, 110));
        description.setTextSize(16);
        description.setPadding(0, dp(12), 0, 0);
        content.addView(description, matchWrap());

        TextView steps = new TextView(this);
        steps.setText(R.string.main_steps);
        steps.setTextColor(Color.rgb(74, 88, 110));
        steps.setTextSize(14);
        steps.setPadding(0, dp(14), 0, 0);
        content.addView(steps, matchWrap());

        Button openSite = new Button(this);
        openSite.setText(R.string.main_open_site);
        openSite.setOnClickListener(
                view -> startActivity(
                        new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.SITE_URL))));
        LinearLayout.LayoutParams buttonParams = matchWrap();
        buttonParams.topMargin = dp(20);
        content.addView(openSite, buttonParams);

        TextView privacy = new TextView(this);
        privacy.setText(R.string.main_privacy);
        privacy.setTextColor(Color.rgb(113, 128, 150));
        privacy.setTextSize(12);
        privacy.setPadding(0, dp(16), 0, 0);
        content.addView(privacy, matchWrap());

        setContentView(content);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout.LayoutParams matchWrap() {
        return new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
    }
}
