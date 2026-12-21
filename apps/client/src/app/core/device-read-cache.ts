/** Read replicas only. Writes and version checks always go to System. */
export interface ReadCacheStorage {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}

interface Entry {
  key: string;
  savedAt: number;
  value: unknown;
}

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REVALIDATE_MS = 30_000;
const MAX_ENTRIES = 24;
const MAX_BYTES = 512 * 1024;

export class ReadSupersededError extends Error {
  constructor() {
    super("ข้อมูลเปลี่ยนระหว่างโหลด โปรดลองอีกครั้ง");
  }
}

export class DeviceReadCache {
  private scope: string | null = null;
  private expiresAt = 0;
  private epoch = 0;
  private entries = new Map<string, Entry>();
  private versions = new Map<string, number>();
  private pending = new Map<string, Promise<unknown>>();
  private restoration: Promise<void> | null = null;
  private writes: Promise<void> = Promise.resolve();
  private readonly resetListeners = new Set<() => void>();

  constructor(
    private readonly storage: ReadCacheStorage | null,
    private readonly now = Date.now,
  ) {}

  async setScope(scope: string | null, expiresAt = 0): Promise<void> {
    if (scope !== null && scope === this.scope) {
      this.expiresAt = expiresAt;
      return;
    }
    const previous = this.scope;
    this.scope = scope;
    this.expiresAt = expiresAt;
    this.epoch++;
    this.entries.clear();
    this.versions.clear();
    this.pending.clear();
    this.restoration = null;
    for (const reset of this.resetListeners) reset();
    // Serialize removal behind any in-progress encrypted write. A revoked
    // session must not regain its disk cache from a late response.
    if (previous || !scope) {
      this.writes = this.writes
        .catch(() => undefined)
        .then(() => this.storage?.remove());
      await this.writes.catch(() => undefined);
    }
  }

  onReset(reset: () => void): void {
    this.resetListeners.add(reset);
  }

  invalidate(collection: string): void {
    this.versions.set(collection, (this.versions.get(collection) ?? 0) + 1);
    for (const key of this.entries.keys()) {
      if (key.split(":", 1)[0] === collection) this.entries.delete(key);
    }
    this.persist();
  }

  async read<T>(options: {
    key: string;
    load: () => Promise<unknown>;
    parse: (value: unknown) => T;
    apply: (value: T) => void;
    onRefreshError?: (error: unknown) => void;
    force?: boolean;
  }): Promise<T> {
    const epoch = this.epoch;
    const collection = options.key.split(":", 1)[0];
    const version = this.versions.get(collection) ?? 0;
    const current = () =>
      epoch === this.epoch && version === (this.versions.get(collection) ?? 0);
    await this.restore();
    if (!current()) throw new ReadSupersededError();

    const refresh = async (): Promise<T> => {
      const pendingKey = `${epoch}:${version}:${options.key}`;
      let pending = this.pending.get(pendingKey);
      if (!pending) {
        pending = options.load().then(options.parse);
        this.pending.set(pendingKey, pending);
      }
      try {
        const value = (await pending) as T;
        if (!current()) throw new ReadSupersededError();
        if (this.active()) {
          this.entries.delete(options.key);
          this.entries.set(options.key, {
            key: options.key,
            savedAt: this.now(),
            value: structuredClone(value),
          });
          this.persist();
        }
        options.apply(structuredClone(value));
        return value;
      } finally {
        if (this.pending.get(pendingKey) === pending)
          this.pending.delete(pendingKey);
      }
    };

    const entry = this.active() ? this.entries.get(options.key) : undefined;
    if (entry && !options.force && this.validTime(entry.savedAt)) {
      try {
        const value = options.parse(structuredClone(entry.value));
        options.apply(value);
        if (this.now() - entry.savedAt >= REVALIDATE_MS) {
          void refresh().catch((error: unknown) => {
            if (current() && !(error instanceof ReadSupersededError))
              options.onRefreshError?.(error);
          });
        }
        return value;
      } catch {
        this.entries.delete(options.key);
      }
    }
    return refresh();
  }

  private active(): boolean {
    return this.scope !== null && this.expiresAt > this.now();
  }

  private validTime(savedAt: number): boolean {
    return (
      Number.isFinite(savedAt) &&
      savedAt <= this.now() &&
      this.now() - savedAt <= MAX_AGE_MS
    );
  }

  private async restore(): Promise<void> {
    if (!this.active() || !this.storage) return;
    this.restoration ??= (async () => {
      const epoch = this.epoch;
      try {
        await this.writes;
        const text = await this.storage!.get();
        if (!text || text.length > MAX_BYTES || epoch !== this.epoch) return;
        const saved = JSON.parse(text) as {
          version?: number;
          scope?: string;
          entries?: Entry[];
        };
        if (
          saved.version !== 1 ||
          saved.scope !== this.scope ||
          !Array.isArray(saved.entries)
        )
          return;
        for (const entry of saved.entries.slice(-MAX_ENTRIES)) {
          if (
            entry &&
            typeof entry.key === "string" &&
            this.validTime(entry.savedAt) &&
            !this.versions.has(entry.key.split(":", 1)[0])
          )
            this.entries.set(entry.key, entry);
        }
      } catch {
        // Cache/storage failure must never prevent an authenticated read.
      }
    })();
    await this.restoration;
  }

  private persist(): void {
    if (!this.active()) return;
    for (const [key, entry] of this.entries) {
      if (!this.validTime(entry.savedAt)) this.entries.delete(key);
    }
    while (this.entries.size > MAX_ENTRIES)
      this.entries.delete(this.entries.keys().next().value!);
    let text: string;
    do {
      text = JSON.stringify({
        version: 1,
        scope: this.scope,
        entries: [...this.entries.values()],
      });
      if (new TextEncoder().encode(text).byteLength <= MAX_BYTES) break;
      this.entries.delete(this.entries.keys().next().value!);
    } while (true);
    if (!this.storage) return;
    const epoch = this.epoch;
    this.writes = this.writes
      .catch(() => undefined)
      .then(async () => {
        if (epoch === this.epoch && this.active())
          await this.storage!.set(text);
      });
    void this.writes.catch(() => undefined);
  }
}
