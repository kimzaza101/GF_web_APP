import type { AudioQueueItem, AudioQueueState } from "./audio-types";

/**
 * Pure state machine and queue manager for Audio Queue.
 * Zero DOM/browser dependencies so it is testable anywhere.
 */
export class AudioQueueCore {
  private queue: AudioQueueItem[] = [];
  private _state: AudioQueueState = "idle";
  private _currentItem: AudioQueueItem | null = null;

  get state(): AudioQueueState {
    return this._state;
  }

  get currentItem(): AudioQueueItem | null {
    return this._currentItem;
  }

  get length(): number {
    return this.queue.length;
  }

  enqueue(item: AudioQueueItem): void {
    this.queue.push(item);
  }

  advanceNext(): AudioQueueItem | null {
    if (this.queue.length === 0) {
      this._currentItem = null;
      this._state = "idle";
      return null;
    }
    const next = this.queue.shift() ?? null;
    this._currentItem = next;
    this._state = "buffering";
    return next;
  }

  onPlay(): void {
    if (this._currentItem) {
      this._state = "playing";
    }
  }

  onPause(): void {
    if (this._state === "playing") {
      this._state = "paused";
    }
  }

  onPlaybackBlocked(): void {
    if (this._currentItem) this._state = "paused";
  }

  onEnded(): AudioQueueItem | null {
    return this.advanceNext();
  }

  onError(): AudioQueueItem | null {
    // Graceful recovery from playback error: proceed to next
    return this.advanceNext();
  }

  skip(): AudioQueueItem | null {
    return this.advanceNext();
  }

  clear(): void {
    this.queue = [];
  }

  interrupt(): AudioQueueItem[] {
    const cancelled = [...this.queue];
    this.clear();
    this._currentItem = null;
    this._state = "idle";
    return cancelled;
  }

  getQueueSnapshot(): AudioQueueItem[] {
    return [...this.queue];
  }
}
