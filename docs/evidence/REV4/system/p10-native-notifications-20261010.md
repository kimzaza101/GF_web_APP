# Rev4 P10 native local-notification follow-up

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **native local scheduling is implemented for the paired mobile app; G10 is NOT PASSED**.

## Implemented slice

- Added `@capacitor/local-notifications` 8.3.1 and a client adapter that schedules future pending reminders on native devices, reconciles scheduled notifications with the server's pending list, cancels them when fired/cancelled, and clears app-owned schedules on unpair/sign-out.
- Notification title/body are generic so the reminder's private text is not exposed on the lock screen.
- The app checks and requests notification permission when a user creates a reminder. It uses inexact alarms and does not require the Android exact-alarm privilege. The merged Android manifest retains `POST_NOTIFICATIONS` and `RECEIVE_BOOT_COMPLETED`, and omits `SCHEDULE_EXACT_ALARM`.
- Web/PWA remains foreground-only; it checks due reminders while the app is open.

## Verification

- `npm run typecheck`: passed for client and API.
- Production `npm run build`: passed.
- `npm test`: **125/125 passed**; `npm run test:rev4:system`: **34/34 passed**.
- Targeted ESLint and Prettier checks passed for the changed client files.
- Capacitor Android sync found the `@capacitor/local-notifications@8.3.1` plugin.
- Android `:app:assembleDebug --no-daemon` passed. A merged-manifest check confirmed notification and reboot-restore permissions and no exact-alarm permission.
- `npm audit --omit=dev --json`: zero production dependency vulnerabilities.

## Limits

- No physical Android device was attached, so permission prompts, notification display, timing, delivery after reboot, and behavior under Doze/battery restrictions were not exercised. Inexact alarms may be delayed by the operating system.
- Server changes made from another device reach this device's local schedule only when the app next loads/reconciles; no push or realtime reminder sync is implemented.
- Web/PWA notifications while closed are not implemented. These build and manifest checks do not pass G10 or prove delivery on a device.
