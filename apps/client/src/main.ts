import { provideAppInitializer, inject, isDevMode } from "@angular/core";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { provideIonicAngular } from "@ionic/angular";
import { bootstrapApplication } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";

import { AppComponent } from "./app/app.component";
import { appRoutes } from "./app/app.routes";
import { NativeAuthLifecycleService } from "./app/core/native-auth-lifecycle.service";
import { RUNTIME_CONFIG } from "./app/core/runtime-config";
import { parseRuntimeConfig } from "./app/core/runtime-config-validation";
import { provideServiceWorker } from "@angular/service-worker";

async function hideNativeSplash(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    await SplashScreen.hide();
  } catch (error: unknown) {
    console.warn("Could not hide the native startup screen.", error);
  }
}

async function bootstrap(): Promise<void> {
  const configUrl = new URL("assets/runtime-config.json", document.baseURI);
  if (Capacitor.isNativePlatform()) {
    // A prior Android WebView session may have a Service Worker cache from an
    // older sideloaded build. Give this packaged config a fresh cache key.
    configUrl.searchParams.set("nativeBuild", String(Date.now()));
    if ("serviceWorker" in navigator) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations.map((registration) => registration.unregister()),
        );
      } catch {
        // Native startup must still load the packaged config if cleanup fails.
      }
    }
  }
  const response = await fetch(configUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("Client runtime config is missing.");
  const runtimeConfig = parseRuntimeConfig(await response.json());

  if (
    typeof window !== "undefined" &&
    window.location.hostname &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    try {
      const parsedApi = new URL(runtimeConfig.apiBaseUrl);
      if (
        parsedApi.hostname === "127.0.0.1" ||
        parsedApi.hostname === "localhost"
      ) {
        parsedApi.hostname = window.location.hostname;
        runtimeConfig.apiBaseUrl = parsedApi.origin;
      }
      const parsedSupa = new URL(runtimeConfig.supabaseUrl);
      if (
        parsedSupa.hostname === "127.0.0.1" ||
        parsedSupa.hostname === "localhost"
      ) {
        parsedSupa.hostname = window.location.hostname;
        runtimeConfig.supabaseUrl = parsedSupa.origin;
      }
    } catch {}
  }

  await bootstrapApplication(AppComponent, {
    providers: [
      { provide: RUNTIME_CONFIG, useValue: runtimeConfig },
      provideIonicAngular(),
      provideRouter(appRoutes),
      provideAppInitializer(() =>
        inject(NativeAuthLifecycleService).initialize(),
      ),
      provideServiceWorker("ngsw-worker.js", {
        enabled: !isDevMode() && !Capacitor.isNativePlatform(),
        registrationStrategy: "registerWhenStable:30000",
      }),
    ],
  });
  document.getElementById("app-startup")?.remove();
  await hideNativeSplash();
}

void bootstrap().catch((error: unknown) => {
  console.error("Client bootstrap failed.", error);
  const startup = document.getElementById("app-startup");
  if (startup) {
    startup.classList.add("is-error");
    startup.setAttribute("role", "alert");
    startup.removeAttribute("aria-live");
    startup.textContent =
      "ตั้งค่าแอปไม่สำเร็จ กรุณาตรวจ runtime config แล้วลองใหม่";
  } else {
    document.body.textContent =
      "ตั้งค่าแอปไม่สำเร็จ กรุณาตรวจ runtime config แล้วลองใหม่";
  }
  requestAnimationFrame(() => void hideNativeSplash());
});
