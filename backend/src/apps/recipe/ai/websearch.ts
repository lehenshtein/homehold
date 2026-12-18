import prisma from '../../../library/prisma';
import { safeFetch } from '../chat/net';
import { upsertRecipe } from '../importer';
import { parseRecipeHtml } from '../sources/jsonld';
import { callBridge } from './bridge';

// Ask AI, step 2: when the catalog has fewer than 3 good matches, look for
// REAL recipes on the web. The model only searches (WebSearch tool through
// the bridge) and returns page URLs; it writes nothing. The backend then
// reads each page itself and keeps it only if the page carries a complete
// schema.org Recipe (ingredients + steps). So every recipe shown comes from a
// real page, word for word, with its link. Runs in the background (the
// search alone can take ~a minute; the site's proxies time out at 60 s) and
// the page polls GET /recipe/ai/:id.

export const WEB_MAX = 3;
const CANDIDATES = 6;
export const WEB_STALE_MS = 10 * 60_000;

const SEARCH_SYSTEM = `You find recipes on the web for a home cooking website. Use web search.
Return only pages you actually saw in the search results, with their exact URLs: never make up a URL,
a recipe or a site. Prefer pages of real recipe sites and food blogs, written in English, that show a
full recipe (ingredients and method). Skip videos, forums, listicles/roundups ("25 best ..."), PDFs and
paywalled sites. If nothing fits, return an empty list.`;

const SEARCH_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      maxItems: CANDIDATES,
      items: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          title: { type: 'string' },
          reason: { type: 'string', description: 'One short sentence: why it fits the request.' },
        },
        required: ['url', 'title', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
};

interface SearchOutput {
  results: Array<{ url: string; title: string; reason: string }>;
}

function host(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

/** Reads one page; a complete Recipe or null. */
async function readRecipe(url: string) {
  try {
    const page = await safeFetch(url, { accept: 'text/html,application/xhtml+xml', maxBytes: 4 * 1024 * 1024, timeoutMs: 20_000 });
    if (page.status < 200 || page.status >= 300) return null;
    const recipe = parseRecipeHtml(page.body.toString('utf8'), page.url);
    if (!recipe || !recipe.ingredients.length || !recipe.steps.length) return null;
    if (/[\u0400-\u04FF]/.test(recipe.title)) return null; // the catalog is English
    return recipe;
  } catch {
    return null;
  }
}

export async function searchWebForRequest(requestId: string, userId: string, prompt: string, haveIds: string[]): Promise<void> {
  const done = async (data: { webStatus: string; webNote: string; recipeIds?: string[]; message?: string }) => {
    await prisma.aiRequest.update({ where: { id: requestId }, data }).catch(() => undefined);
  };
  try {
    const { data } = await callBridge<SearchOutput>({
      system: SEARCH_SYSTEM,
      prompt: `What the household asked for:\n"""${prompt}"""\n\nFind up to ${CANDIDATES} recipe pages that match it.`,
      schema: SEARCH_SCHEMA,
      model: process.env.AI_MODEL || 'sonnet',
      timeoutMs: 150_000,
      webSearch: true,
    });
    const found: Array<{ id: string; reason: string }> = [];
    const seen = new Set(haveIds);
    for (const r of (data.results ?? []).slice(0, CANDIDATES)) {
      if (found.length >= WEB_MAX) break;
      if (typeof r.url !== 'string' || !/^https?:\/\//.test(r.url)) continue;
      const recipe = await readRecipe(r.url);
      if (!recipe) continue;
      // already in the pantry: use it as it is (it may have been corrected since)
      const existing = await prisma.recipe.findUnique({ where: { source_sourceId: { source: recipe.source, sourceId: recipe.sourceId } }, select: { id: true } });
      const saved = existing ?? (await upsertRecipe(recipe, userId)).recipe;
      if (seen.has(saved.id)) continue;
      seen.add(saved.id);
      found.push({ id: saved.id, reason: `Found online at ${host(recipe.sourceUrl ?? r.url)}. ${String(r.reason ?? '').slice(0, 200)}`.trim() });
    }

    const row = await prisma.aiRequest.findUnique({ where: { id: requestId } });
    if (!row) return;
    const meta = row.message ? (JSON.parse(row.message) as { message: string; reasons: Record<string, string> }) : { message: '', reasons: {} };
    for (const f of found) meta.reasons[f.id] = f.reason;
    await done({
      webStatus: 'done',
      webNote: found.length
        ? `Found ${found.length} more recipe${found.length === 1 ? '' : 's'} online and added ${found.length === 1 ? 'it' : 'them'} to the pantry.`
        : 'Nothing suitable online either (only pages with a complete recipe count).',
      recipeIds: [...found.map((f) => f.id), ...row.recipeIds], // the real thing first
      message: JSON.stringify(meta),
    });
  } catch (err) {
    console.error('[recipe/ai] web search failed:', err);
    await done({ webStatus: 'failed', webNote: 'The web search did not work this time.' });
  }
}
