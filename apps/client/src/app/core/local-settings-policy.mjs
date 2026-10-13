export function canShowBusinessSettings(backend, sessionReady, paired) {
  return backend !== "local" || (sessionReady && paired);
}
