import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.gfweb.secretary",
  appName: "AI Personal Secretary",
  webDir: "dist/client/browser",
  // Capacitor's debug logging includes native plugin request/response bodies;
  // secure-storage responses must never be written to Android logcat.
  loggingBehavior: "none",
  plugins: {
    // The UI is always light (pearl white): keep status/gesture bar icons
    // dark even when the phone is in dark mode.
    SystemBars: {
      style: "LIGHT",
    },
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: "#faf4f5",
      showSpinner: true,
      spinnerColor: "#b5263a",
    },
  },
};

export default config;
