# Login and local TTS check — 2026-10-13 07:00 ICT

- Production runtime config returned HTTP 200 and targets the expected Supabase project and Vercel relay. Email Auth is enabled, public signup is disabled, and SQLite on the PC remains the configured data backend.
- Supabase Auth health returned HTTP 200. The unauthenticated relay endpoint returned its expected `401 authentication_required` response. These checks establish service reachability, not a successful Owner password sign-in or authenticated PC pairing.
- The local API and Node Gateway report ready; the `GFWebAppLocalSystem` scheduled task is running. The API's Supabase project host matches Production.
- No physical Android device is currently visible to ADB, and no fresh Owner credentials were entered. The exact login failure therefore remains unclassified; it may be the Auth step or the post-login device-pairing step.
- The standalone offline F5 Thai smoke passed in 2.922 seconds and produced temporary non-silent 24 kHz PCM; no sample was saved. Its TTS listeners were closed afterward and no Ollama model remained resident. This does not prove app playback, lip sync, or concurrent model/TTS capacity; Audio stays disabled.
