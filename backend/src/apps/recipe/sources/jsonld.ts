import { decodeEntities, parseIngredientLine } from '../lib/ingredients';
import { splitSteps } from '../lib/classify';
import { finalizeRecipe } from '../lib/normalize';
import { NormalizedRecipe } from '../lib/types';
import { politeFetch } from './http';

// Generic importer for any recipe page that publishes schema.org/Recipe as
// JSON-LD — which almost every recipe site does for Google rich results.
// Reading only the structured data is what gives "ingredients + method, no
// ads, no life story": the blog prose never enters the pipeline.

type Json = unknown;

function asArray<T>(v: T | T[] | null | undefined): T[] {
  if (v === null || v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function isRecipeNode(node: Json): node is Record<string, Json> {
  if (!node || typeof node !== 'object') return false;
  const type = (node as Record<string, Json>)['@type'];
  return asArray(type as string | string[]).some((t) => typeof t === 'string' && t.toLowerCase() === 'recipe');
}

function findRecipe(node: Json): Record<string, Json> | null {
  if (!node || typeof node !== 'object') return null;
  if (isRecipeNode(node)) return node;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n);
      if (r) return r;
    }
    return null;
  }
  const obj = node as Record<string, Json>;
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    const r = findRecipe(obj[key]);
    if (r) return r;
  }
  return null;
}

export function extractJsonLdBlocks(html: string): Json[] {
  const blocks: Json[] = [];
  // type attribute may be quoted or not (minified HTML: type=application/ld+json)
  const re = /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const raw = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try {
      blocks.push(JSON.parse(raw));
    } catch {
      // Some sites emit invalid JSON (raw newlines in strings): one retry
      // with control characters flattened, then give up on this block.
      try {
        blocks.push(JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' ')));
      } catch {
        /* skip */
      }
    }
  }
  return blocks;
}

// ISO 8601 duration ("PT1H30M", "P0DT0H45M") -> minutes
export function isoDurationToMinutes(v: Json): number | null {
  if (typeof v !== 'string') return null;
  const m = v.match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  const minutes = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60;
  return minutes > 0 ? Math.round(minutes) : null;
}

function firstNumber(v: Json): number | null {
  for (const item of asArray(v as Json[])) {
    if (typeof item === 'number') return item;
    if (typeof item === 'string') {
      const m = item.match(/\d+(?:[.,]\d+)?/);
      if (m) return Number(m[0].replace(',', '.'));
    }
  }
  return null;
}

function text(v: Json): string {
  if (typeof v === 'string') return decodeEntities(v.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (v && typeof v === 'object' && 'text' in (v as object)) return text((v as Record<string, Json>).text);
  if (v && typeof v === 'object' && 'name' in (v as object)) return text((v as Record<string, Json>).name);
  return '';
}

// recipeInstructions comes as: a string, string[], HowToStep[], or
// HowToSection[] containing itemListElement HowToStep[].
function instructions(v: Json): string[] {
  const out: string[] = [];
  const walk = (node: Json) => {
    if (typeof node === 'string') {
      out.push(...splitSteps(decodeEntities(node.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ''))));
      return;
    }
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === 'object') {
      const obj = node as Record<string, Json>;
      if (obj.itemListElement) return walk(obj.itemListElement);
      const t = text(obj.text ?? obj.name);
      if (t) out.push(t);
    }
  };
  walk(v);
  return out;
}

function imageUrl(v: Json): string | null {
  for (const item of asArray(v as Json[])) {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      const url = (item as Record<string, Json>).url ?? (item as Record<string, Json>)['@id'];
      if (typeof url === 'string') return url;
    }
  }
  return null;
}

export function parseRecipeHtml(html: string, pageUrl: string): NormalizedRecipe | null {
  let node: Record<string, Json> | null = null;
  for (const block of extractJsonLdBlocks(html)) {
    node = findRecipe(block);
    if (node) break;
  }
  if (!node) return null;

  const title = text(node.name);
  const ingredientLines = asArray(node.recipeIngredient as Json[]).map(text).filter(Boolean);
  const steps = instructions(node.recipeInstructions);
  if (!title || ingredientLines.length === 0 || steps.length === 0) return null;

  const nutrition = (node.nutrition ?? {}) as Record<string, Json>;
  const canonical = typeof node.url === 'string' && node.url.startsWith('http') ? node.url : pageUrl;
  const categories = [...asArray(node.recipeCategory as Json[]), ...asArray(node.keywords as Json[])]
    .flatMap((c) => (typeof c === 'string' ? c.split(',') : []))
    .map((c) => c.trim())
    .filter(Boolean);

  return finalizeRecipe({
    source: 'web',
    sourceId: canonical.replace(/[?#].*$/, '').replace(/\/$/, ''),
    sourceUrl: canonical,
    title,
    image: imageUrl(node.image),
    cuisine: text(asArray(node.recipeCuisine as Json[])[0] ?? '') || null,
    sourceCategories: categories,
    servings: firstNumber(node.recipeYield),
    prepMinutes: isoDurationToMinutes(node.prepTime),
    cookMinutes: isoDurationToMinutes(node.cookTime),
    totalMinutes: isoDurationToMinutes(node.totalTime),
    calories: firstNumber(nutrition.calories),
    protein: firstNumber(nutrition.proteinContent),
    fat: firstNumber(nutrition.fatContent),
    carbs: firstNumber(nutrition.carbohydrateContent),
    ingredients: ingredientLines.map(parseIngredientLine),
    steps,
  });
}

export async function fetchRecipeFromUrl(url: string): Promise<NormalizedRecipe | null> {
  const html = await politeFetch(url, { accept: 'text/html,application/xhtml+xml' });
  return parseRecipeHtml(html, url);
}
