# P08 Android emulator first-launch evidence — 2026-10-11

- Classification: **EMULATOR ONLY**; not physical-device acceptance.
- Emulator: fresh `P08Review_20261011` AVD on D:, Android 37.1 Google Play x86_64, 2,048 MiB guest RAM, newly initialized data partition. The existing AVD/data image was not opened or modified.
- APK: `app.gfweb.secretary` version 1.0, versionCode 1, targetSdk 36. Installation returned `Success`; launcher invocation reached `app.gfweb.secretary/.MainActivity`, PID 4102 remained running, and no app-specific fatal exception appeared in the sampled logcat lines.
- Display: 1080×2400 at density 420. The captured screen shows the Thai sign-in and primary-device pairing forms. It does not prove form submission, native secure-storage persistence, authenticated service calls, Tailscale reachability, or physical-device behavior.
- APK SHA-256: `3189855065832F725D8E935E2692EEF4C78E32AB732B9F020BA51450F42BAA5A`.
- Screenshot SHA-256: `D3C20A409AF70375E43853C14ABF849604596BA107B1BF08850636A67527DFE3`.

![P08 Android emulator first-launch screen](p08-android-emulator-first-launch-20261011.png)
