import dns from 'dns/promises';
import net from 'net';

// Fetching URLs that people paste into the Kitchen chat. Unlike the
// scrapers (fixed, known hosts), these are arbitrary, so every hop is
// checked: http(s) on the default ports only, no credentials in the URL,
// and the host must resolve to public addresses only (no localhost, LAN,
// Docker network or cloud metadata). Redirects are followed by hand so each
// target is checked too. Bodies are size-capped.
//
// Known gap: the address is checked, then fetch() resolves again (DNS
// rebinding window). Acceptable for a household tool behind a permission;
// close it with a pinned-IP dispatcher if this is ever opened wider.

export class UrlRefused extends Error {}

const UA = 'HomeholdKitchen/1.0 (household recipe assistant; fetches single pages people share)';

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => (n >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith('64:ff9b:') || v.startsWith('2001:db8');
  }
  return true;
}

function allowPrivate(): boolean {
  return process.env.CHAT_ALLOW_PRIVATE_URLS === '1'; // tests only
}

/** Throws UrlRefused unless the URL is a plain public http(s) address. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlRefused('That is not a valid link');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UrlRefused('Only http(s) links');
  if (url.username || url.password) throw new UrlRefused('Links with passwords are not allowed');
  if (allowPrivate()) return url;
  if (url.port && url.port !== '80' && url.port !== '443') throw new UrlRefused('Only standard web ports');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];
  if (net.isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch {
      throw new UrlRefused(`Can't find the site ${host}`);
    }
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new UrlRefused('That address is not on the public internet');
  return url;
}

export interface Fetched {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

export async function safeFetch(raw: string, opts: { accept?: string; maxBytes?: number; timeoutMs?: number } = {}): Promise<Fetched> {
  const { accept = '*/*', maxBytes = 3 * 1024 * 1024, timeoutMs = 20_000 } = opts;
  let current = raw;
  for (let hop = 0; hop < 6; hop++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      headers: { 'user-agent': UA, accept },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, url).toString();
      await res.body?.cancel();
      continue;
    }
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > maxBytes) {
      await res.body?.cancel();
      throw new UrlRefused('That page is too big');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    if (res.body) {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > maxBytes) throw new UrlRefused('That page is too big');
        chunks.push(Buffer.from(chunk));
      }
    }
    return { url: url.toString(), status: res.status, contentType: res.headers.get('content-type') || '', body: Buffer.concat(chunks) };
  }
  throw new UrlRefused('Too many redirects');
}

// ---------- robots.txt ----------

// Our agent tokens: a site that blocks Claude/Anthropic agents (or everyone)
// for a path doesn't get fetched.
const OUR_AGENTS = ['claude-user', 'claudebot', 'claude-web', 'anthropic-ai', 'homeholdkitchen'];

interface Rule { allow: boolean; path: string }

/** Rules that apply to us: the most specific matching group, else '*'. */
export function robotsRules(txt: string): Rule[] {
  const groups: Array<{ agents: string[]; rules: Rule[] }> = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === 'allow' || key === 'disallow') && cur) {
      if (value || key === 'allow') cur.rules.push({ allow: key === 'allow', path: value });
      lastWasAgent = false;
    } else lastWasAgent = false;
  }
  const ours = groups.filter((g) => g.agents.some((a) => OUR_AGENTS.some((o) => a === o || (a.length > 3 && o.startsWith(a)))));
  const chosen = ours.length ? ours : groups.filter((g) => g.agents.includes('*'));
  return chosen.flatMap((g) => g.rules);
}

function ruleMatches(rulePath: string, target: string): boolean {
  if (!rulePath) return false;
  const anchored = rulePath.endsWith('$');
  const re = new RegExp('^' + rulePath.replace(/\$$/, '').replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + (anchored ? '$' : ''));
  return re.test(target);
}

export function robotsAllows(rules: Rule[], pathAndQuery: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    if (!ruleMatches(r.path, pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

const robotsCache = new Map<string, { at: number; rules: Rule[] }>();

export async function checkRobots(raw: string): Promise<void> {
  const url = new URL(raw);
  const key = url.origin;
  let entry = robotsCache.get(key);
  if (!entry || Date.now() - entry.at > 6 * 3600_000) {
    let rules: Rule[] = [];
    try {
      const got = await safeFetch(`${url.origin}/robots.txt`, { accept: 'text/plain', maxBytes: 512 * 1024, timeoutMs: 10_000 });
      if (got.status === 200) rules = robotsRules(got.body.toString('utf8'));
    } catch (e) {
      if (e instanceof UrlRefused) throw e;
      // unreachable robots.txt = no rules
    }
    entry = { at: Date.now(), rules };
    robotsCache.set(key, entry);
  }
  if (!robotsAllows(entry.rules, url.pathname + url.search)) {
    throw new UrlRefused(`${url.hostname} asks bots not to read that page (robots.txt), so I won't`);
  }
}
