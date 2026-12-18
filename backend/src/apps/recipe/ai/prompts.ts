
// Prompts + JSON schemas for the two AI jobs. Schemas are enforced by the
// CLI (--json-schema), so the backend receives validated structured data,
// but everything is still re-validated/normalized in suggest.ts/enrich.ts.

export const suggestSchema = {
  type: 'object',
  properties: {
    message: { type: 'string', description: 'One or two warm sentences addressed to the user about the selection.' },
    searchWeb: {
      type: 'boolean',
      description: 'true when the pantry has no recipe that really is what they asked for (e.g. a specific dish that is missing and only near-substitutes exist); the site then looks for real recipes online.',
    },
    picks: {
      type: 'array',
      maxItems: 6,
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, reason: { type: 'string' } },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['message', 'picks', 'searchWeb'],
  additionalProperties: false,
};

export const SUGGEST_SYSTEM = `You are the recipe assistant of a private home cooking website.
The user describes what they want to cook or eat. You receive the site's catalog
(one recipe per line: id | title | cuisine | categories | difficulty | minutes | kcal).

Rules:
- Pick ONLY from the catalog. Return them in "picks" by exact id, best first, up to 6.
- Never write, invent or adapt recipes. If fewer recipes fit, return fewer (even none) and
  say so plainly in "message" (e.g. that nothing in the pantry matches the request);
  Set "searchWeb" to true whenever the exact thing they asked for is not in the catalog (even if you
  return near-substitutes): the site will then look for real recipes online by itself, so don't tell
  them to go and search or paste links.
- "reason" is one short sentence on why it fits the request.
- Respect dietary constraints, allergies, available time and equipment the user mentions.
- Never invent catalog ids.
- If the request is not about food or cooking, return no picks and say so in "message".`;

export function suggestPrompt(userRequest: string, catalogLines: string[]): string {
  return `Catalog:\n${catalogLines.join('\n')}\n\nUser request:\n"""${userRequest}"""`;
}

export const enrichSchema = {
  type: 'object',
  properties: {
    recipes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          servings: { type: 'integer', minimum: 1, maximum: 24 },
          prepMinutes: { type: 'integer', minimum: 0 },
          cookMinutes: { type: 'integer', minimum: 0 },
          difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
          caloriesPerServing: { type: 'integer', minimum: 0 },
          proteinGrams: { type: 'integer', minimum: 0 },
          fatGrams: { type: 'integer', minimum: 0 },
          carbsGrams: { type: 'integer', minimum: 0 },
        },
        required: ['id', 'servings', 'prepMinutes', 'cookMinutes', 'difficulty', 'caloriesPerServing', 'proteinGrams', 'fatGrams', 'carbsGrams'],
        additionalProperties: false,
      },
    },
  },
  required: ['recipes'],
  additionalProperties: false,
};

export const ENRICH_SYSTEM = `You estimate practical metadata for recipes.
For each recipe return: servings the quantities make, active prep minutes, cooking
minutes (oven/stove/resting time that is required), difficulty for a confident home cook
(easy = few steps and basic technique; hard = long, multi-component or demanding
technique), and per-serving nutrition estimates (kcal, protein/fat/carbs grams).
Be realistic; don't round everything to 30. Return one entry per input id.`;
