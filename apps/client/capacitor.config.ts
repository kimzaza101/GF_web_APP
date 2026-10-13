import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.gfweb.secretary",
  appName: "AI Personal Secretary",
  webDir: "dist/client/browser",
  // Capacitor's debug logging includes native plugin request/response bodies;
  // secure-storage responses must never be written to Android logcat.
  loggingBehavior: "none",
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: "#f4f5f8",
      showSpinner: true,
      spinnerColor: "#0054e9",
    },
  },
};

export default config;
