import { apiFetch, getToken } from '../api';
import type { Ingredient } from './scale';

export type Difficulty = 'easy' | 'medium' | 'hard';
export type Tier = 'easy' | 'medium' | 'adventurous';

export interface RecipeSummary {
  id: string;
  title: string;
  image: string | null;
  cuisine: string | null;
  categories: string[];
  difficulty: Difficulty;
  totalMinutes: number | null;
  calories: number | null;
  source: 'mealdb' | 'web' | 'ai' | 'own';
  exotic: boolean;
  favorite: boolean;
}

export interface RecipeDetail extends Omit<RecipeSummary, 'favorite'> {
  sourceUrl: string | null;
  servings: number;
  prepMinutes: number | null;
  cookMinutes: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  ingredients: Ingredient[];
  steps: string[];
  estimated: boolean;
  favorite: boolean;
  /** The caller marked it "Not for us" (steers the whole household away). */
  disliked: boolean;
  dislikeReason: string | null;
  /** Remarks from the Kitchen AI chat (checks, corrections, tips) */
  kitchenNotes: string | null;
  photos: string[];
  author: string | null;
  canEdit: boolean;
}

export interface Filters {
  search: string;
  category: string[];
  difficulty: Difficulty[];
  cuisine: string;
  maxMinutes: number | null;
  maxCalories: number | null;
  exotic: boolean;
  /** source key: 'mealdb' | 'own' | 'web:<host>' (see facets.sites) */
  site: string;
  sort: 'taste' | 'title' | 'quick' | 'light' | 'new';
}

export interface Facets {
  total: number;
  categories: Array<{ value: string; count: number }>;
  cuisines: Array<{ value: string; count: number }>;
  sites: Array<{ value: string; label: string; count: number }>;
}

export interface SavedFilter {
  id: string;
  name: string;
  query: string;
}

export interface KitchenPrefs {
  pinnedSites: string[];
  savedFilters: SavedFilter[];
}

export interface Quota {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
}

export interface AiItem {
  recipe: RecipeSummary;
  reason: string;
  generated?: boolean;
}

export interface AiAnswer {
  id: string;
  prompt: string;
  message: string;
  items: AiItem[];
  /** catalog had too few matches: real recipes are being looked up online */
  webStatus?: 'searching' | 'done' | 'failed' | null;
  webNote?: string | null;
  createdAt?: string;
  quota?: Quota;
}

function filterQuery(f: Partial<Filters> & { favorites?: boolean; own?: boolean; page?: number }): string {
  const p = new URLSearchParams();
  if (f.search) p.set('search', f.search);
  if (f.category?.length) p.set('category', f.category.join(','));
  if (f.difficulty?.length) p.set('difficulty', f.difficulty.join(','));
  if (f.cuisine) p.set('cuisine', f.cuisine);
  if (f.maxMinutes) p.set('maxMinutes', String(f.maxMinutes));
  if (f.maxCalories) p.set('maxCalories', String(f.maxCalories));
  if (f.exotic) p.set('exotic', '1');
  if (f.site) p.set('site', f.site);
  if (f.favorites) p.set('favorites', '1');
  if (f.own) p.set('source', 'own');
  if (f.sort) p.set('sort', f.sort);
  if (f.page && f.page > 1) p.set('page', String(f.page));
  p.set('pageSize', '24');
  return p.toString();
}

export type Level = -3 | -1 | 0 | 1 | 2;

export interface TasteProfile {
  cuisineWeights: Record<string, number>;
  categoryWeights: Record<string, number>;
  lovedIngredients: string[];
  avoidIngredients: string[];
  notes: string;
  updatedAt?: string | null;
}

export interface TasteResponse {
  profile: TasteProfile;
  groups: Array<{ id: string; label: string; cuisines: string[]; count: number }>;
  cuisines: Array<{ value: string; count: number }>;
  categories: string[];
}

export interface OwnRecipeInput {
  title: string;
  cuisine: string;
  categories: string[];
  servings: string;
  prepMinutes: string;
  cookMinutes: string;
  difficulty: string;
  calories: string;
  ingredients: string;
  steps: string;
  sourceUrl: string;
  photos: string[];
}

export const recipesApi = {
  list: (f: Partial<Filters> & { favorites?: boolean; own?: boolean; page?: number }) =>
    apiFetch<{ total: number; page: number; items: RecipeSummary[] }>(`/recipe?${filterQuery(f)}`),
  facets: () => apiFetch<Facets>('/recipe/facets'),
  prefs: () => apiFetch<KitchenPrefs>('/recipe/prefs'),
  putPins: (sites: string[]) => apiFetch<{ pinnedSites: string[] }>('/recipe/prefs/pins', { method: 'PUT', body: JSON.stringify({ sites }) }),
  saveFilter: (name: string, query: string) => apiFetch<SavedFilter>('/recipe/saved-filters', { method: 'POST', body: JSON.stringify({ name, query }) }),
  deleteFilter: (id: string) => apiFetch<{ deleted: boolean }>(`/recipe/saved-filters/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  random: (count = 20) => apiFetch<{ items: RecipeSummary[] }>(`/recipe/random?count=${count}`),
  daily: () => apiFetch<{ day: string; items: Array<{ tier: Tier; recipe: RecipeSummary }> }>('/recipe/daily'),
  get: (id: string) => apiFetch<RecipeDetail>(`/recipe/${encodeURIComponent(id)}`),
  favorite: (id: string, on: boolean) =>
    apiFetch<{ favorite: boolean }>(`/recipe/${encodeURIComponent(id)}/favorite`, { method: on ? 'POST' : 'DELETE' }),
  dislike: (id: string, on: boolean, reason?: string) =>
    apiFetch<{ disliked: boolean; reason: string | null }>(`/recipe/${encodeURIComponent(id)}/dislike`, {
      method: on ? 'POST' : 'DELETE',
      ...(on ? { body: JSON.stringify({ reason: reason ?? '' }) } : {}),
    }),
  quota: () => apiFetch<Quota>('/recipe/ai/quota'),
  history: () => apiFetch<AiAnswer[]>('/recipe/ai/history'),
  answer: (id: string) => apiFetch<AiAnswer>(`/recipe/ai/${encodeURIComponent(id)}`),
  ask: (prompt: string) => apiFetch<AiAnswer>('/recipe/ai', { method: 'POST', body: JSON.stringify({ prompt }) }),
  similar: (id: string) => apiFetch<RecipeSummary[]>(`/recipe/${encodeURIComponent(id)}/similar`),
  taste: () => apiFetch<TasteResponse>('/recipe/taste'),
  saveTaste: (profile: TasteProfile) => apiFetch<{ profile: TasteProfile }>('/recipe/taste', { method: 'PUT', body: JSON.stringify(profile) }),
  createOwn: (input: OwnRecipeInput) => apiFetch<{ id: string }>('/recipe/own', { method: 'POST', body: JSON.stringify(input) }),
  updateOwn: (id: string, input: OwnRecipeInput) =>
    apiFetch<{ id: string }>(`/recipe/own/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteOwn: (id: string) => apiFetch<{ ok: true }>(`/recipe/own/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Uploads a browser-resized image; returns its served URL. */
  upload: async (blob: Blob): Promise<string> => {
    const res = await fetch('/api/recipe/upload', {
      method: 'POST',
      headers: { 'content-type': blob.type, authorization: getToken() ?? '' },
      body: blob,
    });
    const data = (await res.json().catch(() => ({}))) as { url?: string; message?: string };
    if (!res.ok || !data.url) throw new Error(data.message || `Upload failed (${res.status})`);
    return data.url;
  },
  importUrl: (url: string) =>
    apiFetch<{ id: string; title: string; created: boolean }>('/recipe/import', { method: 'POST', body: JSON.stringify({ url }) }),
};
