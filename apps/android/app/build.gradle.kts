// PADLAB for Android (W17): a native shell around the PADLAB.Web build. The web app (apps/web/dist) and the
// sound library (sound-library/) are bundled into the APK, so PADLAB works with no internet and no hosting.
import javax.inject.Inject

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val repoRoot: File = rootProject.projectDir.parentFile.parentFile

/** Copies the built web app and the sound library into the APK's assets (www/ and www/sounds/). */
abstract class BundlePadlab : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val webDist: DirectoryProperty

    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val soundLibrary: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val fs: FileSystemOperations

    @TaskAction
    fun bundle() {
        val dist = webDist.get().asFile
        check(File(dist, "index.html").exists()) {
            "apps/web/dist is missing. Build the web app first: pnpm build"
        }
        if (!File(dist, "dsp/padlab_dsp.wasm").exists())
            logger.warn("PADLAB: dsp/padlab_dsp.wasm is missing — the app will have no sound (run pnpm build:dsp).")
        val packs = soundLibrary.get().asFile.listFiles { f -> f.name.endsWith(".pack") }?.size ?: 0
        if (packs == 0)
            logger.warn("PADLAB: sound-library has no .pack files — acoustic instruments won't load (run pnpm soundlib).")
        fs.sync {
            into(outputDir.dir("www"))
            from(dist) { exclude("sw.js") } // the APK serves the app itself; no service worker
            from(soundLibrary) {
                include("manifest.json", "CREDITS.md", "*.pack")
                into("sounds")
            }
        }
    }
}

val bundlePadlab = tasks.register<BundlePadlab>("bundlePadlab") {
    webDist.set(File(repoRoot, "apps/web/dist"))
    soundLibrary.set(File(repoRoot, "sound-library"))
    outputDir.set(layout.buildDirectory.dir("generated/padlab-assets"))
}

android {
    namespace = "com.vrfx.padlab"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.vrfx.padlab"
        minSdk = 29
        targetSdk = 35
        versionCode = (System.getenv("PADLAB_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("PADLAB_VERSION_NAME") ?: "1.0"
    }

    signingConfigs {
        // Sideload key in the repo, so every build installs over the last one and keeps the songs on the
        // tablet. For the Play Store, pass a private upload key through PADLAB_KEYSTORE* (W17 "Later").
        create("padlab") {
            val custom = System.getenv("PADLAB_KEYSTORE")?.takeIf { it.isNotBlank() && File(it).exists() }
            storeFile = if (custom != null) File(custom) else rootProject.file("keystore/padlab-sideload.keystore")
            storePassword = if (custom != null) System.getenv("PADLAB_KEYSTORE_PASSWORD") else "android"
            keyAlias = if (custom != null) (System.getenv("PADLAB_KEY_ALIAS") ?: "padlab") else "padlab"
            keyPassword = if (custom != null) (System.getenv("PADLAB_KEY_PASSWORD") ?: storePassword) else "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("padlab")
        }
        debug {
            signingConfig = signingConfigs.getByName("padlab")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    androidResources {
        // Opus packs and the wasm engine are already compressed; stored as-is they stream straight from the APK.
        noCompress.addAll(listOf("pack", "wasm"))
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(bundlePadlab, BundlePadlab::outputDir)
    }
}
