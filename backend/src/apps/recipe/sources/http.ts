// Polite fetch for scrapers: identifies itself, times out, retries transient
// failures with backoff, and spaces requests to the same host.

const USER_AGENT = 'HomeholdRecipes/1.0 (personal recipe catalog; low volume)';
const lastHit = new Map<string, number>();

export interface FetchOptions {
  minIntervalMs?: number;
  timeoutMs?: number;
  retries?: number;
  accept?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function politeFetch(url: string, opts: FetchOptions = {}): Promise<string> {
  const { minIntervalMs = 400, timeoutMs = 20000, retries = 2, accept = '*/*' } = opts;
  const host = new URL(url).host;

  for (let attempt = 0; ; attempt++) {
    const wait = (lastHit.get(host) ?? 0) + minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit.set(host, Date.now());

    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        (err as Error & { permanent?: boolean }).permanent = true;
        throw err;
      }
      return await res.text();
    } catch (err) {
      if ((err as { permanent?: boolean }).permanent || attempt >= retries) throw err;
      await sleep(1000 * 2 ** attempt);
    }
  }
}
