plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.roborazzi)
}

// Firebase's google-services.json (push) comes from CI's secrets, as for the Capacitor app.
// Without it the app builds and runs; only push stays off.
if (file("google-services.json").exists()) {
    apply(plugin = libs.plugins.google.services.get().pluginId)
}

// The server the app talks to and whose https links open it (app links, verified by /.well-known/assetlinks.json).
// LINEDESK_APP_URL builds it against another server (staging, a dev preview).
val appUrl: String = System.getenv("LINEDESK_APP_URL") ?: "https://app.linedesk.ai"
val appHost: String = appUrl.substringAfter("://").substringBefore("/").substringBefore(":")

android {
    // The same application id as the Capacitor app (apps/mobile/android), which this app replaces later.
    namespace = "ai.linedesk.app"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "ai.linedesk.app"
        minSdk = 29
        targetSdk = 36
        // CI sets the build number (it only goes up) and the version people see, as for the Capacitor app.
        versionCode = (System.getenv("LINEDESK_BUILD_NUMBER") ?: "1").toInt()
        versionName = System.getenv("LINEDESK_VERSION") ?: "2.0.0"
        buildConfigField("String", "SERVER_URL", "\"$appUrl\"")
        manifestPlaceholders["appHost"] = appHost
    }

    // The upload key (CI's secrets, as for the Capacitor app; Play App Signing re-signs for the store). Without
    // ANDROID_KEYSTORE_FILE the release build stays unsigned (pull requests, local builds).
    val keystore = System.getenv("ANDROID_KEYSTORE_FILE")
    signingConfigs {
        if (keystore != null) {
            create("upload") {
                storeFile = file(keystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = "upload"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (keystore != null) signingConfig = signingConfigs.getByName("upload")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all { it.maxHeapSize = "4g" }
        }
    }
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        optIn.addAll(
            "androidx.compose.material3.ExperimentalMaterial3Api",
            "androidx.compose.material3.ExperimentalMaterial3ExpressiveApi",
        )
    }
}

roborazzi {
    outputDir.set(file("screenshots"))
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.compose.icons.extended)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.activity.compose)
    implementation(libs.core.ktx)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.process)
    implementation(libs.coroutines.android)
    implementation(libs.serialization.json)
    implementation(libs.okhttp)
    implementation(libs.livekit)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.datasource.okhttp)
    implementation(libs.browser)
    implementation(libs.fragment)
    implementation(libs.webkit)
    implementation(libs.firebase.messaging)
    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    testImplementation(libs.junit)
    testImplementation(libs.androidx.test.junit)
}
