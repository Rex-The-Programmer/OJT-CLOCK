# OJT Hours Counter

This is a static single-page app with a Vercel serverless API. Deployed records and settings are stored in a shared Upstash Redis database. Anyone with the deployed site link can view, add, edit, or delete the shared record; do not use it for private information.

If the new deployment finds days saved by the old browser-only version and the online record is empty, it offers an explicit import button. Confirming imports those days into the shared record.

## Deploy to Vercel

1. Add Upstash for Redis from the Vercel Marketplace, create a database on the Free plan, and connect it to this Vercel project. The integration provides `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
2. Alternatively, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` manually for the deployment environment.
3. Import this repository into Vercel and deploy. Vercel serves `index.html` and deploys `api/records.js` as the `/api/records` function.
4. Open the deployed site and confirm it shows that the record is saved online. If storage is not configured, the page displays the setup error instead of silently saving hours only in the browser.

Opening `index.html` directly from disk continues to use that browser's local storage for local/offline use. That data is separate from the deployed shared record.

## Android home-screen widget

The `android` directory is a native Android companion project. Open it in Android Studio, sync Gradle, then build and install the app. To add the widget, long-press the home screen, choose **Widgets**, and select **OJT Clock Widget**.

The widget shows the live shift timer and remaining required hours. It refreshes automatically every 30 minutes; use **Refresh** for an immediate update. Tap the widget to open the deployed site. The site URL is configured in `android/app/build.gradle.kts`.

The widget reads the deployed shared API and is read-only. It cannot access records stored only in a browser's local storage. As with the website, anyone with the deployed site link can access the shared attendance record, so do not store private information there.
