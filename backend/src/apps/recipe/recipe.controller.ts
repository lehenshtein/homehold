import { Response } from 'express';
import { Prisma, Recipe } from '@prisma/client';
import prisma from '../../library/prisma';
import { AuthRequest } from '../../middleware/Authentication';
import { BridgeError } from './ai/bridge';
import { MAX_PROMPT_LENGTH, suggestRecipes } from './ai/suggest';
import { ensureDailyPicks, loadDaily } from './daily.service';
import { upsertRecipe } from './importer';
import { dayString } from './lib/day';
import { CATEGORIES } from './lib/types';
import { claimSlot, getQuota, releaseSlot } from './quota';
import { fetchRecipeFromUrl } from './sources/jsonld';
import { CUISINE_GROUPS, TasteProfileData } from './lib/taste';
import { loadTaste, saveTaste, scoringContext } from './taste.service';
import { DISLIKE_EXCLUDE } from './lib/dislike';
import { searchWebForRequest, WEB_MAX, WEB_STALE_MS } from './ai/websearch';

const webSearchEnabled = () => process.env.AI_WEB_SEARCH !== 'false';

// All routes run behind requirePermission('recipes'), so req.user is set.

// "Where a recipe comes from", as a filter key: 'mealdb', 'own', 'ai', or
// 'web:<host>' (host without www.) for imported pages. Computed in SQL from
// source + sourceUrl, so new sites show up without any bookkeeping.
const SITE_KEY_SQL = Prisma.sql`CASE WHEN source = 'web' AND "sourceUrl" IS NOT NULL
  THEN 'web:' || lower(regexp_replace(substring("sourceUrl" from '^https?://([^/:?#]+)'), '^www\\.', ''))
  ELSE source END`;

async function idsForSite(site: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Recipe" WHERE ${SITE_KEY_SQL} = ${site}`;
  return rows.map((r) => r.id);
}

export function siteLabel(key: string): string {
  if (key === 'mealdb') return 'TheMealDB';
  if (key === 'own') return 'Our own';
  if (key === 'ai') return 'AI kitchen';
  return key.replace(/^web:/, '');
}

const SUMMARY_SELECT = {
  id: true, title: true, image: true, cuisine: true, categories: true, difficulty: true,
  totalMinutes: true, calories: true, source: true, exotic: true,
} satisfies Prisma.RecipeSelect;

type Summary = Prisma.RecipeGetPayload<{ select: typeof SUMMARY_SELECT }>;

async function favoriteIds(userId: string, recipeIds: string[]): Promise<Set<string>> {
  const rows = await prisma.recipeFavorite.findMany({ where: { userId, recipeId: { in: recipeIds } }, select: { recipeId: true } });
  return new Set(rows.map((r) => r.recipeId));
}

async function withFavorites(userId: string, recipes: Summary[]) {
  const favs = await favoriteIds(userId, recipes.map((r) => r.id));
  return recipes.map((r) => ({ ...r, favorite: favs.has(r.id) }));
}

function csv(v: unknown): string[] {
  return typeof v === 'string' && v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

function int(v: unknown): number | null {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * GET /recipe — filters (all optional, combined with AND):
 *   search, category (csv; recipe must have ALL), difficulty (csv; ANY),
 *   cuisine (csv; ANY), maxMinutes, maxCalories, minProtein, exotic=1,
 *   favorites=1, includeAi=1, sort=title|taste|quick|light|new, source=own, page, pageSize
 */
const list = async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  const q = req.query;
  const and: Prisma.RecipeWhereInput[] = [];

  if (q.source === 'own') and.push({ source: 'own' });
  else if (q.includeAi !== '1' && q.favorites !== '1') and.push({ source: { not: 'ai' } });
  if (typeof q.site === 'string' && q.site) and.push({ id: { in: await idsForSite(q.site.slice(0, 120)) } });
  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 80) : '';
  if (search) {
    // Title, cuisine or any ingredient. Ingredients are JSON, which Prisma
    // can't substring-search, so match on its text form in SQL; a few
    // thousand rows make this instant without an index.
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Recipe"
      WHERE title ILIKE ${like} OR cuisine ILIKE ${like} OR ingredients::text ILIKE ${like}`;
    and.push({ id: { in: rows.map((r) => r.id) } });
  }
  const categories = csv(q.category).filter((c) => (CATEGORIES as readonly string[]).includes(c));
  if (categories.length) and.push({ categories: { hasEvery: categories } });
  const difficulties = csv(q.difficulty).filter((d) => ['easy', 'medium', 'hard'].includes(d)) as Recipe['difficulty'][];
  if (difficulties.length) and.push({ difficulty: { in: difficulties } });
  const cuisines = csv(q.cuisine);
  if (cuisines.length) and.push({ cuisine: { in: cuisines } });
  const maxMinutes = int(q.maxMinutes);
  if (maxMinutes) and.push({ totalMinutes: { lte: maxMinutes } });
  const maxCalories = int(q.maxCalories);
  if (maxCalories) and.push({ calories: { lte: maxCalories } });
  const minProtein = int(q.minProtein);
  if (minProtein) and.push({ protein: { gte: minProtein } });
  if (q.exotic === '1') and.push({ exotic: true });
  if (q.favorites === '1') and.push({ favorites: { some: { userId: user.id } } });

  const orderBy: Prisma.RecipeOrderByWithRelationInput[] =
    q.sort === 'quick' ? [{ totalMinutes: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }]
    : q.sort === 'light' ? [{ calories: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }]
    : q.sort === 'new' ? [{ createdAt: 'desc' }]
    : [{ title: 'asc' }];

  const pageSize = Math.min(60, int(q.pageSize) ?? 24);
  const page = int(q.page) ?? 1;
  const where: Prisma.RecipeWhereInput = { AND: and };

  // "Our taste": rank by household affinity. Scored in JS over the filtered
  // set (a few hundred rows at most), then paginated here.
  if (q.sort === 'taste') {
    const ctx = await scoringContext();
    const rows = await prisma.recipe.findMany({ where, select: { ...SUMMARY_SELECT, ingredients: true } });
    const ranked = rows
      .map((r) => ({ r, a: ctx.score(r) }))
      .sort((x, y) => y.a - x.a || x.r.title.localeCompare(y.r.title))
      .slice((page - 1) * pageSize, page * pageSize)
      .map(({ r: { ingredients: _i, ...summary } }) => summary);
    return res.status(200).json({ total: rows.length, page, pageSize, items: await withFavorites(user.id, ranked) });
  }

  const [total, recipes] = await Promise.all([
    prisma.recipe.count({ where }),
    prisma.recipe.findMany({ where, select: SUMMARY_SELECT, orderBy, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return res.status(200).json({ total, page, pageSize, items: await withFavorites(user.id, recipes) });
};

/** GET /recipe/facets — filter chips with counts. */
const facets = async (_req: AuthRequest, res: Response) => {
  const recipes = await prisma.recipe.findMany({ where: { source: { not: 'ai' } }, select: { categories: true, cuisine: true } });
  const cat = new Map<string, number>();
  const cui = new Map<string, number>();
  for (const r of recipes) {
    for (const c of r.categories) cat.set(c, (cat.get(c) ?? 0) + 1);
    if (r.cuisine) cui.set(r.cuisine, (cui.get(r.cuisine) ?? 0) + 1);
  }
  const sites = await prisma.$queryRaw<Array<{ key: string; count: bigint }>>`
    SELECT ${SITE_KEY_SQL} AS key, count(*) AS count FROM "Recipe" WHERE source <> 'ai' GROUP BY 1 ORDER BY 2 DESC`;
  return res.status(200).json({
    total: recipes.length,
    sites: sites.filter((x) => x.key).map((x) => ({ value: x.key, label: siteLabel(x.key), count: Number(x.count) })),
    categories: CATEGORIES.map((c) => ({ value: c, count: cat.get(c) ?? 0 })).filter((c) => c.count > 0),
    cuisines: [...cui.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
  });
};

/** GET /recipe/taste — the household profile + what the editor needs. */
const getTaste = async (_req: AuthRequest, res: Response) => {
  const [profile, recipes] = await Promise.all([
    loadTaste(),
    prisma.recipe.findMany({ where: { source: { not: 'ai' } }, select: { cuisine: true } }),
  ]);
  const counts = new Map<string, number>();
  for (const r of recipes) if (r.cuisine) counts.set(r.cuisine, (counts.get(r.cuisine) ?? 0) + 1);
  return res.status(200).json({
    profile,
    groups: Object.entries(CUISINE_GROUPS).map(([id, g]) => ({
      id,
      label: g.label,
      cuisines: g.cuisines,
      count: g.cuisines.reduce((n, c) => n + (counts.get(c) ?? 0), 0),
    })),
    cuisines: [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value)),
    categories: CATEGORIES,
  });
};

/** PUT /recipe/taste — replace the profile (sanitized). Shared by the household. */
const putTaste = async (req: AuthRequest, res: Response) => {
  const profile = await saveTaste((req.body ?? {}) as Partial<TasteProfileData>, req.user!.id);
  return res.status(200).json({ profile });
};

/** GET /recipe/daily?day=YYYY-MM-DD — the nine, grouped by tier. */
const daily = async (req: AuthRequest, res: Response) => {
  const today = dayString();
  const day = typeof req.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.day) ? req.query.day : today;
  // Past days are read-only; only today may be generated on demand.
  if (day > today) return res.status(400).json({ message: 'That day has not happened yet' });
  const picks = day === today ? await ensureDailyPicks(day) : await loadDaily(day);
  const recipes = await prisma.recipe.findMany({ where: { id: { in: picks.map((p) => p.id) } }, select: SUMMARY_SELECT });
  const byId = new Map((await withFavorites(req.user!.id, recipes)).map((r) => [r.id, r]));
  return res.status(200).json({
    day,
    items: picks.map((p) => ({ tier: p.tier, recipe: byId.get(p.id) })).filter((p) => p.recipe),
  });
};

export const RANDOM_MAX = 40;

/**
 * GET /recipe/random?count=20&site=… — a fresh random handful from the
 * catalog (no AI answers), skipping "Not for us" dishes and their twins.
 */
const random = async (req: AuthRequest, res: Response) => {
  const count = Math.min(RANDOM_MAX, Math.max(1, int(req.query.count) ?? 20));
  const site = typeof req.query.site === 'string' && req.query.site ? req.query.site.slice(0, 120) : null;
  const rows = site
    ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Recipe" WHERE source <> 'ai' AND ${SITE_KEY_SQL} = ${site} ORDER BY random() LIMIT ${count * 3}`
    : await prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Recipe" WHERE source <> 'ai' ORDER BY random() LIMIT ${count * 3}`;
  const [ctx, pool] = await Promise.all([
    scoringContext(),
    prisma.recipe.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { ...SUMMARY_SELECT, ingredients: true } }),
  ]);
  const byId = new Map(pool.map((r) => [r.id, r]));
  const picked = rows
    .map((r) => byId.get(r.id))
    .filter((r): r is NonNullable<typeof r> => !!r && ctx.likeBad(r) < DISLIKE_EXCLUDE)
    .slice(0, count)
    .map(({ ingredients: _i, ...summary }) => summary);
  return res.status(200).json({ items: await withFavorites(req.user!.id, picked) });
};

const MAX_PINS = 30;
const MAX_SAVED_FILTERS = 30;

/** GET /recipe/prefs — this person's starred sources and saved filters. */
const prefs = async (req: AuthRequest, res: Response) => {
  const [user, saved] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { pinnedSites: true } }),
    prisma.savedFilter.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, query: true } }),
  ]);
  return res.status(200).json({ pinnedSites: user.pinnedSites, savedFilters: saved });
};

/** PUT /recipe/prefs/pins {sites} — replace the starred source keys. */
const putPins = async (req: AuthRequest, res: Response) => {
  const sites = req.body?.sites;
  if (!Array.isArray(sites) || sites.length > MAX_PINS || !sites.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 120)) {
    return res.status(400).json({ message: `sites: up to ${MAX_PINS} source keys` });
  }
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: { pinnedSites: [...new Set(sites as string[])] }, select: { pinnedSites: true } });
  return res.status(200).json(user);
};

/** POST /recipe/saved-filters {name, query} — save the current Browse filters. */
const saveFilter = async (req: AuthRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const query = typeof req.body?.query === 'string' ? req.body.query.trim().replace(/^\?/, '') : '';
  if (!name || name.length > 60) return res.status(400).json({ message: 'Name: 1–60 characters' });
  if (query.length > 1000) return res.status(400).json({ message: 'Those filters are too long' });
  if ((await prisma.savedFilter.count({ where: { userId: req.user!.id } })) >= MAX_SAVED_FILTERS) {
    return res.status(400).json({ message: `At most ${MAX_SAVED_FILTERS} saved filters; delete one first` });
  }
  const saved = await prisma.savedFilter.create({ data: { userId: req.user!.id, name, query }, select: { id: true, name: true, query: true } });
  return res.status(201).json(saved);
};

/** DELETE /recipe/saved-filters/:id — only your own. */
const deleteFilter = async (req: AuthRequest, res: Response) => {
  const { count } = await prisma.savedFilter.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  if (!count) return res.status(404).json({ message: 'Not found' });
  return res.status(200).json({ deleted: true });
};

/** GET /recipe/:id — full recipe. */
const read = async (req: AuthRequest, res: Response) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } });
  if (!recipe) return res.status(404).json({ message: 'Recipe not found' });
  const [fav, dislike] = await Promise.all([
    prisma.recipeFavorite.findUnique({ where: { userId_recipeId: { userId: req.user!.id, recipeId: recipe.id } } }),
    prisma.recipeDislike.findUnique({ where: { userId_recipeId: { userId: req.user!.id, recipeId: recipe.id } } }),
  ]);
  const favorite = !!fav;
  const { createdById, enrichedAt, ...rest } = recipe;
  const author = createdById && recipe.source === 'own'
    ? (await prisma.user.findUnique({ where: { id: createdById }, select: { username: true } }))?.username ?? null
    : null;
  return res.status(200).json({
    ...rest,
    estimated: !enrichedAt && recipe.source !== 'web' && recipe.source !== 'own',
    favorite,
    disliked: !!dislike,
    dislikeReason: dislike?.reason ?? null,
    author,
    canEdit: recipe.source === 'own' && (createdById === req.user!.id || req.user!.role === 'admin'),
  });
};

const addFavorite = async (req: AuthRequest, res: Response) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!recipe) return res.status(404).json({ message: 'Recipe not found' });
  await prisma.recipeFavorite.upsert({
    where: { userId_recipeId: { userId: req.user!.id, recipeId: recipe.id } },
    create: { userId: req.user!.id, recipeId: recipe.id },
    update: {},
  });
  return res.status(200).json({ favorite: true });
};

const removeFavorite = async (req: AuthRequest, res: Response) => {
  await prisma.recipeFavorite.deleteMany({ where: { userId: req.user!.id, recipeId: req.params.id } });
  return res.status(200).json({ favorite: false });
};

export const MAX_DISLIKE_REASON = 200;

/**
 * POST /recipe/:id/dislike {reason?} — "Not for us". Pushes this dish and
 * anything like it down for the whole household and out of the daily menu
 * (taste.service.ts); the AI sees it with the reason. Also drops it from
 * the caller's favourites, which would contradict it.
 */
const addDislike = async (req: AuthRequest, res: Response) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!recipe) return res.status(404).json({ message: 'Recipe not found' });
  const raw = (req.body ?? {}).reason;
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return res.status(400).json({ message: 'reason must be text' });
  const reason = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, MAX_DISLIKE_REASON) : null;
  const key = { userId_recipeId: { userId: req.user!.id, recipeId: recipe.id } };
  await prisma.$transaction([
    prisma.recipeDislike.upsert({ where: key, create: { userId: req.user!.id, recipeId: recipe.id, reason }, update: { reason } }),
    prisma.recipeFavorite.deleteMany({ where: { userId: req.user!.id, recipeId: recipe.id } }),
  ]);
  return res.status(200).json({ disliked: true, reason });
};

const removeDislike = async (req: AuthRequest, res: Response) => {
  await prisma.recipeDislike.deleteMany({ where: { userId: req.user!.id, recipeId: req.params.id } });
  return res.status(200).json({ disliked: false, reason: null });
};

/** GET /recipe/dislikes — everything the household marked "Not for us". */
const dislikes = async (_req: AuthRequest, res: Response) => {
  const rows = await prisma.recipeDislike.findMany({
    orderBy: { createdAt: 'desc' },
    select: { reason: true, createdAt: true, user: { select: { username: true } }, recipe: { select: SUMMARY_SELECT } },
  });
  return res.status(200).json(rows.map((r) => ({ ...r.recipe, favorite: false, reason: r.reason, by: r.user.username, at: r.createdAt })));
};

/** GET /recipe/ai/quota */
const aiQuota = async (req: AuthRequest, res: Response) => {
  return res.status(200).json(await getQuota(req.user!.id));
};

/** GET /recipe/ai/history — the caller's recent AI answers, newest first. */
const aiHistory = async (req: AuthRequest, res: Response) => {
  const requests = await prisma.aiRequest.findMany({
    where: { userId: req.user!.id, status: 'done', ...(req.params.id ? { id: req.params.id } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  if (req.params.id && !requests.length) return res.status(404).json({ message: 'Not found' });
  const ids = [...new Set(requests.flatMap((r) => r.recipeIds))];
  const recipes = await prisma.recipe.findMany({ where: { id: { in: ids } }, select: SUMMARY_SELECT });
  const byId = new Map((await withFavorites(req.user!.id, recipes)).map((r) => [r.id, r]));
  const out = requests.map((r) => {
      const meta = r.message ? (JSON.parse(r.message) as { message: string; reasons: Record<string, string> }) : null;
      const stale = r.webStatus === 'searching' && Date.now() - r.createdAt.getTime() > WEB_STALE_MS;
      return {
        id: r.id,
        prompt: r.prompt,
        createdAt: r.createdAt,
        webStatus: stale ? 'failed' : r.webStatus,
        webNote: stale ? 'The web search was interrupted.' : r.webNote,
        message: meta?.message ?? '',
        items: r.recipeIds
          .map((id) => ({ recipe: byId.get(id), reason: meta?.reasons[id] ?? '' }))
          .filter((x) => x.recipe),
      };
    });
  // GET /recipe/ai/:id — one answer (polled while its web search runs)
  return res.status(200).json(req.params.id ? out[0] : out);
};

/** POST /recipe/ai { prompt } — limited per user per day (quota.ts). */
const aiSuggest = async (req: AuthRequest, res: Response) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  if (prompt.length < 3) return res.status(400).json({ message: 'Tell me a little about what you feel like eating' });
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return res.status(400).json({ message: `Please keep it under ${MAX_PROMPT_LENGTH} characters` });
  }

  const requestId = await claimSlot(req.user!.id, prompt);
  if (!requestId) {
    const quota = await getQuota(req.user!.id);
    return res.status(429).json({ message: `That's all ${quota.limit} AI picks for today. They reset at midnight.`, quota });
  }

  try {
    const result = await suggestRecipes(req.user!.id, prompt);
    const reasons = Object.fromEntries(result.items.map((i) => [i.recipeId, i.reason]));
    await prisma.aiRequest.update({
      where: { id: requestId },
      data: {
        status: 'done',
        recipeIds: result.items.map((i) => i.recipeId),
        message: JSON.stringify({ message: result.message, reasons }),
      },
    });
    // Fewer than 3 catalog matches, or the dish itself is missing: look for real recipes online, in the background.
    const webStatus = (result.items.length < WEB_MAX || result.searchWeb) && webSearchEnabled() ? 'searching' : null;
    if (webStatus) {
      await prisma.aiRequest.update({ where: { id: requestId }, data: { webStatus } });
      void searchWebForRequest(requestId, req.user!.id, prompt, result.items.map((i) => i.recipeId));
    }
    const recipes = await prisma.recipe.findMany({ where: { id: { in: result.items.map((i) => i.recipeId) } }, select: SUMMARY_SELECT });
    const byId = new Map((await withFavorites(req.user!.id, recipes)).map((r) => [r.id, r]));
    return res.status(200).json({
      id: requestId,
      prompt,
      webStatus,
      webNote: null,
      message: result.message,
      items: result.items.map((i) => ({ recipe: byId.get(i.recipeId), reason: i.reason, generated: i.generated })).filter((x) => x.recipe),
      quota: await getQuota(req.user!.id),
    });
  } catch (err) {
    // Our failure, not the user's: give the slot back.
    await releaseSlot(requestId);
    const status = err instanceof BridgeError ? 503 : 500;
    console.error('[recipe/ai] suggest failed:', err);
    return res.status(status).json({
      message: status === 503 ? 'The AI kitchen is unavailable right now — your pick was not used up.' : 'Something went wrong — your pick was not used up.',
    });
  }
};

/** POST /recipe/import { url } — admin only: import any schema.org recipe page. */
const importUrl = async (req: AuthRequest, res: Response) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return res.status(400).json({ message: 'Not a valid URL' });
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(parsed.hostname)) {
    return res.status(400).json({ message: 'Only public http(s) URLs' });
  }
  try {
    const recipe = await fetchRecipeFromUrl(parsed.toString());
    if (!recipe) return res.status(422).json({ message: 'No schema.org recipe data found on that page' });
    const { recipe: saved, created } = await upsertRecipe(recipe);
    return res.status(created ? 201 : 200).json({ id: saved.id, title: saved.title, created });
  } catch (err) {
    return res.status(502).json({ message: `Could not fetch that page: ${(err as Error).message}` });
  }
};

export default { list, facets, random, prefs, putPins, saveFilter, deleteFilter, getTaste, putTaste, daily, read, addFavorite, removeFavorite, addDislike, removeDislike, dislikes, aiQuota, aiHistory, aiSuggest, importUrl };
