# rc2 Android build

This is an Android WebView package for the current Potree viewer.

## What is included

- App name: `rc2`
- Package id: `com.pointcloud.rc2`
- Version: `rc2`
- Entry page: `assets/www/examples/viewer.html`
- Bundled viewer assets: `build`, `libs`, `resources`, `pointclouds`
- LAS import remains available through the Android file picker.
- Tablet-oriented display: fullscreen, sensor landscape, and screen-on while the app is open.

The large LAS source files outside this Android project are not bundled into the APK. Import them from device storage when needed.

## Build in Android Studio

1. Open the `android-rc2` folder in Android Studio.
2. Let Gradle sync finish.
3. Build a debug APK from `Build > Build APK(s)`.
4. The APK will be generated under `app/build/outputs/apk/debug/`.

For a release APK, use `Build > Generate Signed Bundle / APK`.

## Command line

If Java, Android SDK, and Gradle are installed:

```powershell
gradle assembleDebug
```

Run the command from this `android-rc2` folder.

You can also run:

```bat
build-debug-apk.bat
```

The generated install file is `app\build\outputs\apk\debug\app-debug.apk`.
