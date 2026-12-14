plugins {
    id("com.android.application")
}

android {
    namespace = "com.ojtclock.widget"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.ojtclock.widget"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        buildConfigField(
            "String",
            "SITE_URL",
            "\"https://ojt-hours-tracker-olive.vercel.app/\"",
        )
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
