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

    buildTypes {
        release {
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
