import { Injectable } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";

export interface AudioCacheScope {
  ownerId: string;
  sessionId: string;
  conversationId: string;
  messageId: string;
  runId?: string;
  chunkId?: string;
  chunkIndex?: number;
}

export interface CachedAudio extends AudioCacheScope {
  audioObjectId: string;
  bytes: Buffer;
  audioSha256: string;
  mime: "audio/wav";
  durationMs: number;
  sampleRate: number;
  createdAt: number;
  chunkDigest?: string;
}

@Injectable()
export class AudioCacheService {
  private readonly cache = new Map<string, CachedAudio>();
  private readonly runChunks = new Map<string, string>();
  private readonly runProgress = new Map<
    string,
    { nextIndex: number; expiresAt: number }
  >();
  private readonly maxItems = 256;
  private readonly maxBytes = 64 * 1024 * 1024;
  private readonly maxObjectBytes = 8 * 1024 * 1024;
  private readonly ttlMs = 15 * 60 * 1000;
  private readonly maxChunksPerRun = 20;
  private totalBytes = 0;

  store(
    bytes: Buffer,
    scope: AudioCacheScope,
    metadata: { durationMs: number; sampleRate: number },
    chunkDigest?: string,
  ): string {
    if (bytes.length === 0 || bytes.length > this.maxObjectBytes) {
      throw new RangeError("Audio object exceeds the in-memory size limit.");
    }
    this.evictExpired();
    while (
      this.cache.size >= this.maxItems ||
      this.totalBytes + bytes.length > this.maxBytes
    ) {
      const oldestKey = this.cache.keys().next().value;
      if (!oldestKey) break;
      this.remove(oldestKey);
    }

    const audioObjectId = randomUUID();
    this.cache.set(audioObjectId, {
      ...scope,
      audioObjectId,
      bytes: Buffer.from(bytes),
      audioSha256: createHash("sha256").update(bytes).digest("hex"),
      mime: "audio/wav",
      durationMs: metadata.durationMs,
      sampleRate: metadata.sampleRate,
      createdAt: Date.now(),
      chunkDigest,
    });
    this.totalBytes += bytes.length;
    return audioObjectId;
  }

  storeRunChunk(
    bytes: Buffer,
    scope: AudioCacheScope & { runId: string; chunkIndex: number },
    metadata: { durationMs: number; sampleRate: number },
  ): string {
    this.evictExpired();
    const now = Date.now();
    for (const [runId, progress] of this.runProgress) {
      if (progress.expiresAt <= now) this.runProgress.delete(runId);
    }
    if (
      !Number.isInteger(scope.chunkIndex) ||
      scope.chunkIndex < 0 ||
      scope.chunkIndex >= this.maxChunksPerRun
    ) {
      throw new RangeError("Audio chunk index is outside the run limit.");
    }
    if (bytes.length === 0 || bytes.length > this.maxObjectBytes) {
      throw new RangeError("Audio object exceeds the in-memory size limit.");
    }
    const slot = `${scope.runId}:${scope.chunkIndex}`;
    const digest = createHash("sha256")
      .update(bytes)
      .update(`|${scope.chunkId}|${metadata.sampleRate}|${metadata.durationMs}`)
      .digest("hex");
    const existingId = this.runChunks.get(slot);
    if (existingId) {
      const existing = this.cache.get(existingId);
      if (existing && existing.chunkDigest === digest) return existingId;
      if (existing) throw new Error("AUDIO_CHUNK_REPLAY_CONFLICT");
      this.runChunks.delete(slot);
    }
    const nextIndex = this.runProgress.get(scope.runId)?.nextIndex ?? 0;
    if (scope.chunkIndex !== nextIndex) {
      throw new RangeError("AUDIO_CHUNK_OUT_OF_ORDER");
    }
    const chunksInRun = [...this.cache.values()].filter(
      (item) => item.runId === scope.runId,
    ).length;
    if (chunksInRun >= this.maxChunksPerRun) {
      throw new RangeError("Audio run chunk limit was reached.");
    }
    const audioObjectId = this.store(bytes, scope, metadata, digest);
    this.runChunks.set(slot, audioObjectId);
    this.runProgress.set(scope.runId, {
      nextIndex: scope.chunkIndex + 1,
      expiresAt: now + this.ttlMs,
    });
    return audioObjectId;
  }

  get(
    audioObjectId: string,
    ownerId: string,
    sessionId: string,
  ): CachedAudio | null {
    this.evictExpired();
    const item = this.cache.get(audioObjectId);
    if (!item || item.ownerId !== ownerId || item.sessionId !== sessionId) {
      return null;
    }
    this.cache.delete(audioObjectId);
    this.cache.set(audioObjectId, item);
    return item;
  }

  delete(audioObjectId: string, ownerId: string, sessionId: string): boolean {
    const item = this.cache.get(audioObjectId);
    if (!item || item.ownerId !== ownerId || item.sessionId !== sessionId) {
      return false;
    }
    this.remove(audioObjectId);
    return true;
  }

  deleteConversation(ownerId: string, conversationId: string): number {
    let deleted = 0;
    const affectedRuns = new Set<string>();
    for (const [key, item] of this.cache) {
      if (item.ownerId === ownerId && item.conversationId === conversationId) {
        if (item.runId) affectedRuns.add(item.runId);
        this.remove(key);
        deleted += 1;
      }
    }
    for (const runId of affectedRuns) {
      if (![...this.cache.values()].some((item) => item.runId === runId)) {
        this.runProgress.delete(runId);
      }
    }
    return deleted;
  }

  private remove(key: string): void {
    const item = this.cache.get(key);
    if (!item) return;
    this.cache.delete(key);
    this.totalBytes -= item.bytes.length;
    if (item.runId !== undefined && item.chunkIndex !== undefined) {
      const slot = `${item.runId}:${item.chunkIndex}`;
      if (this.runChunks.get(slot) === key) this.runChunks.delete(slot);
    }
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, item] of this.cache) {
      if (now - item.createdAt > this.ttlMs) this.remove(key);
    }
  }
}
