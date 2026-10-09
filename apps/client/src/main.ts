import { provideAppInitializer, inject } from "@angular/core";
import { provideIonicAngular } from "@ionic/angular";
import { bootstrapApplication } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";

import { AppComponent } from "./app/app.component";
import { appRoutes } from "./app/app.routes";
import { NativeAuthLifecycleService } from "./app/core/native-auth-lifecycle.service";
import { RUNTIME_CONFIG, type RuntimeConfig } from "./app/core/runtime-config";

async function bootstrap(): Promise<void> {
  const configUrl = new URL("assets/runtime-config.json", document.baseURI);
  const response = await fetch(configUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("Client runtime config is missing.");
  const runtimeConfig = (await response.json()) as RuntimeConfig;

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
    ],
  });
}

void bootstrap().catch((error: unknown) => {
  console.error("Client bootstrap failed.", error);
  document.body.textContent =
    "ตั้งค่าแอปไม่สำเร็จ กรุณาตรวจ runtime config แล้วลองใหม่";
});
