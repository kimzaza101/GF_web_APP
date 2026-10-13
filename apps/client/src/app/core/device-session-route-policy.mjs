export function requiresPairedDeviceSession(backend, routeUrl) {
  return backend === "local" && !routeUrl.startsWith("/settings");
}
