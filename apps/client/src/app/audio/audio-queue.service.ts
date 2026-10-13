import { Injectable, inject, signal } from "@angular/core";
import type { OnDestroy } from "@angular/core";

import { AudioQueueCore } from "./audio-queue-core";
import type { AudioQueueItem, AudioQueueState } from "./audio-types";
import { LipSyncService } from "./lip-sync.service";

@Injectable({ providedIn: "root" })
export class AudioQueueService implements OnDestroy {
  private readonly lipSync = inject(LipSyncService);
  private readonly core = new AudioQueueCore();

  readonly state = signal<AudioQueueState>("idle");
  readonly currentItem = signal<AudioQueueItem | null>(null);
  readonly queueLength = signal<number>(0);

  private audioElement: HTMLAudioElement | null = null;
  private isProcessing = false;

  constructor() {
    if (typeof window !== "undefined") {
      this.audioElement = new Audio();
      this.audioElement.preload = "auto";
      this.setupAudioListeners();
    }
  }

  enqueue(item: AudioQueueItem): void {
    this.core.enqueue(item);
    this.queueLength.set(this.core.length);
    if (this.state() === "idle") {
      void this.play();
    }
  }

  async play(): Promise<void> {
    if (this.isProcessing) return;

    if (this.state() === "paused" && this.audioElement && this.currentItem()) {
      this.core.onPlay();
      this.syncState();
      this.lipSync.start();
      try {
        await this.audioElement.play();
      } catch (error) {
        this.handlePlaybackFailure(error);
      }
      return;
    }

    if (this.core.length === 0 && !this.currentItem()) {
      this.syncState();
      this.lipSync.stop();
      return;
    }

    this.advanceNext();
  }

  pause(): void {
    if (this.audioElement && this.state() === "playing") {
      this.audioElement.pause();
      this.core.onPause();
      this.syncState();
      this.lipSync.stop();
    }
  }

  stop(): void {
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.currentTime = 0;
    }
    this.core.clear();
    this.core.advanceNext(); // resets to idle
    this.syncState();
    this.lipSync.stop();
  }

  clear(): void {
    this.core.clear();
    this.queueLength.set(0);
  }

  skip(): void {
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.currentTime = 0;
    }
    this.advanceNext();
  }

  /**
   * Section 24: Interrupt Policy
   * Stop current audio, clear pending queue, Lip Sync = 0 immediately.
   */
  interrupt(): void {
    this.core.interrupt();
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.currentTime = 0;
    }
    this.syncState();
    this.lipSync.interrupt();
  }

  getState(): AudioQueueState {
    return this.core.state;
  }

  getQueue(): AudioQueueItem[] {
    return this.core.getQueueSnapshot();
  }

  ngOnDestroy(): void {
    this.interrupt();
    if (this.audioElement) {
      this.audioElement.src = "";
      this.audioElement = null;
    }
  }

  private setupAudioListeners(): void {
    if (!this.audioElement) return;

    this.audioElement.addEventListener("ended", () => {
      this.advanceNext();
    });

    this.audioElement.addEventListener("error", () => {
      // Audio playback failed: advance to avoid hanging speaking state (Resilience Rule 823)
      this.advanceNext();
    });

    this.audioElement.addEventListener("playing", () => {
      this.core.onPlay();
      this.syncState();
      this.lipSync.start();
    });

    this.audioElement.addEventListener("waiting", () => {
      this.state.set("buffering");
    });
  }

  private advanceNext(): void {
    const nextItem = this.core.advanceNext();
    this.syncState();

    if (!nextItem) {
      this.lipSync.stop();
      return;
    }

    if (this.audioElement) {
      this.lipSync.attachAudioElement(this.audioElement);
      this.audioElement.src = nextItem.url;
      this.audioElement.load();
      this.audioElement.play().catch((error: unknown) => {
        this.handlePlaybackFailure(error);
      });
    }
  }

  private handlePlaybackFailure(error: unknown): void {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      this.core.onPlaybackBlocked();
      this.syncState();
      this.lipSync.stop();
      return;
    }
    this.advanceNext();
  }

  private syncState(): void {
    this.state.set(this.core.state);
    this.currentItem.set(this.core.currentItem);
    this.queueLength.set(this.core.length);
  }
}
