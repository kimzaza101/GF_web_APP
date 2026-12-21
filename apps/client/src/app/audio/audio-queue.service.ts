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
  private playbackGeneration = 0;
  private audioListeners: Array<{
    audio: HTMLAudioElement;
    type: string;
    listener: EventListener;
  }> = [];

  constructor() {
    if (typeof window !== "undefined") {
      this.audioElement = new Audio();
      this.audioElement.preload = "auto";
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
      const generation = ++this.playbackGeneration;
      this.bindAudioListeners(generation);
      this.core.onPlay();
      this.syncState();
      this.lipSync.start();
      try {
        await this.audioElement.play();
      } catch (error) {
        this.handlePlaybackFailure(error, generation);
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
      this.playbackGeneration += 1;
      this.removeAudioListeners();
      this.audioElement.pause();
      this.core.onPause();
      this.syncState();
      this.lipSync.stop();
    }
  }

  stop(): void {
    this.playbackGeneration += 1;
    this.removeAudioListeners();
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
    this.advanceNext();
  }

  /**
   * Section 24: Interrupt Policy
   * Stop current audio, clear pending queue, Lip Sync = 0 immediately.
   */
  interrupt(): void {
    this.playbackGeneration += 1;
    this.removeAudioListeners();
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

  private bindAudioListeners(generation: number): void {
    const audio = this.audioElement;
    if (!audio) return;

    this.removeAudioListeners();
    const isCurrentPlayback = () =>
      this.playbackGeneration === generation && this.audioElement === audio;
    const listen = (type: string, listener: EventListener) => {
      audio.addEventListener(type, listener);
      this.audioListeners.push({ audio, type, listener });
    };

    listen("ended", () => {
      if (isCurrentPlayback()) this.advanceNext();
    });

    listen("error", () => {
      // A retired media element must not advance the replacement playback.
      if (isCurrentPlayback()) this.advanceNext();
    });

    listen("playing", () => {
      if (!isCurrentPlayback()) return;
      this.core.onPlay();
      this.syncState();
      this.lipSync.start();
    });

    listen("waiting", () => {
      if (isCurrentPlayback()) this.state.set("buffering");
    });
  }

  private removeAudioListeners(): void {
    for (const { audio, type, listener } of this.audioListeners) {
      audio.removeEventListener(type, listener);
    }
    this.audioListeners = [];
  }

  private advanceNext(): void {
    const generation = ++this.playbackGeneration;
    this.removeAudioListeners();
    const previousAudio = this.audioElement;
    previousAudio?.pause();
    if (previousAudio) previousAudio.currentTime = 0;

    const nextItem = this.core.advanceNext();
    this.syncState();

    if (!nextItem) {
      this.lipSync.stop();
      return;
    }

    if (this.audioElement) {
      // Give each queue item its own media target so late DOM events from an
      // interrupted item cannot be delivered to listeners for the next item.
      const audio = new Audio();
      audio.preload = "auto";
      this.audioElement = audio;
      this.bindAudioListeners(generation);
      this.lipSync.attachAudioElement(audio);
      audio.src = nextItem.url;
      audio.load();
      audio.play().catch((error: unknown) => {
        this.handlePlaybackFailure(error, generation);
      });
    }
  }

  private handlePlaybackFailure(error: unknown, generation: number): void {
    if (generation !== this.playbackGeneration) return;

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
