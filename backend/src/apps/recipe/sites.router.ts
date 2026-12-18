import express, { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { AuthRequest, requirePermission } from '../../middleware/Authentication';
import { assertPublicUrl, UrlRefused } from './chat/net';
import { discoverSite, normaliseSiteUrl } from './sources/discover';
import { SITES } from './sources/sites';
import { currentRun, startRun } from './sites.runner';

// /recipe-sites — the Kitchen "Sites" page: find a site's sitemaps (plain
// script, no AI), save it as a crawl source, run the import and watch it.
// Same gate as the AI chat: 'recipes' + 'kitchen-ai' (admins have both).
// Sites live in the CrawlSite table and are crawled by the weekly job next
// to the built-in list (sources/sites.ts). One run at a time.

const router = express.Router();
router.use(requirePermission('recipes'), requirePermission('kitchen-ai'));

const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const CUISINE_RE = /^[\p{L} ,'-]{2,40}$/u;
const MAX_SITEMAPS = 20;

const hostKey = (u: string) => {
  try {
    return `web:${new URL(u).hostname.toLowerCase().replace(/^www\./, '')}`;
  } catch {
    return '';
  }
};

async function recipeCounts(): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ key: string; count: bigint }>>`
    SELECT 'web:' || lower(regexp_replace(substring("sourceUrl" from '^https?://([^/:?#]+)'), '^www\\.', '')) AS key, count(*) AS count
    FROM "Recipe" WHERE source = 'web' AND "sourceUrl" IS NOT NULL GROUP BY 1`;
  return new Map(rows.map((r) => [r.key, Number(r.count)]));
}

async function takenIds(): Promise<Set<string>> {
  const rows = await prisma.crawlSite.findMany({ select: { id: true } });
  return new Set([...SITES.map((s) => s.id), ...rows.map((r) => r.id)]);
}

type Row = Prisma.CrawlSiteGetPayload<object>;
function view(row: Row, counts: Map<string, number>) {
  const key = hostKey(row.homepage);
  return {
    id: row.id,
    name: row.name,
    homepage: row.homepage,
    sitemaps: row.sitemaps,
    scope: row.scope,
    defaultCuisine: row.defaultCuisine,
    skipListings: row.skipListings,
    filterKey: key,
    recipes: counts.get(key) ?? 0,
    run: { status: row.runStatus, startedAt: row.runStartedAt, finishedAt: row.runFinishedAt, report: row.runReport, error: row.runError },
    builtIn: false,
  };
}

function bad(res: Response, error: string) {
  return res.status(400).json({ message: error });
}

interface SiteInput {
  name?: unknown;
  homepage?: unknown;
  sitemaps?: unknown;
  scope?: unknown;
  defaultCuisine?: unknown;
  skipListings?: unknown;
}

type SiteData = Partial<Pick<Row, 'name' | 'homepage' | 'sitemaps' | 'scope' | 'defaultCuisine' | 'skipListings'>>;

async function validate(body: SiteInput, partial: boolean): Promise<{ data: SiteData } | { error: string }> {
  const data: SiteData = {};
  if (body.name !== undefined) {
    if (body.name !== null && (typeof body.name !== 'string' || body.name.trim().length > 80)) return { error: 'Name: up to 80 characters' };
    data.name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
  }
  if (body.sitemaps !== undefined || !partial) {
    const list = Array.isArray(body.sitemaps) ? body.sitemaps.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean) : [];
    if (!list.length) return { error: 'Add at least one sitemap with the recipe posts' };
    if (list.length > MAX_SITEMAPS) return { error: `At most ${MAX_SITEMAPS} sitemaps` };
    for (const s of list) {
      try {
        if (process.env.CHAT_ALLOW_PRIVATE_URLS !== '1') await assertPublicUrl(s);
        else if (!/^https?:\/\//.test(s)) throw new UrlRefused('Only http(s) links');
      } catch (err) {
        return { error: `${s}: ${(err as Error).message}` };
      }
    }
    data.sitemaps = [...new Set(list)];
  }
  if (body.homepage !== undefined || !partial) {
    const raw = typeof body.homepage === 'string' && body.homepage.trim() ? body.homepage : data.sitemaps?.[0];
    if (!raw) return { error: 'Homepage missing' };
    try {
      data.homepage = normaliseSiteUrl(raw).toString();
    } catch (err) {
      return { error: (err as Error).message };
    }
  }
  if (body.scope !== undefined || !partial) {
    const scope = body.scope ?? 'all';
    if (scope !== 'all' && scope !== 'slavic') return { error: "Scope is 'all' or 'slavic'" };
    data.scope = scope;
  }
  if (body.defaultCuisine !== undefined) {
    if (body.defaultCuisine === null || body.defaultCuisine === '') data.defaultCuisine = null;
    else if (typeof body.defaultCuisine !== 'string' || !CUISINE_RE.test(body.defaultCuisine.trim())) return { error: 'Default cuisine: a cuisine name like "Ukrainian"' };
    else data.defaultCuisine = body.defaultCuisine.trim();
  }
  if (body.skipListings !== undefined) data.skipListings = body.skipListings !== false;
  return { data };
}

async function begin(res: Response, id: string) {
  const running = currentRun();
  if (running) return res.status(409).json({ message: `Another import (${running}) is running; try again when it finishes` });
  const row = await prisma.crawlSite.update({
    where: { id },
    data: { runStatus: 'running', runStartedAt: new Date(), runFinishedAt: null, runError: null, runReport: Prisma.DbNull },
  });
  startRun(row);
  return null;
}

router.get('/', async (_req: AuthRequest, res: Response) => {
  const [rows, counts] = await Promise.all([prisma.crawlSite.findMany({ orderBy: { createdAt: 'asc' } }), recipeCounts()]);
  const builtIn = SITES.map((s) => {
    const key = hostKey(s.sitemaps[0]);
    return { id: s.id, name: null, homepage: new URL(s.sitemaps[0]).origin + '/', sitemaps: s.sitemaps, scope: s.scope, defaultCuisine: s.defaultCuisine ?? null, skipListings: !!s.urlFilter, filterKey: key, recipes: counts.get(key) ?? 0, run: null, builtIn: true };
  });
  return res.status(200).json({ sites: [...rows.map((r) => view(r, counts)), ...builtIn], running: currentRun() });
});

router.post('/discover', async (req: AuthRequest, res: Response) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.slice(0, 500) : '';
  try {
    const found = await discoverSite(url, await takenIds());
    const all = await prisma.crawlSite.findMany({ select: { id: true, homepage: true } });
    const key = hostKey(found.homepage);
    const existing = [...SITES.map((s) => ({ id: s.id, homepage: s.sitemaps[0] })), ...all].find((s) => hostKey(s.homepage) === key);
    return res.status(200).json({ ...found, existing: existing?.id ?? null });
  } catch (err) {
    if (err instanceof UrlRefused) return bad(res, err.message);
    throw err;
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  const id = typeof req.body?.id === 'string' ? req.body.id.trim().toLowerCase() : '';
  if (!ID_RE.test(id)) return bad(res, 'Id: 2–40 lowercase letters, digits or dashes');
  if ((await takenIds()).has(id)) return res.status(409).json({ message: `There is already a site "${id}"` });
  const v = await validate(req.body ?? {}, false);
  if ('error' in v) return bad(res, v.error);
  const row = await prisma.crawlSite.create({
    data: { id, homepage: v.data.homepage!, sitemaps: v.data.sitemaps!, scope: v.data.scope!, name: v.data.name ?? null, defaultCuisine: v.data.defaultCuisine ?? null, skipListings: v.data.skipListings ?? true, createdById: req.user!.id },
  });
  if (req.body?.start) {
    const busy = await begin(res, id);
    if (busy) return busy;
  }
  const fresh = await prisma.crawlSite.findUniqueOrThrow({ where: { id: row.id } });
  return res.status(201).json(view(fresh, await recipeCounts()));
});

router.patch('/:id', async (req: AuthRequest, res: Response) => {
  const row = await prisma.crawlSite.findUnique({ where: { id: req.params.id } });
  if (!row) return res.status(404).json({ message: 'No such site' });
  if (currentRun() === row.id) return res.status(409).json({ message: 'Wait until the import finishes' });
  const v = await validate(req.body ?? {}, true);
  if ('error' in v) return bad(res, v.error);
  const saved = await prisma.crawlSite.update({ where: { id: row.id }, data: v.data });
  return res.status(200).json(view(saved, await recipeCounts()));
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  const row = await prisma.crawlSite.findUnique({ where: { id: req.params.id } });
  if (!row) return res.status(404).json({ message: 'No such site' });
  if (currentRun() === row.id) return res.status(409).json({ message: 'Wait until the import finishes' });
  // Imported recipes stay in the catalog; only the source config goes.
  await prisma.crawlSite.delete({ where: { id: row.id } });
  await prisma.appState.deleteMany({ where: { key: `sites:skipped:${row.id}` } });
  return res.status(200).json({ deleted: true });
});

router.post('/:id/run', async (req: AuthRequest, res: Response) => {
  const row = await prisma.crawlSite.findUnique({ where: { id: req.params.id } });
  if (!row) return res.status(404).json({ message: 'No such site' });
  const busy = await begin(res, row.id);
  if (busy) return busy;
  return res.status(202).json(view(await prisma.crawlSite.findUniqueOrThrow({ where: { id: row.id } }), await recipeCounts()));
});

export = router;
