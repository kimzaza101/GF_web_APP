import { Injectable, inject, signal } from "@angular/core";
import type { OnDestroy } from "@angular/core";

import { AudioQueueCore } from "./audio-queue-core";
import type { AudioQueueItem, AudioQueueState } from "./audio-types";
import { classifySpeechError } from "./device-speech.mjs";
import { DeviceSpeechService } from "./device-speech.service";
import { LipSyncService } from "./lip-sync.service";

@Injectable({ providedIn: "root" })
export class AudioQueueService implements OnDestroy {
  private readonly lipSync = inject(LipSyncService);
  private readonly deviceSpeech = inject(DeviceSpeechService);
  private readonly core = new AudioQueueCore();

  readonly state = signal<AudioQueueState>("idle");
  readonly currentItem = signal<AudioQueueItem | null>(null);
  readonly queueLength = signal<number>(0);
  /** Last on-device speech failure shown to the user, e.g. no Thai voice. */
  readonly deviceSpeechError = signal<string | null>(null);

  private audioElement: HTMLAudioElement | null = null;
  private isProcessing = false;
  /** Bumped on every on-device utterance so callbacks of cancelled ones are ignored. */
  private speechToken = 0;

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

    const paused = this.currentItem();
    if (this.state() === "paused" && paused?.deviceText !== undefined) {
      // Engines cannot resume mid-utterance on every platform: restart the chunk.
      this.speakOnDevice(paused);
      return;
    }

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
    if (this.isDeviceItem() && this.state() === "playing") {
      this.cancelDeviceSpeech();
      this.core.onPause();
      this.syncState();
      this.lipSync.stop();
      return;
    }
    if (this.audioElement && this.state() === "playing") {
      this.audioElement.pause();
      this.core.onPause();
      this.syncState();
      this.lipSync.stop();
    }
  }

  stop(): void {
    this.cancelDeviceSpeech();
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
    this.cancelDeviceSpeech();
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
    this.cancelDeviceSpeech();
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

    if (nextItem.deviceText !== undefined) {
      this.speakOnDevice(nextItem);
      return;
    }

    if (this.audioElement) {
      this.lipSync.stop(); // leave synthetic mode from a previous device item
      this.lipSync.attachAudioElement(this.audioElement);
      this.audioElement.src = nextItem.url;
      this.audioElement.load();
      this.audioElement.play().catch((error: unknown) => {
        this.handlePlaybackFailure(error);
      });
    }
  }

  private speakOnDevice(item: AudioQueueItem): void {
    const token = ++this.speechToken;
    this.deviceSpeechError.set(null);
    // speechSynthesis gives no audio buffer: speaking state follows start/end.
    this.core.onPlay();
    this.syncState();
    this.lipSync.startSynthetic();
    this.deviceSpeech.speak(item.deviceText ?? "").then(
      () => {
        if (token === this.speechToken) this.advanceNext();
      },
      (error: unknown) => {
        if (token !== this.speechToken) return;
        const kind = classifySpeechError(error);
        if (kind === "blocked") {
          this.core.onPlaybackBlocked();
          this.syncState();
          this.lipSync.stop();
          return;
        }
        if (kind === "unsupported-language") {
          this.interrupt();
          this.deviceSpeechError.set(
            "เครื่องนี้ยังไม่มีเสียงภาษาไทย ติดตั้งได้ในหน้าตั้งค่า",
          );
          return;
        }
        this.advanceNext();
      },
    );
  }

  private isDeviceItem(): boolean {
    return this.core.currentItem?.deviceText !== undefined;
  }

  private cancelDeviceSpeech(): void {
    this.speechToken++;
    if (this.isDeviceItem()) this.deviceSpeech.stop();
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
