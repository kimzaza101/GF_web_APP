const MAX_PROVIDER_JSON_BYTES = 1024 * 1024;

export async function readBoundedJson(
  response: Response,
): Promise<Record<string, unknown>> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_PROVIDER_JSON_BYTES
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("External read response exceeded the 1 MiB limit.");
  }

  const mediaType = response.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json" && !mediaType?.endsWith("+json")) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("External read response was not JSON.");
  }

  if (!response.body) throw new Error("External read response had no body.");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_PROVIDER_JSON_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error("External read response exceeded the 1 MiB limit.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks, totalBytes).toString("utf8"));
  } catch {
    throw new Error("External read response contained invalid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("External read response was not an object.");
  }
  return value as Record<string, unknown>;
}
