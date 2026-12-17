import { apiFetch } from '../api';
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
  source: 'mealdb' | 'web' | 'ai';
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
}

export interface Filters {
  search: string;
  category: string[];
  difficulty: Difficulty[];
  cuisine: string;
  maxMinutes: number | null;
  maxCalories: number | null;
  exotic: boolean;
  sort: 'title' | 'quick' | 'light' | 'new';
}

export interface Facets {
  total: number;
  categories: Array<{ value: string; count: number }>;
  cuisines: Array<{ value: string; count: number }>;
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
  createdAt?: string;
  quota?: Quota;
}

function filterQuery(f: Partial<Filters> & { favorites?: boolean; page?: number }): string {
  const p = new URLSearchParams();
  if (f.search) p.set('search', f.search);
  if (f.category?.length) p.set('category', f.category.join(','));
  if (f.difficulty?.length) p.set('difficulty', f.difficulty.join(','));
  if (f.cuisine) p.set('cuisine', f.cuisine);
  if (f.maxMinutes) p.set('maxMinutes', String(f.maxMinutes));
  if (f.maxCalories) p.set('maxCalories', String(f.maxCalories));
  if (f.exotic) p.set('exotic', '1');
  if (f.favorites) p.set('favorites', '1');
  if (f.sort && f.sort !== 'title') p.set('sort', f.sort);
  if (f.page && f.page > 1) p.set('page', String(f.page));
  p.set('pageSize', '24');
  return p.toString();
}

export const recipesApi = {
  list: (f: Partial<Filters> & { favorites?: boolean; page?: number }) =>
    apiFetch<{ total: number; page: number; items: RecipeSummary[] }>(`/recipe?${filterQuery(f)}`),
  facets: () => apiFetch<Facets>('/recipe/facets'),
  daily: () => apiFetch<{ day: string; items: Array<{ tier: Tier; recipe: RecipeSummary }> }>('/recipe/daily'),
  get: (id: string) => apiFetch<RecipeDetail>(`/recipe/${encodeURIComponent(id)}`),
  favorite: (id: string, on: boolean) =>
    apiFetch<{ favorite: boolean }>(`/recipe/${encodeURIComponent(id)}/favorite`, { method: on ? 'POST' : 'DELETE' }),
  quota: () => apiFetch<Quota>('/recipe/ai/quota'),
  history: () => apiFetch<AiAnswer[]>('/recipe/ai/history'),
  ask: (prompt: string) => apiFetch<AiAnswer>('/recipe/ai', { method: 'POST', body: JSON.stringify({ prompt }) }),
  importUrl: (url: string) =>
    apiFetch<{ id: string; title: string; created: boolean }>('/recipe/import', { method: 'POST', body: JSON.stringify({ url }) }),
};
