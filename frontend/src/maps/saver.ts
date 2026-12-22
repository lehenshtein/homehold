// Autosave queue for the map editor: debounced, one request at a time,
// always sends the latest snapshot, retries failures with backoff and
// keeps the error message so the UI can show it.

export type SaveStatus = { state: 'saved' | 'dirty' | 'saving' } | { state: 'error'; message: string };

export interface SaverOpts<T> {
  snapshot: () => T;
  save: (v: T) => Promise<void>;
  delay?: number;
  retry?: number[];
  onStatus?: (s: SaveStatus) => void;
}

export class Saver<T> {
  status: SaveStatus = { state: 'saved' };
  /** true while there are changes the server doesn't have */
  pending = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<boolean> | null = null;
  private version = 0;
  private failures = 0;

  constructor(private o: SaverOpts<T>) {}

  private set(s: SaveStatus): void {
    this.status = s;
    this.o.onStatus?.(s);
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), ms);
  }

  /** call after every edit */
  changed(): void {
    this.version++;
    this.pending = true;
    this.failures = 0;
    if (this.status.state !== 'saving') this.set({ state: 'dirty' });
    this.schedule(this.o.delay ?? 2000);
  }

  private async run(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (!this.pending) return true;
    const v = this.version;
    const value = this.o.snapshot();
    this.set({ state: 'saving' });
    this.running = (async () => {
      try {
        await this.o.save(value);
        this.failures = 0;
        if (v === this.version) {
          this.pending = false;
          this.set({ state: 'saved' });
        } else {
          this.set({ state: 'dirty' });
          this.schedule(0);
        }
        return true;
      } catch (e) {
        this.set({ state: 'error', message: (e as Error).message || 'Save failed' });
        const steps = this.o.retry ?? [5000, 15000, 30000, 60000];
        this.schedule(steps[Math.min(this.failures, steps.length - 1)]);
        this.failures++;
        return false;
      }
    })();
    const ok = await this.running;
    this.running = null;
    return ok;
  }

  /** save now; resolves true when the server has everything */
  async flush(): Promise<boolean> {
    if (!this.pending) {
      while (this.running) await this.running;
      return !this.pending;
    }
    const ok = await this.run();
    return ok && !this.pending;
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
