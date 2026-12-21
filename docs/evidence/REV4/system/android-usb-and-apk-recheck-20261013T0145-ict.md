# Android USB and APK recheck — 2026-10-13 01:45 ICT

- Production Client bundle build, Capacitor Android sync, and Gradle `assembleDebug` succeeded.
- The generated debug APK passed v2 signature verification: [APK](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk). SHA-256: `C53CD74393033E79361402DFB7B143081B5A3CEA6A6873454590B1449A8DEDC5`.
- After restarting the local ADB server, `adb devices -l` still returned no devices. Windows enumerated `iSUPER GAME LINK` and a `2.4G Wireless Mouse`, but no Android/MTP device.
- Result: APK is ready, but install, launch, login, and mobile relay acceptance are blocked before device inspection. No phone settings, credentials, sessions, or app data were changed.
- Machine-readable record: [JSON](android-usb-and-apk-recheck-20261013T0145-ict.json); [SHA-256](android-usb-and-apk-recheck-20261013T0145-ict.json.sha256).
