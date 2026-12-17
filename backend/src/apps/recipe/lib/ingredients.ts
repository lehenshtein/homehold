import { Ingredient } from './types';

// Turns free-text measures ("1 1/2 cups", "200g", "2-3 cloves", "½ tsp",
// "Pinch") into { quantity, quantityMax, unit, note } so the site can scale
// them by servings. Anything without a leading number stays unscalable
// (quantity: null) and is shown verbatim — never guess a number.

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75,
  '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
};

const UNIT_ALIASES: Record<string, string> = {
  g: 'g', gr: 'g', gram: 'g', grams: 'g', gramme: 'g', grammes: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  mg: 'mg',
  ml: 'ml', millilitre: 'ml', milliliter: 'ml', millilitres: 'ml', milliliters: 'ml',
  cl: 'cl', dl: 'dl',
  l: 'l', litre: 'l', liter: 'l', litres: 'l', liters: 'l',
  tsp: 'tsp', tsps: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', t: 'tsp',
  tbsp: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbls: 'tbsp', tblsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbl: 'tbsp',
  cup: 'cup', cups: 'cup', c: 'cup',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  pinch: 'pinch', pinches: 'pinch',
  dash: 'dash', dashes: 'dash',
  clove: 'clove', cloves: 'clove',
  can: 'can', cans: 'can', tin: 'tin', tins: 'tin',
  slice: 'slice', slices: 'slice',
  piece: 'piece', pieces: 'piece',
  bunch: 'bunch', bunches: 'bunch',
  handful: 'handful', handfuls: 'handful',
  sprig: 'sprig', sprigs: 'sprig',
  stick: 'stick', sticks: 'stick',
  leaf: 'leaf', leaves: 'leaf',
  packet: 'packet', packets: 'packet', pack: 'pack', packs: 'pack',
  jar: 'jar', jars: 'jar',
  large: 'large', medium: 'medium', small: 'small',
  whole: 'whole',
};

const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?\s*[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])`;
const LEADING = new RegExp(String.raw`^\s*(${NUMBER})(?:\s*(?:-|–|—|to)\s*(${NUMBER}))?\s*(.*)$`, 'i');

export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) return Number(m[2]) === 0 ? null : Number(m[1]) / Number(m[2]);
  m = s.match(/^(\d+(?:\.\d+)?)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])?$/);
  if (m) return Number(m[1]) + (m[2] ? UNICODE_FRACTIONS[m[2]] : 0);
  if (s.length === 1 && UNICODE_FRACTIONS[s] !== undefined) return UNICODE_FRACTIONS[s];
  return null;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// Splits "rest" (text after the number) into a known unit + remaining note.
// "g" glued to the number ("200g") arrives here as "g".
function splitUnit(rest: string): { unit: string | null; note: string | null } {
  const cleaned = rest.trim().replace(/\s+/g, ' ');
  if (!cleaned) return { unit: null, note: null };
  const m = cleaned.match(/^([a-zA-Z]+)\.?(?:\s+(.*))?$/);
  if (m) {
    const alias = UNIT_ALIASES[m[1].toLowerCase()];
    if (alias) return { unit: alias, note: m[2]?.trim() || null };
  }
  return { unit: null, note: cleaned };
}

/** Parse a measure string that accompanies a separate ingredient name (TheMealDB style). */
export function parseMeasure(name: string, measure: string | null | undefined): Ingredient {
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const text = (measure ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { name: cleanName, quantity: null, quantityMax: null, unit: null, note: null };

  const m = text.match(LEADING);
  if (m) {
    const quantity = parseNumber(m[1]);
    const max = m[2] ? parseNumber(m[2]) : null;
    if (quantity !== null) {
      const { unit, note } = splitUnit(m[3] ?? '');
      return { name: cleanName, quantity: round(quantity), quantityMax: max !== null ? round(max) : null, unit, note };
    }
  }

  // Unit word without number: "Pinch", "Dash" -> quantity 1 of that unit is
  // a guess, so keep it as a verbatim note instead.
  return { name: cleanName, quantity: null, quantityMax: null, unit: null, note: text };
}

/**
 * Parse a full ingredient line (schema.org recipeIngredient style), e.g.
 * "2 tbsp olive oil", "1 1/2 cups flour, sifted", "Salt to taste".
 */
export function parseIngredientLine(line: string): Ingredient {
  const text = decodeEntities(line).trim().replace(/\s+/g, ' ');
  const m = text.match(LEADING);
  if (m) {
    const quantity = parseNumber(m[1]);
    const max = m[2] ? parseNumber(m[2]) : null;
    if (quantity !== null) {
      let rest = (m[3] ?? '').trim().replace(/^x\s+/i, '');
      let unit: string | null = null;
      // "2 x 400g cans chopped tomatoes" -> 2 can, note "400g"
      const pack = rest.match(/^(\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|lb))\s+(cans?|tins?|jars?|packs?|packets?)\s+(?:of\s+)?(.+)$/i);
      if (pack) {
        const { name, note } = splitNameNote(pack[3]);
        return {
          name,
          quantity: round(quantity),
          quantityMax: max !== null ? round(max) : null,
          unit: UNIT_ALIASES[pack[2].toLowerCase()],
          note: [pack[1].replace(/\s+/g, ''), note].filter(Boolean).join('; '),
        };
      }
      const u = rest.match(/^([a-zA-Z]+)\.?\s+(.*)$/);
      if (u && UNIT_ALIASES[u[1].toLowerCase()]) {
        unit = UNIT_ALIASES[u[1].toLowerCase()];
        rest = u[2];
      }
      rest = rest.replace(/^of\s+/i, '');
      const { name, note } = splitNameNote(rest);
      return {
        name,
        quantity: round(quantity),
        quantityMax: max !== null ? round(max) : null,
        unit,
        note,
      };
    }
  }
  const { name, note } = splitNameNote(text);
  return { name, quantity: null, quantityMax: null, unit: null, note };
}

/**
 * "chicken breast (boneless & skinless, $2.57**), cubed" ->
 *   name "chicken breast", note "boneless & skinless; cubed".
 * Strips budget-blog price tags and footnote asterisks; parentheticals and
 * anything after a top-level comma become the note.
 */
export function splitNameNote(raw: string): { name: string; note: string | null } {
  const cleaned = raw
    .replace(/,?\s*\$\d+(?:\.\d+)?\**/g, '')
    .replace(/\*+/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const notes: string[] = [];
  const withoutParens = cleaned.replace(/\(([^()]*)\)/g, (_, inner: string) => {
    if (inner.trim()) notes.push(inner.trim());
    return '';
  });
  const [head, ...tail] = withoutParens.split(',');
  if (tail.join(',').trim()) notes.push(tail.join(',').trim());
  const name = head.replace(/\s+/g, ' ').trim().replace(/\s+([,.;:])/g, '$1');
  return { name: name || cleaned, note: notes.length ? notes.join('; ') : null };
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
