import { CATEGORIES } from '../lib/types';

// Prompts + JSON schemas for the two AI jobs. Schemas are enforced by the
// CLI (--json-schema), so the backend receives validated structured data,
// but everything is still re-validated/normalized in suggest.ts/enrich.ts.

const ingredientSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    quantity: { type: ['number', 'null'] },
    unit: { type: ['string', 'null'], description: 'g, kg, ml, l, tsp, tbsp, cup, clove, can, piece, pinch, or null' },
    note: { type: ['string', 'null'] },
  },
  required: ['name', 'quantity', 'unit', 'note'],
  additionalProperties: false,
};

export const generatedRecipeSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    cuisine: { type: ['string', 'null'] },
    categories: { type: 'array', items: { type: 'string', enum: [...CATEGORIES] } },
    servings: { type: 'integer', minimum: 1, maximum: 12 },
    prepMinutes: { type: 'integer', minimum: 0 },
    cookMinutes: { type: 'integer', minimum: 0 },
    difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
    caloriesPerServing: { type: 'integer', minimum: 0 },
    proteinGrams: { type: 'integer', minimum: 0 },
    fatGrams: { type: 'integer', minimum: 0 },
    carbsGrams: { type: 'integer', minimum: 0 },
    ingredients: { type: 'array', items: ingredientSchema, minItems: 1 },
    steps: { type: 'array', items: { type: 'string' }, minItems: 1 },
  },
  required: [
    'title', 'cuisine', 'categories', 'servings', 'prepMinutes', 'cookMinutes', 'difficulty',
    'caloriesPerServing', 'proteinGrams', 'fatGrams', 'carbsGrams', 'ingredients', 'steps',
  ],
  additionalProperties: false,
};

export const suggestSchema = {
  type: 'object',
  properties: {
    message: { type: 'string', description: 'One or two warm sentences addressed to the user about the selection.' },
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
    newRecipes: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        properties: { reason: { type: 'string' }, recipe: generatedRecipeSchema },
        required: ['reason', 'recipe'],
        additionalProperties: false,
      },
    },
  },
  required: ['message', 'picks', 'newRecipes'],
  additionalProperties: false,
};

export const SUGGEST_SYSTEM = `You are the recipe assistant of a private home cooking website.
The user describes what they want to cook or eat. You receive the site's catalog
(one recipe per line: id | title | cuisine | categories | difficulty | minutes | kcal).

Rules:
- Prefer recipes from the catalog. Return them in "picks" by exact id, best first, up to 6.
- Only when the catalog has fewer than 3 good matches, write new recipes in "newRecipes"
  (up to 3, so that picks + newRecipes is between 3 and 6 in total).
- New recipes must be real, cookable, home-kitchen recipes in English: precise metric
  quantities, concise numbered-style steps (one action per step, no fluff, no story).
  Nutrition is a per-serving estimate.
- "reason" is one short sentence on why it fits the request.
- Respect dietary constraints, allergies, available time and equipment the user mentions.
- Never invent catalog ids.
- If the request is not about food or cooking, return no picks or recipes and say so in "message".`;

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
