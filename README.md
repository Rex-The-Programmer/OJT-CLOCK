# OJT Hours Counter

This is a static single-page app with a Vercel serverless API. Deployed records and settings are stored in a shared Upstash Redis database. Anyone with the deployed site link can view, add, edit, or delete the shared record; do not use it for private information.

If the new deployment finds days saved by the old browser-only version and the online record is empty, it offers an explicit import button. Confirming imports those days into the shared record.

## Deploy to Vercel

1. Create an Upstash Redis database from the Vercel Marketplace and connect it to this Vercel project.
2. Ensure the project has `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` set for the deployment environment.
3. Import this repository into Vercel and deploy. Vercel serves `index.html` and deploys `api/records.js` as the `/api/records` function.
4. Open the deployed site and confirm it shows that the record is saved online. If storage is not configured, the page displays the setup error instead of silently saving hours only in the browser.

Opening `index.html` directly from disk continues to use that browser's local storage for local/offline use. That data is separate from the deployed shared record.
