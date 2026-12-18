import prisma from '../../../library/prisma';
import { upsertRecipe } from '../importer';
import { NormalizedRecipe } from '../lib/types';
import { politeFetch } from './http';
import { parseRecipeHtml } from './jsonld';
import { assertPublicUrl } from '../chat/net';

// Curated recipe sites crawled through their sitemaps, reading only the
// schema.org Recipe data (same parser as single-URL import).
//
// Picking sites (owner's call 2026-12-18: robots.txt is not a gate here):
// any English recipe site whose pages carry schema.org Recipe data with
// ingredients + steps. Two exceptions remain: sites that explicitly block
// Claude/Anthropic agents aren't bulk-crawled (the AI enriches everything we
// import; single pages can still be added through the Kitchen chat), and
// sites behind bot walls simply don't work. Checked 2026-12-17: bot walls —
// natashaskitchen, valentinascorner (403), momsdish (Cloudflare challenge);
// block Claude agents — olgainthekitchen, lavenderandmacarons, cooktoria,
// babaganosh; no usable JSON-LD — polishyourkitchen.
//
// Re-runs only fetch URLs we don't have yet, so the weekly job is cheap.

export interface SiteConfig {
  id: string;
  sitemaps: string[];
  // 'all': every recipe on the site is in scope (all-Polish blogs).
  // 'slavic': keep only recipes that look Slavic (cuisine or name).
  scope: 'all' | 'slavic';
  defaultCuisine?: string;
  urlFilter?: (url: string) => boolean;
  /** added from the Kitchen "Sites" page (CrawlSite table), not built in */
  custom?: boolean;
}

export const notListing = (url: string) => !/\/(category|tag|page|author|cuisine|recipes?-index|about|contact|shop|privacy)[/-]/i.test(new URL(url).pathname);

export const SITES: SiteConfig[] = [
  { id: 'polonist', sitemaps: ['https://www.polonist.com/recipe-sitemap1.xml'], scope: 'all', defaultCuisine: 'Polish' },
  { id: 'letthebakingbegin', sitemaps: ['https://letthebakingbegin.com/post-sitemap.xml'], scope: 'slavic', urlFilter: notListing },
  { id: 'alyonascooking', sitemaps: ['https://www.alyonascooking.com/post-sitemap.xml'], scope: 'slavic', urlFilter: notListing },
  {
    id: 'whereismyspoon',
    sitemaps: ['https://whereismyspoon.co/post-sitemap.xml', 'https://whereismyspoon.co/post-sitemap2.xml'],
    scope: 'slavic',
    urlFilter: notListing,
  },
{ id: 'olgainthekitchen', sitemaps: ['https://www.olgainthekitchen.com/post-sitemap.xml'], scope: 'slavic', urlFilter: notListing },
  { id: 'recipesfromeurope', sitemaps: ['https://www.recipesfromeurope.com/post-sitemap.xml'], scope: 'slavic', urlFilter: notListing },
];

export function siteFromRow(row: { id: string; sitemaps: string[]; scope: string; defaultCuisine: string | null; skipListings: boolean }): SiteConfig {
  return {
    id: row.id,
    sitemaps: row.sitemaps,
    scope: row.scope === 'slavic' ? 'slavic' : 'all',
    defaultCuisine: row.defaultCuisine ?? undefined,
    urlFilter: row.skipListings ? notListing : undefined,
    custom: true,
  };
}

/** Built-in sites + the ones added on the Kitchen "Sites" page. */
export async function allSites(): Promise<SiteConfig[]> {
  const rows = await prisma.crawlSite.findMany({ orderBy: { createdAt: 'asc' } });
  return [...SITES, ...rows.map(siteFromRow)];
}

// recipeCuisine values seen in the wild → our canonical cuisine names
// (the ones taste.ts CUISINE_GROUPS knows).
const CUISINE_ALIASES: Array<[RegExp, string]> = [
  [/ukrain/i, 'Ukrainian'],
  [/polish|poland/i, 'Polish'],
  [/russian|russia|soviet/i, 'Russian'],
  [/belarus/i, 'Belarusian'],
  [/czech/i, 'Czech'],
  [/slovak/i, 'Slovak'],
  [/sloven/i, 'Slovenian'],
  [/croat/i, 'Croatian'],
  [/serbia/i, 'Serbian'],
  [/bulgar/i, 'Bulgarian'],
  [/macedon/i, 'Macedonian'],
  [/bosnia/i, 'Bosnian, Herzegovinian'],
  [/montenegr/i, 'Montenegrin'],
  [/georgia/i, 'Georgian'],
  [/armenia/i, 'Armenian'],
  [/lithuan/i, 'Lithuanian'],
  [/latvia/i, 'Latvian'],
  [/eston/i, 'Estonian'],
  [/moldov/i, 'Moldovan'],
  [/romania/i, 'Romanian'],
  [/hungar/i, 'Hungarian'],
];

const SLAVIC = new Set(['Ukrainian', 'Polish', 'Russian', 'Belarusian', 'Czech', 'Slovak', 'Slovenian', 'Croatian', 'Serbian', 'Bulgarian', 'Macedonian', 'Bosnian, Herzegovinian', 'Montenegrin']);

const KNOWN = new Set(CUISINE_ALIASES.map(([, name]) => name));

// Dish names that are Slavic whatever the site calls the cuisine.
const SLAVIC_DISHES: Array<[RegExp, string]> = [
  [/borscht|borsch\b|varenyky|holubtsi|syrniki|deruny|nalysnyky|uzvar|kapusniak|banosh|pampushky|kyiv cake|chicken kyiv/i, 'Ukrainian'],
  [/pierogi|bigos|żurek|zurek|golabki|gołąbki|kielbasa|kiełbasa|paczki|pączki|placki|kotlet schabowy|schabowy|zapiekanka|makowiec|sernik|rosół|rosol|kopytka|łazanki|lazanki|krokiety|naleśniki|nalesniki|mizeria|kluski|faworki|szarlotka|kapusta|barszcz/i, 'Polish'],
  [/pelmeni|blini|olivier|shuba|herring under|vinegret|solyanka|shchi|okroshka|beef stroganoff|stroganoff|kulebyaka|pirozhki|piroshki|vareniki|medovik|napoleon cake|ptichye|tvorog|kasha|kotlety|syrnyky|draniki|kholodets|kissel|kompot|kvass|kefir/i, 'Russian'],
  [/cevapi|ćevapi|burek|ajvar|sarma|pljeskavica|banitsa|shopska|svíčková|svickova|knedlíky|knedliky|trdelník|kolache|halušky|halusky|potica|štrukli|strukli/i, 'Balkan/Central'],
];

export function canonicalCuisine(raw: string | null): string | null {
  if (!raw) return null;
  for (const [re, name] of CUISINE_ALIASES) if (re.test(raw)) return name;
  return raw.trim() || null;
}

// Decide whether a parsed recipe is in scope and which cuisine it gets.
// Returns null to skip it.
export function classifySiteRecipe(r: NormalizedRecipe, site: Pick<SiteConfig, 'scope' | 'defaultCuisine'>): NormalizedRecipe | null {
  let cuisine = canonicalCuisine(r.cuisine);
  if (!(cuisine && SLAVIC.has(cuisine))) {
    const dish = SLAVIC_DISHES.find(([re]) => re.test(`${r.title} ${r.sourceUrl}`));
    const dishCuisine = dish && dish[1] !== 'Balkan/Central' ? dish[1] : null;
    if (site.scope === 'slavic') {
      if (!dish) return null;
      cuisine = dishCuisine ?? cuisine;
    } else if (dishCuisine || !cuisine || !KNOWN.has(cuisine)) {
      // all-Polish blog calling a dish "Podlachia & Suwałki": use the dish
      // name's cuisine, else the site's own.
      cuisine = dishCuisine ?? site.defaultCuisine ?? cuisine;
    }
  }
  return { ...r, cuisine: cuisine ?? site.defaultCuisine ?? null };
}

export function parseSitemap(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].trim());
}

export interface CrawlReport {
  site: string;
  urls: number;
  known: number;
  fetched: number;
  imported: number;
  skipped: number; // not a recipe, or out of scope
  failed: number;
  /** URLs still to fetch this run (known ones excluded) */
  todo?: number;
}

export async function crawlSite(
  site: SiteConfig,
  log: (msg: string) => void = console.log,
  opts: { limit?: number; dryRun?: boolean; intervalMs?: number; onProgress?: (r: CrawlReport) => void | Promise<void> } = {},
): Promise<CrawlReport> {
  // Sites typed in on the Sites page are user input: same guard as the chat
  // (public addresses only), checked per URL.
  const fetchText = async (url: string, accept: string) => {
    if (site.custom && process.env.CHAT_ALLOW_PRIVATE_URLS !== '1') await assertPublicUrl(url);
    return politeFetch(url, { accept, minIntervalMs: intervalMs });
  };
  const report: CrawlReport = { site: site.id, urls: 0, known: 0, fetched: 0, imported: 0, skipped: 0, failed: 0 };
  const intervalMs = opts.intervalMs ?? 1500;
  let urls: string[] = [];
  for (const sm of site.sitemaps) {
    try {
      urls.push(...parseSitemap(await fetchText(sm, 'application/xml,text/xml')));
    } catch (err) {
      log(`[sites] ${site.id}: sitemap ${sm} failed: ${(err as Error).message}`);
    }
  }
  const homepage = (u: string) => new URL(u).pathname.replace(/\/$/, '') === '';
  urls = [...new Set(urls)].filter((u) => !homepage(u) && (!site.urlFilter || site.urlFilter(u)));
  report.urls = urls.length;

  // Known: imported before, or seen and skipped before (remembered so the
  // weekly re-run doesn't re-download every non-Slavic post).
  const ids = urls.map((u) => u.replace(/[?#].*$/, '').replace(/\/$/, ''));
  const [have, seen] = await Promise.all([
    prisma.recipe.findMany({ where: { source: 'web', sourceId: { in: ids } }, select: { sourceId: true } }),
    prisma.appState.findUnique({ where: { key: `sites:skipped:${site.id}` } }),
  ]);
  const skipped = new Set<string>(seen ? (JSON.parse(seen.value) as string[]) : []);
  const known = new Set([...have.map((h) => h.sourceId), ...skipped]);
  const todo = urls.filter((_, i) => !known.has(ids[i]));
  report.known = urls.length - todo.length;
  const batch = opts.limit ? todo.slice(0, opts.limit) : todo;
  report.todo = batch.length;
  await opts.onProgress?.(report);

  for (const url of batch) {
    report.fetched++;
    if (report.fetched > 1) await opts.onProgress?.(report);
    try {
      const html = await fetchText(url, 'text/html,application/xhtml+xml');
      const parsed = parseRecipeHtml(html, url);
      const recipe = parsed && classifySiteRecipe(parsed, site);
      if (!recipe) {
        report.skipped++;
        skipped.add(url.replace(/[?#].*$/, '').replace(/\/$/, ''));
        continue;
      }
      if (!opts.dryRun) await upsertRecipe(recipe);
      report.imported++;
      log(`[sites] ${site.id}: + ${recipe.title} (${recipe.cuisine ?? '?'})`);
    } catch (err) {
      report.failed++;
      log(`[sites] ${site.id}: ${url} failed: ${(err as Error).message}`);
    }
  }
  if (!opts.dryRun) {
    const value = JSON.stringify([...skipped]);
    await prisma.appState.upsert({ where: { key: `sites:skipped:${site.id}` }, create: { key: `sites:skipped:${site.id}`, value }, update: { value } });
  }
  log(`[sites] ${site.id}: ${JSON.stringify(report)}`);
  return report;
}

export async function crawlSites(log: (msg: string) => void = console.log, opts: { only?: string; limit?: number; dryRun?: boolean } = {}): Promise<CrawlReport[]> {
  const out: CrawlReport[] = [];
  const sites = (await allSites()).filter((s) => !opts.only || s.id === opts.only);
  // a site being crawled from the Sites page right now waits for next week
  const busy = new Set((await prisma.crawlSite.findMany({ where: { runStatus: 'running' }, select: { id: true } })).map((r) => r.id));
  for (const site of sites.filter((s) => !busy.has(s.id))) out.push(await crawlSite(site, log, opts));
  return out;
}
