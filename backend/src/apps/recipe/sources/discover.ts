import { assertPublicUrl, safeFetch, UrlRefused } from '../chat/net';
import { parseRecipeHtml } from './jsonld';
import { notListing, parseSitemap } from './sites';

// Sitemap discovery for the Kitchen "Sites" page. Plain script, no AI:
//  1. robots.txt "Sitemap:" lines, else the usual WordPress/Yoast addresses;
//  2. a sitemap index is expanded into its child sitemaps;
//  3. each child is classified by its name (post / recipe = likely recipes;
//     page, category, tag, author, web-story, taxonomies = not recipes);
//  4. the likely ones are sampled: a few of their pages are fetched and
//     checked for schema.org Recipe data, so the hint is based on evidence.

export type SitemapKind = 'recipes' | 'maybe' | 'other';

export interface DiscoveredSitemap {
  url: string;
  kind: SitemapKind;
  /** pages listed (null when not fetched) */
  pages: number | null;
  /** pages sampled / how many of them carry a Recipe */
  sampled: number;
  recipes: number;
  recommended: boolean;
  hint: string;
}

export interface Discovery {
  homepage: string;
  host: string;
  suggestedId: string;
  suggestedName: string;
  /** where the sitemap list came from */
  foundVia: 'robots' | 'guess' | 'none';
  robots: { found: boolean; blocksAiAgents: string[] };
  sitemaps: DiscoveredSitemap[];
}

const SAMPLE_PER_SITEMAP = 3;
const MAX_SAMPLED_SITEMAPS = 3;
const MAX_CHILDREN = 80;
const SITEMAP_BYTES = 12 * 1024 * 1024;

const OTHER = /(page|categor|tag|author|web-?stor|stories|attachment|taxonom|product|portfolio|collection|format|video|image|news|users?|course|cuisine|season|method|occasion|diet|ingredient|local|location|landing|faq|glossary|elementor|wprm|tasty_?recipe|link)/i;
const RECIPES = /recipe/i;
const POSTS = /(post|articles?|blog)/i;

export function classifySitemap(url: string): SitemapKind {
  const name = (() => {
    try {
      return new URL(url).pathname.split('/').pop() || url;
    } catch {
      return url;
    }
  })();
  // wprm_recipe / tasty_recipe sitemaps list recipe-card pages that are
  // usually not public posts; the post sitemap holds the real pages.
  if (/wprm|tasty_?recipe/i.test(name)) return 'other';
  if (RECIPES.test(name)) return 'recipes';
  if (OTHER.test(name)) return 'other';
  if (POSTS.test(name)) return 'maybe';
  return 'other';
}

export function suggestId(host: string, taken: Set<string>): string {
  const bare = host.toLowerCase().replace(/^www\./, '');
  const labels = bare.split('.');
  const main = (labels.length > 2 && /^(co|com|org|net|gov|ac)$/.test(labels[labels.length - 2]) ? labels[labels.length - 3] : labels[labels.length - 2] ?? labels[0]) || bare;
  const base = main.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'site';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function suggestName(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

/** "olgainthekitchen.com", "https://x.com/some/page" → https origin */
export function normaliseSiteUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new UrlRefused('Enter a site address');
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new UrlRefused('That is not a valid address');
  }
  if (!/^https?:$/.test(url.protocol)) throw new UrlRefused('Only http(s) addresses');
  return new URL(url.origin);
}

async function text(url: string, maxBytes = SITEMAP_BYTES): Promise<string | null> {
  try {
    const res = await safeFetch(url, { accept: 'application/xml,text/xml,text/plain,text/html;q=0.8', maxBytes, timeoutMs: 20_000 });
    if (res.status < 200 || res.status >= 300) return null;
    return res.body.toString('utf8');
  } catch {
    return null;
  }
}

const AI_AGENTS = /^(claudebot|claude-web|claude-user|claude-searchbot|anthropic-ai|anthropicbot|claude|gptbot|chatgpt-user|google-extended|ccbot)$/i;

export function parseRobots(body: string): { sitemaps: string[]; blocksAiAgents: string[] } {
  const sitemaps: string[] = [];
  const blocked = new Set<string>();
  let agents: string[] = [];
  let inRules = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value);
      continue;
    }
    if (key === 'disallow' || key === 'allow') {
      inRules = true;
      if (key === 'disallow' && value === '/') for (const a of agents) if (AI_AGENTS.test(a)) blocked.add(a);
    }
  }
  return { sitemaps: [...new Set(sitemaps)], blocksAiAgents: [...blocked] };
}

function isIndex(xml: string): boolean {
  return /<sitemapindex[\s>]/i.test(xml);
}

/** Looks for a site's sitemaps and says which of them list recipe posts. */
export async function discoverSite(raw: string, takenIds: Set<string>): Promise<Discovery> {
  const origin = normaliseSiteUrl(raw);
  if (process.env.CHAT_ALLOW_PRIVATE_URLS !== '1') await assertPublicUrl(origin.toString()); // clear error for typos / internal hosts
  const host = origin.host;
  const out: Discovery = {
    homepage: origin.toString(),
    host,
    suggestedId: suggestId(host, takenIds),
    suggestedName: suggestName(host),
    foundVia: 'none',
    robots: { found: false, blocksAiAgents: [] },
    sitemaps: [],
  };

  // 1. robots.txt
  let roots: string[] = [];
  const robots = await text(new URL('/robots.txt', origin).toString(), 512 * 1024);
  if (robots && /user-agent|sitemap|disallow/i.test(robots)) {
    const parsed = parseRobots(robots);
    out.robots = { found: true, blocksAiAgents: parsed.blocksAiAgents };
    roots = parsed.sitemaps;
    if (roots.length) out.foundVia = 'robots';
  }

  // 2. common addresses when robots.txt names none
  const rootXml = new Map<string, string>();
  if (!roots.length) {
    for (const guess of ['/sitemap_index.xml', '/sitemap.xml', '/wp-sitemap.xml', '/post-sitemap.xml']) {
      const u = new URL(guess, origin).toString();
      const body = await text(u);
      if (body && /<(sitemapindex|urlset)[\s>]/i.test(body)) {
        roots = [u];
        rootXml.set(u, body);
        out.foundVia = 'guess';
        break;
      }
    }
  }

  // 3. expand indexes into their children
  const children: string[] = [];
  const leafXml = new Map<string, string>();
  for (const root of roots.slice(0, 10)) {
    const body = rootXml.get(root) ?? (await text(root));
    if (!body) continue;
    if (isIndex(body)) {
      for (const child of parseSitemap(body)) children.push(child);
    } else {
      children.push(root);
      leafXml.set(root, body);
    }
  }
  const unique = [...new Set(children)].slice(0, MAX_CHILDREN);

  // 4. classify, then sample the likely ones (recipe sitemaps first)
  const found: DiscoveredSitemap[] = unique.map((url) => ({ url, kind: classifySitemap(url), pages: null, sampled: 0, recipes: 0, recommended: false, hint: '' }));
  const rank = (k: SitemapKind) => (k === 'recipes' ? 0 : k === 'maybe' ? 1 : 2);
  const toSample = found.filter((s) => s.kind !== 'other').sort((a, b) => rank(a.kind) - rank(b.kind)).slice(0, MAX_SAMPLED_SITEMAPS);
  // a lone urlset that wasn't named like posts is still worth a look
  if (!toSample.length && found.length === 1) toSample.push(found[0]);

  for (const sm of toSample) {
    const body = leafXml.get(sm.url) ?? (await text(sm.url));
    if (!body) {
      sm.hint = 'Could not open this sitemap.';
      continue;
    }
    const pages = parseSitemap(body).filter((u) => {
      try {
        return new URL(u).pathname.replace(/\/$/, '') !== '' && notListing(u);
      } catch {
        return false;
      }
    });
    sm.pages = pages.length;
    // spread the sample over the list (newest posts are often not recipes)
    const picks = pages.length <= SAMPLE_PER_SITEMAP ? pages : [0.15, 0.5, 0.85].map((f) => pages[Math.round(f * (pages.length - 1))]);
    for (const page of picks) {
      sm.sampled++;
      const html = await text(page, 3 * 1024 * 1024);
      if (html && parseRecipeHtml(html, page)) sm.recipes++;
    }
  }

  for (const sm of found) {
    if (sm.sampled) {
      sm.recommended = sm.recipes > 0;
      sm.hint = sm.recipes === sm.sampled
        ? `Recipe posts: ${sm.recipes} of ${sm.sampled} sampled pages have full recipe data.`
        : sm.recipes > 0
          ? `Mostly recipes: ${sm.recipes} of ${sm.sampled} sampled pages have recipe data (the rest are skipped automatically).`
          : `No recipe data on ${sm.sampled} sampled pages — probably not recipes, or the site doesn't publish recipe data.`;
    } else if (!sm.hint) {
      sm.hint = sm.kind === 'other' ? 'Not recipes (pages, categories, tags, stories…).' : 'Not sampled; probably posts.';
    }
  }
  out.sitemaps = found.sort((a, b) => Number(b.recommended) - Number(a.recommended) || rank(a.kind) - rank(b.kind));
  return out;
}
