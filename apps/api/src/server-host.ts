const SYSTEM_LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

export function resolveSystemBindHost(
  configuredHost: string | undefined,
  allowPublicBind = process.env["SYSTEM_ALLOW_PUBLIC_BIND"] === "true",
): string {
  // Hosted containers sit behind the platform's TLS proxy and must listen on all interfaces.
  if (allowPublicBind) return configuredHost?.trim() || "0.0.0.0";
  const host = configuredHost?.trim() || "127.0.0.1";
  if (!SYSTEM_LOOPBACK_HOSTS.has(host.toLowerCase())) {
    throw new Error("System API HOST must resolve to a loopback interface.");
  }
  return host;
}
