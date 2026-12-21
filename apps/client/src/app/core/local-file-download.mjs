import {
  LocalFileDownloadManifestSchema,
  LocalFileDownloadChunkSchema,
} from "@secretary/contracts";

export async function downloadRelayFile(
  id,
  requestJson,
  onProgress = () => {},
) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      id,
    )
  )
    throw new Error("รหัสไฟล์ไม่ถูกต้อง");
  const abort = new AbortController();
  const base = `/system-data/v1/files/${encodeURIComponent(id)}`;
  const manifest = LocalFileDownloadManifestSchema.parse(
    await requestJson(`${base}/download-manifest`, { signal: abort.signal }),
  );
  if (manifest.file_id !== id)
    throw new Error("ข้อมูลดาวน์โหลดไม่ตรงกับไฟล์ที่เลือก");
  const content = new Uint8Array(manifest.total_bytes);
  let next = 0,
    completed = 0,
    failure = null;
  onProgress(0);
  const worker = async () => {
    try {
      while (!abort.signal.aborted && next < manifest.chunk_count) {
        const index = next++;
        const chunk = LocalFileDownloadChunkSchema.parse(
          await requestJson(`${base}/download-chunks/${index}`, {
            signal: abort.signal,
          }),
        );
        const offset = index * manifest.chunk_bytes;
        if (
          chunk.file_id !== id ||
          chunk.chunk_index !== index ||
          chunk.offset_bytes !== offset ||
          chunk.total_bytes !== manifest.total_bytes
        )
          throw new Error("ลำดับข้อมูลดาวน์โหลดไม่ถูกต้อง");
        const bytes = Uint8Array.from(atob(chunk.content_base64), (value) =>
          value.charCodeAt(0),
        );
        if (
          bytes.length !==
            Math.min(manifest.chunk_bytes, manifest.total_bytes - offset) ||
          toBase64(bytes) !== chunk.content_base64 ||
          (await digest(bytes)) !== chunk.sha256
        )
          throw new Error("ตรวจสอบความถูกต้องของไฟล์ไม่ผ่าน กรุณาลองใหม่");
        content.set(bytes, offset);
        completed += 1;
        onProgress(completed / manifest.chunk_count);
      }
    } catch (error) {
      failure ??= error;
      abort.abort();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(3, manifest.chunk_count) }, worker),
  );
  if (failure !== null) throw failure;
  if ((await digest(content)) !== manifest.sha256)
    throw new Error("ตรวจสอบความถูกต้องของไฟล์ไม่ผ่าน กรุณาลองใหม่");
  onProgress(1);
  return new Blob([content], { type: "application/octet-stream" });
}

function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
async function digest(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}
