# OJT Hours Counter

OJT Hours Counter is a static web app with an installable mobile web app and Capacitor projects for Android and iOS. Attendance, settings, photos, and descriptions remain local to each device; there is no cloud sync.

## Web app

Serve the repository over HTTPS (or localhost during development) and open `index.html`. Use the browser's **Install app** or **Add to Home Screen** action to install the mobile web app. The overview includes a compact summary of remaining hours and expected finish.

## Android and iOS apps

Requirements: Node.js 22+, npm, Android Studio/Android SDK for Android, and macOS with Xcode for iOS.

```sh
npm install
npm run mobile:sync
npm run android:open
npm run ios:open
```

In Android Studio, build and run the `android` project. On macOS, open the iOS project and select the `App` target to run it. Before signing iOS builds, register the `group.com.ojtclock.mobile` App Group for the app and widget extension bundle identifiers.

## Home-screen widgets

The Android `OJT summary` widget and iOS `OJT summary` WidgetKit extension show remaining hours and expected finish. Add the widget from the device's home-screen widget picker. The app updates the widget's local snapshot while open; the widget does not receive attendance details, photos, descriptions, or the Gemini API key.

## Data and backups

Data is saved in the current browser or app container and does not sync between devices. In **Settings → Back up your data**, export a JSON backup containing saved records, settings, photos, day descriptions, task labels, and the journal form. Import replaces the data currently saved on that device. The Gemini API key is stored separately in local storage and is excluded from backups and the widget snapshot.
