import { Injectable, signal } from "@angular/core";
import type { OnDestroy } from "@angular/core";

import type { LipSyncFrame, LipSyncOptions } from "./audio-types";
import {
  DEFAULT_LIP_SYNC_DEAD_ZONE,
  DEFAULT_LIP_SYNC_SENSITIVITY,
  DEFAULT_LIP_SYNC_SMOOTHING,
  calculateByteRms,
  computeNextMouthOpen,
} from "./lip-sync-math";
import { syntheticSpeechLevel } from "./device-speech.mjs";

@Injectable({ providedIn: "root" })
export class LipSyncService implements OnDestroy {
  /** Reactive signal holding current mouth open value (0.0 .. 1.0) */
  readonly mouthOpen = signal<number>(0);

  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private currentElement: HTMLAudioElement | null = null;
  private animationFrameId: number | null = null;
  private timeDataBuffer: Uint8Array<ArrayBuffer> | null = null;

  private smoothing = DEFAULT_LIP_SYNC_SMOOTHING;
  private deadZone = DEFAULT_LIP_SYNC_DEAD_ZONE;
  private sensitivity = DEFAULT_LIP_SYNC_SENSITIVITY;
  private isActive = false;
  /** Set while on-device TTS speaks: no audio buffer, so animate the mouth. */
  private syntheticStartedAt: number | null = null;

  private frameListeners: Array<(frame: LipSyncFrame) => void> = [];

  configure(options: LipSyncOptions): void {
    if (options.smoothing !== undefined) this.smoothing = options.smoothing;
    if (options.deadZone !== undefined) this.deadZone = options.deadZone;
    if (options.sensitivity !== undefined)
      this.sensitivity = options.sensitivity;
  }

  /**
   * Connect an HTMLAudioElement to the Web Audio AnalyserNode.
   */
  attachAudioElement(audio: HTMLAudioElement): void {
    if (typeof window === "undefined") return;

    if (this.currentElement === audio && this.analyser) {
      return;
    }

    this.detach();
    this.currentElement = audio;

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioContextClass) {
      return;
    }

    if (!this.audioContext || this.audioContext.state === "closed") {
      this.audioContext = new AudioContextClass();
    }

    try {
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.2;

      this.sourceNode = this.audioContext.createMediaElementSource(audio);
      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.audioContext.destination);

      this.timeDataBuffer = new Uint8Array(this.analyser.fftSize);
    } catch {
      // Audio element may already be connected or restricted by CORS
    }
  }

  /**
   * Start sampling audio amplitude and driving lip sync frames.
   */
  start(): void {
    if (this.isActive) return;
    this.isActive = true;

    if (this.audioContext && this.audioContext.state === "suspended") {
      void this.audioContext.resume();
    }

    this.runLoop();
  }

  /**
   * Drive the mouth without audio data, for engines such as speechSynthesis
   * that expose only start/end events.
   */
  startSynthetic(): void {
    this.syntheticStartedAt = performance.now();
    this.start();
  }

  /**
   * Stop driving lip sync and immediately reset mouth to 0.
   */
  stop(): void {
    this.isActive = false;
    this.syntheticStartedAt = null;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.reset();
  }

  /**
   * Immediately close mouth on interruption or audio pause/stop.
   */
  reset(): void {
    this.mouthOpen.set(0);
    this.notifyFrame(0);
  }

  interrupt(): void {
    this.stop();
  }

  /**
   * Register listener for frame updates (CharacterController hook).
   */
  onFrame(listener: (frame: LipSyncFrame) => void): () => void {
    this.frameListeners.push(listener);
    return () => {
      this.frameListeners = this.frameListeners.filter((l) => l !== listener);
    };
  }

  detach(): void {
    this.stop();
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    this.currentElement = null;
  }

  ngOnDestroy(): void {
    this.detach();
    if (this.audioContext && this.audioContext.state !== "closed") {
      void this.audioContext.close();
      this.audioContext = null;
    }
  }

  private runLoop = (): void => {
    if (!this.isActive) return;

    let rawRms = 0;
    if (this.syntheticStartedAt !== null) {
      rawRms = syntheticSpeechLevel(
        performance.now() - this.syntheticStartedAt,
      );
    } else if (this.analyser && this.timeDataBuffer) {
      this.analyser.getByteTimeDomainData(this.timeDataBuffer);
      rawRms = calculateByteRms(this.timeDataBuffer);
    }

    const previous = this.mouthOpen();
    const next = computeNextMouthOpen(
      previous,
      rawRms,
      this.deadZone,
      this.smoothing,
      this.sensitivity,
    );

    this.mouthOpen.set(next);
    this.notifyFrame(next);

    this.animationFrameId = requestAnimationFrame(this.runLoop);
  };

  private notifyFrame(value: number): void {
    const frame: LipSyncFrame = {
      mouthOpen: value,
      timestamp: performance.now(),
    };
    for (const listener of this.frameListeners) {
      listener(frame);
    }
  }
}
