export function downloadRelayFile(
  id: string,
  requestJson: (path: string, init: RequestInit) => Promise<unknown>,
  onProgress?: (progress: number) => void,
): Promise<Blob>;
