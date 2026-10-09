import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";

export interface CachedAudio {
  audioObjectId: string;
  bytes: Buffer;
  mime: string;
  durationMs?: number;
  sampleRate?: number;
  createdAt: number;
}

@Injectable()
export class AudioCacheService {
  private readonly cache = new Map<string, CachedAudio>();
  private readonly maxItems = 1000;
  private readonly ttlMs = 15 * 60 * 1000; // 15 minutes retention

  store(bytes: Buffer, metadata: { mime?: string; durationMs?: number; sampleRate?: number } = {}): string {
    this.evictExpired();

    if (this.cache.size >= this.maxItems) {
      // Evict oldest
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }

    const audioObjectId = randomUUID();
    this.cache.set(audioObjectId, {
      audioObjectId,
      bytes,
      mime: metadata.mime || "audio/wav",
      durationMs: metadata.durationMs,
      sampleRate: metadata.sampleRate || 24000,
      createdAt: Date.now(),
    });

    return audioObjectId;
  }

  get(audioObjectId: string): CachedAudio | null {
    const item = this.cache.get(audioObjectId);
    if (!item) return null;
    if (Date.now() - item.createdAt > this.ttlMs) {
      this.cache.delete(audioObjectId);
      return null;
    }
    return item;
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, item] of this.cache.entries()) {
      if (now - item.createdAt > this.ttlMs) {
        this.cache.delete(key);
      }
    }
  }
}
