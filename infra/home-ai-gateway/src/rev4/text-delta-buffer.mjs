/** Bound token-sized events without delaying the first visible text. */
export class TextDeltaBuffer {
  constructor(emit, { signal = null, waitMs = 200, maxCharacters = 256 } = {}) {
    this.emit = emit;
    this.signal = signal;
    this.waitMs = waitMs;
    this.maxCharacters = maxCharacters;
    this.pending = "";
    this.first = true;
    this.timer = null;
    this.failure = null;
    this.disposed = false;
    this.abort = () => this.dispose();
    signal?.addEventListener("abort", this.abort, { once: true });
    if (signal?.aborted) this.dispose();
  }

  push(text) {
    if (this.disposed) return;
    if (this.failure) throw this.failure;
    if (!text) return;
    if (this.first) {
      this.first = false;
      this.emit(text);
      return;
    }
    // Keep an already-valid large model chunk separate from the pending tail.
    if (this.pending.length + text.length > this.maxCharacters) this.flush();
    this.pending += text;
    if (this.pending.length >= this.maxCharacters) {
      this.flush();
    } else if (this.timer === null) {
      this.timer = setTimeout(() => {
        this.timer = null;
        try {
          this.flush();
        } catch (error) {
          // Surface timer callback failures inside the run's normal try/catch.
          this.failure = error;
        }
      }, this.waitMs);
    }
  }

  flush() {
    if (this.disposed) return;
    if (this.failure) throw this.failure;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.disposed || this.signal?.aborted || !this.pending) return;
    const text = this.pending;
    this.pending = "";
    this.emit(text);
  }

  dispose() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = "";
    this.disposed = true;
    this.signal?.removeEventListener("abort", this.abort);
  }
}
