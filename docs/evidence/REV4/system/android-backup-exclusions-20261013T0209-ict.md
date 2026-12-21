# Android backup exclusions — 2026-10-13 02:09 ICT

- Kept normal app-data backup enabled, while excluding only the two SharedPreferences files used by native secure storage and the legacy Capacitor auth-token migration path: `WSSecureStorageSharedPreferences.xml` and `CapacitorStorage.xml`.
- Added exclusions for cloud backup and device-to-device transfer through Android 12+ `data-extraction-rules`, plus `full-backup-content` rules for Android 11 and lower. The merged debug manifest references both rule files.
- `:app:assembleDebug` and `:app:assembleRelease` passed using `E:\AndroidSDK` and a D:-resident Gradle cache. `aapt`/`aapt2 dump xmltree` on both built APKs confirmed all four Android 12+ exclusions and both legacy exclusions are packaged. Debug APK SHA-256: `3B771E081E8BC8BC4377CF6E3F467A2D3E6C0D7351A1659C9B9FE96AD3B56E03`; unsigned release APK SHA-256: `E46A2BE4347A2415B9889F2EB8987B7AB44A87BFA5C0AA3B9C978BD9F7CFE827`.
- Physical installation remains unverified: `adb devices -l` listed no device. Windows PnP showed generic USB Composite entries and the virtual spacedesk device, but no Android/MTP entry. No install or phone data was touched.

The rules follow Android's version-specific backup configuration: [Android Auto Backup](https://developer.android.com/identity/data/autobackup).
