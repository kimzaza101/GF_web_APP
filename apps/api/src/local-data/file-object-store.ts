import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Byte storage for local files; rows in `local_files` hold only the path. */
export interface FileObjectStore {
  put(path: string, content: Buffer): Promise<void>;
  get(path: string): Promise<Buffer>;
  remove(path: string): Promise<void>;
}

/** Private Supabase Storage bucket, reached with the server-only secret key. */
export class SupabaseFileObjectStore implements FileObjectStore {
  private client: SupabaseClient | null = null;

  public constructor(private readonly bucket = "local-files") {}

  public async put(path: string, content: Buffer): Promise<void> {
    const { error } = await this.storage().upload(path, content, {
      contentType: "application/octet-stream",
      upsert: false,
    });
    if (error) throw new Error("LOCAL_FILE_STORAGE_WRITE_FAILED");
  }

  public async get(path: string): Promise<Buffer> {
    const { data, error } = await this.storage().download(path);
    if (error || !data) throw new Error("LOCAL_FILE_STORAGE_READ_FAILED");
    return Buffer.from(await data.arrayBuffer());
  }

  public async remove(path: string): Promise<void> {
    const { error } = await this.storage().remove([path]);
    if (error) throw new Error("LOCAL_FILE_STORAGE_DELETE_FAILED");
  }

  private storage() {
    if (!this.client) {
      const url = process.env.SUPABASE_URL;
      const key = process.env.SUPABASE_SECRET_KEY;
      if (!url || !key) throw new Error("LOCAL_FILE_STORAGE_UNAVAILABLE");
      this.client = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return this.client.storage.from(this.bucket);
  }
}
