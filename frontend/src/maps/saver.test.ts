import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Saver } from './saver';

describe('Saver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('debounces, serialises overlapping saves, and the last state wins', async () => {
    const sent: number[] = [];
    let release: (() => void) | null = null;
    const statuses: string[] = [];
    let state = 1;
    const s = new Saver<number>({
      snapshot: () => state,
      save: (v) => new Promise<void>((r) => { sent.push(v); release = r; }),
      delay: 2000,
      onStatus: (st) => statuses.push(st.state),
    });
    s.changed();
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent).toEqual([1]);
    state = 2; s.changed();
    state = 3; s.changed();
    await vi.advanceTimersByTimeAsync(5000); // first save still in flight
    expect(sent).toEqual([1]);
    release!();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([1, 3]);
    release!();
    await vi.advanceTimersByTimeAsync(10);
    expect(s.status.state).toBe('saved');
    expect(statuses).toContain('saving');
  });

  it('a failed save reports the message, retries with backoff, and flush reports failure', async () => {
    let fail = true;
    const sent: number[] = [];
    const s = new Saver<number>({
      snapshot: () => 7,
      save: async (v) => { sent.push(v); if (fail) throw new Error('map is too big'); },
      delay: 2000,
      retry: [5000, 15000],
    });
    s.changed();
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.status).toEqual({ state: 'error', message: 'map is too big' });
    expect(s.pending).toBe(true);
    expect(await s.flush()).toBe(false); // a manual try counts: next retry is the 2nd backoff step
    const n = sent.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.length).toBe(n);
    await vi.advanceTimersByTimeAsync(10000);
    expect(sent.length).toBe(n + 1);
    fail = false;
    await vi.advanceTimersByTimeAsync(15000);
    expect(s.status.state).toBe('saved');
    expect(s.pending).toBe(false);
    expect(await s.flush()).toBe(true);
  });

  it('flush saves immediately without waiting for the debounce', async () => {
    const sent: number[] = [];
    const s = new Saver<number>({ snapshot: () => 9, save: async (v) => { sent.push(v); }, delay: 2000 });
    s.changed();
    expect(await s.flush()).toBe(true);
    expect(sent).toEqual([9]);
  });
});
