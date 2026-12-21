import { Capacitor, registerPlugin } from "@capacitor/core";
import { LOCAL_FILE_MAX_BYTES } from "@secretary/contracts";

const FileDownload = registerPlugin<{
  save(options: {
    fileName: string;
    contentBase64: string;
  }): Promise<{ saved: boolean }>;
}>("FileDownload");

export async function saveDownloadedFile(
  blob: Blob,
  fileName: string,
): Promise<"saved" | "started" | "cancelled"> {
  if (blob.size > LOCAL_FILE_MAX_BYTES) throw new Error("ไฟล์มีขนาดเกิน 4 MiB");
  if (Capacitor.getPlatform() === "android") {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    const result = await FileDownload.save({
      fileName,
      contentBase64: btoa(binary),
    });
    return result.saved ? "saved" : "cancelled";
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return "started";
}
