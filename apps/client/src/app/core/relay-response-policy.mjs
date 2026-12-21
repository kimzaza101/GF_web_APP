const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const AUDIO_CHUNK = new RegExp(
  `^/audio/${ID}/chunks/(?:0|[1-9]\\d{0,1})$`,
  "iu",
);
const FILE_CHUNK = new RegExp(
  `^/system-data/v1/files/${ID}/download-chunks/[0-7]$`,
  "iu",
);

// Larger encrypted results are allowed only for bounded, read-only chunks.
export function isLargeRelayResponseRead(method, path) {
  return method === "GET" && (AUDIO_CHUNK.test(path) || FILE_CHUNK.test(path));
}
