plugins {
    id("com.android.application")
}

android {
    namespace = "com.kayock.pocketcompanion"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.kayock.pocketcompanion"
        minSdk = 26
        targetSdk = 34
        versionCode = 20100
        versionName = "2.1.0-dev1"
    }

    // Development/release signing is supplied only through environment variables so
    // no keystore or password is ever stored in the repository. If the variables
    // are absent, assembleRelease produces an unsigned APK.
    val devStore = System.getenv("POCKET_KEYSTORE_FILE")
    val devAlias = System.getenv("POCKET_KEYSTORE_ALIAS")
    val devStorePass = System.getenv("POCKET_KEYSTORE_PASSWORD")
    val devKeyPass = System.getenv("POCKET_KEY_PASSWORD") ?: devStorePass
    signingConfigs {
        if (!devStore.isNullOrBlank() && !devAlias.isNullOrBlank() && !devStorePass.isNullOrBlank()) {
            create("pocketDev") {
                storeFile = file(devStore)
                storePassword = devStorePass
                keyAlias = devAlias
                keyPassword = devKeyPass
            }
        }
    }

    buildTypes {
        release {
            if (signingConfigs.findByName("pocketDev") != null) {
                signingConfig = signingConfigs.getByName("pocketDev")
            }
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
