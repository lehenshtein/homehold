import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource-variable/inter';
import '../recipes/recipes.css';
import { fetchMe, isLoggedIn, login, logout, type CurrentUser } from '../auth';
import { escapeHtml, formValue, onFormSubmit, setHtml } from '../dom-utils';
import {
  recipesApi,
  type AiAnswer, type Difficulty, type Facets, type Filters, type Quota, type RecipeDetail, type RecipeSummary, type Tier,
} from '../recipes/api';
import { formatAmount, scaleFactor, scaleIngredient } from '../recipes/scale';
import { newEditor, renderEditor, wireEditor, type EditorState } from '../recipes/ours';
import { renderTaste, wireTaste } from '../recipes/taste-view';
import { chatPageChanged, mountChat, unmountChat } from '../recipes/chat';
import { mountSites, unmountSites } from '../recipes/sites';
import { mountAddToList, mountShopping, unmountShopping } from '../recipes/shopping';
import type { KitchenPrefs, TasteProfile, TasteResponse } from '../recipes/api';

// homehold.website/recipes — one page, several views, URL-addressable via
// query params (?view=browse, ?r=<id>) so Telegram links open a recipe
// directly. Same render-into-#app approach as notes.ts, with the same
// rule: anything typed into (search, AI prompt) is never re-rendered while
// focused — only its result containers are (setHtml).

type View = 'today' | 'browse' | 'random' | 'ours' | 'edit' | 'favorites' | 'taste' | 'ai' | 'sites' | 'shopping';
const VIEWS: View[] = ['today', 'browse', 'random', 'ours', 'edit', 'favorites', 'taste', 'ai', 'sites', 'shopping'];

interface State {
  checking: boolean;
  user: CurrentUser | null;
  view: View;
  recipeId: string | null;
  error: string | null;
  busy: boolean;
  daily: { day: string; items: Array<{ tier: Tier; recipe: RecipeSummary }> } | null;
  facets: Facets | null;
  filters: Filters;
  list: { total: number; page: number; items: RecipeSummary[] } | null;
  favorites: RecipeSummary[] | null;
  /** "Random" tab: 20 recipes, reshuffled on demand */
  random: RecipeSummary[] | null;
  /** "Not for us" form open on the recipe page */
  dislikeOpen: boolean;
  detail: RecipeDetail | null;
  servings: number;
  checked: Set<number>;
  quota: Quota | null;
  history: AiAnswer[] | null;
  asking: boolean;
  answer: AiAnswer | null;
  aiError: string | null;
  showFilters: boolean;
  /** starred sources + saved filter sets (per account) */
  prefs: KitchenPrefs | null;
  /** "Save these filters" name box open */
  savingFilter: boolean;
  ours: RecipeSummary[] | null;
  editId: string | null;
  editor: EditorState | null;
  taste: TasteResponse | null;
  tasteDraft: TasteProfile | null;
  similar: RecipeSummary[] | null;
  photoIndex: number;
  aiPrefill: string;
}

const EMPTY_FILTERS: Filters = {
  search: '', category: [], difficulty: [], cuisine: '', maxMinutes: null, maxCalories: null, exotic: false, site: '', sort: 'taste',
};

const state: State = {
  checking: isLoggedIn(),
  user: null,
  view: 'today',
  recipeId: null,
  error: null,
  busy: false,
  daily: null,
  facets: null,
  filters: { ...EMPTY_FILTERS },
  list: null,
  favorites: null,
  random: null,
  prefs: null,
  savingFilter: false,
  dislikeOpen: false,
  detail: null,
  servings: 4,
  checked: new Set(),
  quota: null,
  history: null,
  asking: false,
  answer: null,
  aiError: null,
  showFilters: false,
  ours: null,
  editId: null,
  editor: null,
  taste: null,
  tasteDraft: null,
  similar: null,
  photoIndex: 0,
  aiPrefill: '',
};

const TIER_COPY: Record<Tier, { title: string; sub: string }> = {
  easy: { title: 'Quick & easy', sub: 'Thirty minutes or so, nothing fussy.' },
  medium: { title: 'Worth the time', sub: 'A little more effort for a proper dinner.' },
  adventurous: { title: 'Adventurous', sub: 'Unfamiliar flavours, longer projects.' },
};

const CATEGORY_LABELS: Record<string, string> = {
  breakfast: 'Breakfast', soup: 'Soups', salad: 'Salads', starter: 'Starters', meat: 'Meat', poultry: 'Poultry',
  fish: 'Fish & seafood', vegetarian: 'Vegetarian', vegan: 'Vegan', pasta: 'Pasta & noodles', side: 'Sides',
  baking: 'Baking', dessert: 'Desserts',
};

const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Challenging' };

const AI_EXAMPLES = [
  'Something warming with what’s left: chickpeas, spinach, half a lemon',
  'A light fish dinner under 30 minutes, no dairy',
  'An impressive vegetarian main for six guests',
  'Comfort food for a rainy Sunday',
];

// ---------- helpers ----------

function minutes(min: number | null): string | null {
  if (!min) return null;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

function meta(r: Pick<RecipeSummary, 'totalMinutes' | 'calories' | 'cuisine'>): string {
  return [minutes(r.totalMinutes), r.calories ? `${r.calories} kcal` : null, r.cuisine].filter(Boolean).map((s) => escapeHtml(String(s))).join('<span class="dot">·</span>');
}

function hue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 360;
}

// AI-written recipes have no photo: an elegant typographic plate instead.
function picture(r: { title: string; image: string | null }, cls = ''): string {
  if (r.image) {
    return `<img class="k-img ${cls}" src="${escapeHtml(r.image)}" alt="" data-title="${escapeHtml(r.title)}" loading="lazy" decoding="async" />`;
  }
  return `<div class="k-img k-plate ${cls}" style="--h:${hue(r.title)}"><span>${escapeHtml(r.title)}</span></div>`;
}

// A picture that fails to load (source site gone, blocked) becomes the same
// typographic plate as a recipe without a picture. One capture-phase
// listener: error events don't bubble.
let plateFallbackInstalled = false;
function installPlateFallback(): void {
  if (plateFallbackInstalled) return;
  plateFallbackInstalled = true;
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.classList.contains('k-img')) return;
      const extra = [...img.classList].filter((c) => c !== 'k-img').join(' ');
      img.outerHTML = picture({ title: img.dataset.title ?? '', image: null }, extra);
    },
    true,
  );
}

function url(params: { view?: View; r?: string | null; id?: string | null }): string {
  const p = new URLSearchParams();
  if (params.r) p.set('r', params.r);
  else if (params.view && params.view !== 'today') p.set('view', params.view);
  if (params.id && !params.r) p.set('id', params.id);
  const q = p.toString();
  return `/recipes${q ? `?${q}` : ''}`;
}

function heart(r: { id: string; favorite: boolean }, big = false): string {
  return `<button type="button" class="k-heart${r.favorite ? ' on' : ''}${big ? ' big' : ''}" data-fav="${r.id}" aria-pressed="${r.favorite}" aria-label="${r.favorite ? 'Remove from favourites' : 'Save to favourites'}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.5 7.9 3.6 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.5 3.4 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z"/></svg>
  </button>`;
}

function card(r: RecipeSummary, opts: { reason?: string; n?: number } = {}): string {
  return `
    <article class="k-card">
      <a class="k-card-link" href="${url({ r: r.id })}" data-open="${r.id}">
        <div class="k-card-media">${picture(r)}${r.source === 'ai' ? '<span class="k-badge">AI</span>' : r.source === 'own' ? '<span class="k-badge ours">Ours</span>' : ''}</div>
        <div class="k-card-body">
          ${opts.n ? `<span class="k-num">${String(opts.n).padStart(2, '0')}</span>` : ''}
          <h3 class="k-card-title">${escapeHtml(r.title)}</h3>
          <p class="k-meta">${meta(r)}</p>
          ${opts.reason ? `<p class="k-reason">${escapeHtml(opts.reason)}</p>` : ''}
        </div>
      </a>
      ${heart(r)}
    </article>`;
}

function grid(items: RecipeSummary[], cls = ''): string {
  return `<div class="k-grid ${cls}">${items.map((r) => card(r)).join('')}</div>`;
}

function loading(text = 'Setting the table…'): string {
  return `<p class="k-loading">${text}</p>`;
}

// ---------- views ----------

function renderHeader(): string {
  const tab = (v: View, label: string, extra = '') =>
    `<a href="${url({ view: v })}" data-view="${v}" class="k-tab${(state.view === v || (v === 'ours' && state.view === 'edit')) && !state.recipeId ? ' active' : ''}">${label}${extra}</a>`;
  const left = state.quota ? `<span class="k-count">${state.quota.remaining}</span>` : '';
  return `
    <header class="k-header">
      <a class="k-brand" href="/recipes" data-view="today">Homehold <em>Kitchen</em></a>
      <nav class="k-nav">
        ${tab('today', 'Today')}
        ${tab('browse', 'Browse')}
        ${tab('random', 'Random')}
        ${tab('ours', 'Ours')}
        ${tab('favorites', 'Favourites')}
        ${tab('shopping', 'Shopping')}
        ${tab('taste', 'Our taste')}
        ${tab('ai', 'Ask AI', left)}
        ${state.user?.permissions.includes('kitchen-ai') ? tab('sites', 'Sites') : ''}
      </nav>
      <div class="k-user"><a href="/">${escapeHtml(state.user?.username ?? '')}</a></div>
    </header>`;
}

function renderToday(): string {
  if (!state.daily) return loading();
  if (state.daily.items.length === 0) return `<p class="k-empty">The catalogue is still empty. The first scrape runs overnight.</p>`;
  const [y, m, d] = state.daily.day.split('-').map(Number);
  const date = new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  let n = 0;
  const sections = (['easy', 'medium', 'adventurous'] as Tier[])
    .map((tier) => {
      const items = state.daily!.items.filter((i) => i.tier === tier);
      if (!items.length) return '';
      return `
        <section class="k-tier">
          <div class="k-tier-head">
            <h2>${TIER_COPY[tier].title}</h2>
            <p>${TIER_COPY[tier].sub}</p>
          </div>
          <div class="k-grid k-grid-3">${items.map((i) => card(i.recipe, { n: ++n })).join('')}</div>
        </section>`;
    })
    .join('');
  return `
    <section class="k-hero">
      <p class="k-eyebrow">${escapeHtml(date)}</p>
      <h1>Nine ideas for today</h1>
    </section>
    ${sections}`;
}

function chip(group: string, value: string, label: string, on: boolean, count?: number): string {
  return `<button type="button" class="k-chip${on ? ' on' : ''}" data-chip="${group}" data-value="${escapeHtml(value)}" aria-pressed="${on}">${escapeHtml(label)}${count !== undefined ? `<small>${count}</small>` : ''}</button>`;
}

// ---------- filters in the address bar (shareable) + remembered ----------

const FILTERS_KEY = 'homehold.kitchen.filters';
const FILTER_PARAMS = ['q', 'category', 'difficulty', 'cuisine', 'maxMinutes', 'maxCalories', 'exotic', 'site', 'sort'];
const SORTS: Filters['sort'][] = ['taste', 'title', 'quick', 'light', 'new'];

function filtersToQuery(f: Filters): string {
  const p = new URLSearchParams();
  if (f.search.trim()) p.set('q', f.search.trim());
  if (f.category.length) p.set('category', f.category.join(','));
  if (f.difficulty.length) p.set('difficulty', f.difficulty.join(','));
  if (f.cuisine) p.set('cuisine', f.cuisine);
  if (f.maxMinutes) p.set('maxMinutes', String(f.maxMinutes));
  if (f.maxCalories) p.set('maxCalories', String(f.maxCalories));
  if (f.exotic) p.set('exotic', '1');
  if (f.site) p.set('site', f.site);
  if (f.sort !== 'taste') p.set('sort', f.sort);
  return p.toString();
}

function filtersFromQuery(p: URLSearchParams): Filters {
  const num = (k: string) => {
    const n = Number(p.get(k));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const list = (k: string) => (p.get(k) ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const sort = p.get('sort') as Filters['sort'];
  return {
    ...EMPTY_FILTERS,
    search: (p.get('q') ?? '').slice(0, 80),
    category: list('category'),
    difficulty: list('difficulty').filter((d): d is Difficulty => d === 'easy' || d === 'medium' || d === 'hard'),
    cuisine: p.get('cuisine') ?? '',
    maxMinutes: num('maxMinutes'),
    maxCalories: num('maxCalories'),
    exotic: p.get('exotic') === '1',
    site: p.get('site') ?? '',
    sort: SORTS.includes(sort) ? sort : 'taste',
  };
}

function hasFilterParams(p: URLSearchParams): boolean {
  return FILTER_PARAMS.some((k) => p.has(k));
}

/** Browse keeps its filters in the URL (copy the link = share the filters) and remembers the last ones. */
function syncFilterUrl(): void {
  const q = filtersToQuery(state.filters);
  try {
    localStorage.setItem(FILTERS_KEY, q);
  } catch {
    /* private mode */
  }
  if (state.view !== 'browse' || state.recipeId) return;
  const href = `/recipes?view=browse${q ? `&${q}` : ''}`;
  if (window.location.pathname + window.location.search !== href) history.replaceState(null, '', href);
}

function siteLabel(key: string): string {
  return state.facets?.sites.find((x) => x.value === key)?.label ?? key.replace(/^web:/, '');
}

function activeFilterCount(): number {
  const f = state.filters;
  return f.category.length + f.difficulty.length + (f.cuisine ? 1 : 0) + (f.site ? 1 : 0) + (f.maxMinutes ? 1 : 0) + (f.maxCalories ? 1 : 0) + (f.exotic ? 1 : 0);
}

function renderSourcePicker(): string {
  const f = state.filters;
  const pins = state.prefs?.pinnedSites ?? [];
  const count = (key: string) => state.facets?.sites.find((x) => x.value === key)?.count;
  const pinned = pins.length
    ? `<div class="k-chips">${pins.map((key) => chip('site', key, `★ ${siteLabel(key)}`, f.site === key, count(key))).join('')}</div>`
    : '';
  const starred = !!f.site && pins.includes(f.site);
  return `
    ${pinned}
    <div class="k-source-pick">
      <select id="k-site" class="k-select" aria-label="Source">
        <option value="">Any source</option>
        ${(state.facets?.sites ?? []).map((x) => `<option value="${escapeHtml(x.value)}"${f.site === x.value ? ' selected' : ''}>${pins.includes(x.value) ? '★ ' : ''}${escapeHtml(x.label)} (${x.count})</option>`).join('')}
      </select>
      ${f.site && state.prefs ? `<button type="button" class="k-link" id="k-pin" aria-pressed="${starred}">${starred ? '★ Unstar' : '☆ Star this source'}</button>` : ''}
    </div>`;
}

function renderSaved(): string {
  const prefs = state.prefs;
  if (!prefs) return '';
  const current = filtersToQuery(state.filters);
  const known = prefs.savedFilters.some((x) => x.query === current);
  const chips = prefs.savedFilters
    .map((x) => `<span class="k-saved"><button type="button" class="k-chip${x.query === current ? ' on' : ''}" data-saved-apply="${x.id}">${escapeHtml(x.name)}</button><button type="button" class="k-saved-del" data-saved-del="${x.id}" aria-label="Delete saved filter ${escapeHtml(x.name)}">×</button></span>`)
    .join('');
  const save = !current || known
    ? ''
    : state.savingFilter
      ? `<form id="k-save-filter" class="k-save-filter"><input name="name" maxlength="60" placeholder="Name, e.g. Quick Polish" required autocomplete="off" /><button type="submit" class="k-button ghost">Save</button><button type="button" class="k-link" id="k-save-cancel">Cancel</button></form>`
      : '<button type="button" class="k-link" id="k-save-open">☆ Save these filters</button>';
  const share = current ? '<button type="button" class="k-link" id="k-share">Copy link</button>' : '';
  if (!chips && !save && !share) return '';
  return `<div class="k-saved-row">${chips ? `<span class="k-saved-label">Saved:</span>${chips}` : ''}${save}${share}</div>`;
}

function renderFilterPanel(): string {
  const f = state.filters;
  const facets = state.facets;
  return `
    <div class="k-filter-group">
      <h4>Source</h4>
      ${renderSourcePicker()}
    </div>
    <div class="k-filter-group">
      <h4>Course &amp; type</h4>
      <div class="k-chips">${(facets?.categories ?? []).map((c) => chip('category', c.value, CATEGORY_LABELS[c.value] ?? c.value, f.category.includes(c.value), c.count)).join('')}</div>
    </div>
    <div class="k-filter-row">
      <div class="k-filter-group">
        <h4>Effort</h4>
        <div class="k-chips">${(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => chip('difficulty', d, DIFFICULTY_LABEL[d], f.difficulty.includes(d))).join('')}</div>
      </div>
      <div class="k-filter-group">
        <h4>Time</h4>
        <div class="k-chips">${[15, 30, 60].map((m) => chip('time', String(m), `≤ ${m} min`, f.maxMinutes === m)).join('')}</div>
      </div>
      <div class="k-filter-group">
        <h4>Calories</h4>
        <div class="k-chips">${[300, 500, 700].map((c) => chip('kcal', String(c), `≤ ${c} kcal`, f.maxCalories === c)).join('')}</div>
      </div>
    </div>
    <div class="k-filter-row">
      <div class="k-filter-group">
        <h4>Cuisine</h4>
        <select id="k-cuisine" class="k-select">
          <option value="">Any cuisine</option>
          ${(facets?.cuisines ?? []).map((c) => `<option value="${escapeHtml(c.value)}"${f.cuisine === c.value ? ' selected' : ''}>${escapeHtml(c.value)} (${c.count})</option>`).join('')}
        </select>
      </div>
      <div class="k-filter-group">
        <h4>Mood</h4>
        <div class="k-chips">${chip('exotic', '1', 'Something exotic', f.exotic)}</div>
      </div>
      <div class="k-filter-group">
        <h4>Sort</h4>
        <select id="k-sort" class="k-select">
          ${(
            [['taste', 'Our taste'], ['title', 'A–Z'], ['quick', 'Quickest first'], ['light', 'Lightest first'], ['new', 'Newest']] as const
          ).map(([v, l]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
    </div>
    ${activeFilterCount() ? '<button type="button" class="k-link" id="k-clear">Clear all filters</button>' : ''}`;
}

function renderResults(): string {
  if (!state.list) return loading();
  if (state.list.items.length === 0) return `<p class="k-empty">Nothing matches. Try fewer filters.</p>`;
  const more = state.list.items.length < state.list.total;
  return `
    <p class="k-count-line">${state.list.total} recipe${state.list.total === 1 ? '' : 's'}</p>
    ${grid(state.list.items)}
    ${more ? `<div class="k-more"><button type="button" class="k-button ghost" id="k-more">Show more</button></div>` : ''}`;
}

function renderBrowse(): string {
  const n = activeFilterCount();
  return `
    <section class="k-hero compact">
      <h1>The pantry</h1>
      <div class="k-searchbar">
        <input id="k-search" type="search" placeholder="Search a dish, cuisine or ingredient…" value="${escapeHtml(state.filters.search)}" autocomplete="off" enterkeyhint="search" />
        <button type="button" class="k-button ghost" id="k-toggle-filters" aria-expanded="${state.showFilters}">Filters${n ? ` <span class="k-count">${n}</span>` : ''}</button>
      </div>
      <div id="k-filters" class="k-filters"${state.showFilters ? '' : ' hidden'}>${renderFilterPanel()}</div>
      <div id="k-saved-row">${renderSaved()}</div>
    </section>
    <div id="k-results">${renderResults()}</div>`;
}

function renderRandom(): string {
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">Can't decide?</p>
      <h1>Twenty at random</h1>
      <p class="k-lede">A fresh handful from the whole pantry every time. “Not for us” dishes stay out.</p>
      <p><button type="button" class="k-button" id="k-shuffle"${state.random ? '' : ' disabled'}>Shuffle</button></p>
    </section>
    ${!state.random ? loading('Shuffling the pantry…') : state.random.length === 0 ? '<p class="k-empty">The pantry is empty.</p>' : grid(state.random)}`;
}

function renderFavorites(): string {
  return `
    <section class="k-hero compact"><h1>Favourites</h1></section>
    ${!state.favorites ? loading() : state.favorites.length === 0 ? `<p class="k-empty">Nothing saved yet. Tap the heart on any recipe.</p>` : grid(state.favorites)}`;
}

function renderAnswer(a: AiAnswer, latest: boolean): string {
  const web = a.webStatus === 'searching'
    ? '<div class="k-thinking small"><span></span><span></span><span></span><p>Too few in the pantry. Looking for real recipes online…</p></div>'
    : a.webNote ? `<p class="k-fineprint k-web-note">${escapeHtml(a.webNote)}</p>` : '';
  return `
    <section class="k-answer${latest ? ' latest' : ''}">
      <p class="k-ask-quote">“${escapeHtml(a.prompt)}”</p>
      ${a.message ? `<p class="k-ask-message">${escapeHtml(a.message)}</p>` : ''}
      ${a.items.length ? `<div class="k-grid k-grid-3">${a.items.map((i) => card(i.recipe, { reason: i.reason })).join('')}</div>` : ''}
      ${web}
    </section>`;
}

let webPoll: number | undefined;
/** While an answer's web search runs, refresh it every few seconds. */
function pollWebSearch(): void {
  window.clearTimeout(webPoll);
  const a = state.answer;
  if (!a || a.webStatus !== 'searching') return;
  webPoll = window.setTimeout(async () => {
    try {
      const fresh = await recipesApi.answer(a.id);
      if (state.answer?.id !== a.id) return;
      state.answer = { ...fresh, quota: a.quota };
      if (state.view === 'ai' && !state.recipeId) {
        setHtml('k-ai-result', renderAiResult());
        attachCardHandlers();
      }
    } catch {
      /* try again */
    }
    pollWebSearch();
  }, 3000);
}

function renderAiResult(): string {
  if (state.asking) return `<div class="k-thinking"><span></span><span></span><span></span><p>Looking through the pantry and the cookbooks…</p></div>`;
  if (state.aiError) return `<p class="k-error">${escapeHtml(state.aiError)}</p>`;
  return state.answer ? renderAnswer(state.answer, true) : '';
}

function renderAi(): string {
  const q = state.quota;
  const out = q !== null && q.remaining === 0;
  const resets = q ? new Date(q.resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const history = (state.history ?? []).filter((h) => h.id !== state.answer?.id);
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">Ask the kitchen</p>
      <h1>What do you feel like?</h1>
      <form id="k-ask" class="k-ask">
        <textarea name="prompt" id="k-prompt" rows="3" maxlength="500" placeholder="Ingredients you have, a mood, a diet, how much time…" ${out ? 'disabled' : ''}>${escapeHtml(state.aiPrefill)}</textarea>
        <div class="k-ask-foot">
          <span class="k-quota">${q ? (out ? `No AI picks left today. Back after ${resets}.` : `${q.remaining} of ${q.limit} AI picks left today`) : ''}</span>
          <button type="submit" class="k-button" ${out || state.asking ? 'disabled' : ''}>Find recipes</button>
        </div>
        ${out ? '' : `<div class="k-chips k-examples">${AI_EXAMPLES.map((e) => `<button type="button" class="k-chip" data-example="${escapeHtml(e)}">${escapeHtml(e)}</button>`).join('')}</div>`}
      </form>
    </section>
    <div id="k-ai-result">${renderAiResult()}</div>
    ${history.length ? `<h2 class="k-section-title">Earlier</h2>${history.map((h) => renderAnswer(h, false)).join('')}` : ''}`;
}

function renderIngredients(r: RecipeDetail): string {
  const factor = scaleFactor(r.servings, state.servings);
  return r.ingredients
    .map((ing, i) => {
      const s = scaleIngredient(ing, factor);
      const amount = formatAmount(s);
      const note = s.note ? `<span class="k-ing-note">${escapeHtml(s.note)}</span>` : '';
      return `<li class="${state.checked.has(i) ? 'done' : ''}">
        <label><input type="checkbox" data-ing="${i}" ${state.checked.has(i) ? 'checked' : ''} />
          <span class="k-ing-amount">${escapeHtml(amount)}</span>
          <span class="k-ing-name">${escapeHtml(s.name)}${note}</span>
        </label>
      </li>`;
    })
    .join('');
}

function renderDetail(): string {
  const r = state.detail;
  if (!r) return loading('Fetching the recipe…');
  const facts: Array<[string, string]> = [];
  if (r.totalMinutes) facts.push(['Time', minutes(r.totalMinutes)!]);
  facts.push(['Effort', DIFFICULTY_LABEL[r.difficulty]]);
  if (r.calories) facts.push(['Per serving', `${r.calories} kcal`]);
  if (r.protein !== null && r.fat !== null && r.carbs !== null) facts.push(['P · F · C', `${r.protein} · ${r.fat} · ${r.carbs} g`]);
  if (r.cuisine) facts.push(['Cuisine', r.cuisine]);

  return `
    <article class="k-recipe">
      <a href="${url({ view: state.view })}" data-back class="k-link k-back">← Back</a>
      <div class="k-recipe-hero">${picture({ title: r.title, image: r.photos?.[state.photoIndex] ?? r.image }, 'hero')}</div>
      ${r.photos && r.photos.length > 1 ? `<div class="k-gallery">${r.photos.map((p, i) => `<button type="button" class="k-gallery-thumb${i === state.photoIndex ? ' on' : ''}" data-photo="${i}" aria-label="Photo ${i + 1}"><img src="${escapeHtml(p)}" alt="" loading="lazy" /></button>`).join('')}</div>` : ''}
      <header class="k-recipe-head">
        <div class="k-recipe-title">
          <p class="k-eyebrow">${r.categories.map((c) => escapeHtml(CATEGORY_LABELS[c] ?? c)).join(' · ')}</p>
          <h1>${escapeHtml(r.title)}</h1>
          ${r.source === 'own' ? `<p class="k-byline">One of ours${r.author ? ` · added by ${escapeHtml(r.author)}` : ''}</p>` : ''}
        </div>
        <div class="k-recipe-actions">
          ${r.canEdit ? `<a class="k-button ghost small" href="${url({ view: 'edit', id: r.id })}" data-nav>Edit</a>` : ''}
          <button type="button" class="k-button ghost small k-nope${r.disliked ? ' on' : ''}" id="k-nope" aria-pressed="${r.disliked}">${r.disliked ? 'Not for us ✓' : 'Not for us'}</button>
          ${heart(r, true)}
        </div>
      </header>
      <div id="k-verdict">${renderVerdict()}</div>
      <dl class="k-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
      ${r.estimated ? '<p class="k-fineprint">Time, effort and nutrition are estimates.</p>' : ''}
      <div class="k-recipe-body">
        <section class="k-ingredients">
          <div class="k-ing-head">
            <h2>Ingredients</h2>
            <div class="k-stepper" role="group" aria-label="Servings">
              <button type="button" data-serv="-1" aria-label="Fewer servings" ${state.servings <= 1 ? 'disabled' : ''}>−</button>
              <span><strong id="k-serv">${state.servings}</strong> ${state.servings === 1 ? 'serving' : 'servings'}</span>
              <button type="button" data-serv="1" aria-label="More servings" ${state.servings >= 24 ? 'disabled' : ''}>+</button>
            </div>
          </div>
          <ul id="k-ing-list" class="k-ing-list">${renderIngredients(r)}</ul>
          <div id="k-shop-addbox" class="k-shop-addbox"></div>
        </section>
        <section class="k-method">
          <h2>Method</h2>
          <ol>${r.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
          ${r.kitchenNotes ? `<aside class="k-notes"><h3>Kitchen notes</h3>${r.kitchenNotes.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')}</aside>` : ''}
          ${r.sourceUrl ? `<p class="k-source"><a href="${escapeHtml(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Original recipe at ${escapeHtml(new URL(r.sourceUrl).hostname.replace(/^www\./, ''))} ↗</a></p>` : r.source === 'ai' ? '<p class="k-source">Written by the AI kitchen.</p>' : ''}
        </section>
      </div>
      <section class="k-similar">
        <div class="k-tier-head">
          <h2>${r.source === 'own' ? 'More like this one' : 'You might also like'}</h2>
          ${r.source === 'own' ? `<button type="button" class="k-button ghost" id="k-ai-like" data-title="${escapeHtml(r.title)}">Find more like this with AI</button>` : ''}
        </div>
        <div id="k-similar">${renderSimilar()}</div>
      </section>
    </article>`;
}

/** "Not for us": the reason form, or the note that it's marked. */
function renderVerdict(): string {
  const r = state.detail;
  if (!r) return '';
  if (r.disliked) {
    return `<div class="k-verdict">
      <p><strong>Not for us.</strong> ${r.dislikeReason ? `“${escapeHtml(r.dislikeReason)}” ` : ''}Dishes like this now sink in “Our taste”, the closest ones leave the daily nine, and the AI is told to avoid the idea.</p>
      <button type="button" class="k-link" id="k-nope-undo">Undo</button>
    </div>`;
  }
  if (!state.dislikeOpen) return '';
  return `<form class="k-verdict" id="k-nope-form">
    <label for="k-nope-reason">What’s wrong with it? <span>Optional, but it teaches the AI the idea, e.g. “no sweet milk dishes with pasta or grains”.</span></label>
    <input id="k-nope-reason" maxlength="200" autocomplete="off" placeholder="Too sweet, weird combination, …" />
    <div class="k-verdict-actions">
      <button type="submit" class="k-button small">Mark as not for us</button>
      <button type="button" class="k-link" id="k-nope-cancel">Cancel</button>
    </div>
  </form>`;
}

function wireVerdict(): void {
  const r = state.detail;
  if (!r) return;
  const repaint = () => {
    setHtml('k-verdict', renderVerdict());
    const b = document.getElementById('k-nope');
    if (b) {
      b.classList.toggle('on', r.disliked);
      b.setAttribute('aria-pressed', String(r.disliked));
      b.textContent = r.disliked ? 'Not for us ✓' : 'Not for us';
    }
    if (r.disliked) document.querySelectorAll<HTMLButtonElement>(`[data-fav="${r.id}"]`).forEach((x) => {
      x.classList.remove('on');
      x.setAttribute('aria-pressed', 'false');
    });
    wireVerdict();
  };
  const save = (on: boolean, reason?: string) =>
    void recipesApi.dislike(r.id, on, reason).then(
      (res) => {
        r.disliked = res.disliked;
        r.dislikeReason = res.reason;
        state.dislikeOpen = false;
        if (on) updateFavoriteEverywhere(r.id, false);
        // daily/browse orders change; reload them next time
        state.list = null;
        repaint();
      },
      (err) => {
        state.error = err instanceof Error ? err.message : 'Could not save';
        render();
      },
    );
  const nope = document.getElementById('k-nope');
  if (nope) nope.onclick = () => {
    if (r.disliked) return document.getElementById('k-nope-undo')?.focus();
    state.dislikeOpen = !state.dislikeOpen;
    repaint();
    document.getElementById('k-nope-reason')?.focus();
  };
  document.getElementById('k-nope-cancel')?.addEventListener('click', () => { state.dislikeOpen = false; repaint(); });
  document.getElementById('k-nope-undo')?.addEventListener('click', () => save(false));
  document.getElementById('k-nope-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    save(true, (document.getElementById('k-nope-reason') as HTMLInputElement | null)?.value.trim() ?? '');
  });
}

function renderSimilar(): string {
  if (!state.similar) return loading('Looking for relatives…');
  if (!state.similar.length) return '<p class="k-empty">Nothing close in the catalogue yet.</p>';
  return `<div class="k-grid k-grid-3">${state.similar.slice(0, 6).map((r) => card(r)).join('')}</div>`;
}

function renderOurs(): string {
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">What we cook and love</p>
      <h1>Our recipes</h1>
      <p class="k-lede">The dishes we make ourselves. They teach the kitchen our taste: the daily nine and the AI look for things like these.</p>
      <p><a class="k-button" href="${url({ view: 'edit' })}" data-nav>Add a recipe</a></p>
    </section>
    ${!state.ours ? loading() : state.ours.length === 0 ? '<p class="k-empty">No recipes of our own yet — add the first one.</p>' : grid(state.ours)}`;
}

function renderGate(): string {
  if (state.checking) return loading('Checking your session…');
  if (!state.user) {
    return `
      <section class="k-gate">
        <h1>Homehold <em>Kitchen</em></h1>
        <p>Sign in with your Homehold account.</p>
        <form id="k-login" class="k-login">
          <input name="username" placeholder="Username" autocomplete="username" required />
          <input name="password" type="password" placeholder="Password" autocomplete="current-password" required />
          <button type="submit" class="k-button" ${state.busy ? 'disabled' : ''}>Sign in</button>
        </form>
        ${state.error ? `<p class="k-error">${escapeHtml(state.error)}</p>` : ''}
      </section>`;
  }
  return `
    <section class="k-gate">
      <h1>Homehold <em>Kitchen</em></h1>
      <p>${state.user.isGuest ? 'The kitchen is for registered members only.' : 'Your account doesn’t have access to the kitchen yet. Ask an admin to grant it.'}</p>
      <p><a class="k-link" href="/">← Homehold</a>${state.user.isGuest ? ' · <button type="button" class="k-link" id="k-logout">Sign out</button>' : ''}</p>
    </section>`;
}

function hasAccess(): boolean {
  return !!state.user && state.user.permissions.includes('recipes');
}

function renderUnsafe(): void {
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) return;
  document.body.classList.add('kitchen');

  if (!hasAccess()) {
    app.innerHTML = `<div class="k-page">${renderGate()}</div>`;
    attachGateHandlers();
    return;
  }

  const main = state.recipeId
    ? renderDetail()
    : state.view === 'browse' ? renderBrowse()
    : state.view === 'ours' ? renderOurs()
    : state.view === 'edit' ? (state.editor ? renderEditor(state.editor, (state.facets?.cuisines ?? []).map((c) => c.value), state.editId ? url({ r: state.editId }) : url({ view: 'ours' })) : loading())
    : state.view === 'taste' ? renderTaste(state.taste, state.tasteDraft, state.taste?.profile.updatedAt ?? null)
    : state.view === 'favorites' ? renderFavorites()
    : state.view === 'random' ? renderRandom()
    : state.view === 'ai' ? renderAi()
    : state.view === 'shopping' ? '<div id="k-shop-root"></div>'
    : state.view === 'sites' ? (state.user?.permissions.includes('kitchen-ai') ? '<div id="k-sites-root"></div>' : '<p class="k-empty">The Sites page is only for the household.</p>')
    : renderToday();

  app.innerHTML = `
    <div class="k-page">
      ${renderHeader()}
      ${state.error ? `<p class="k-error">${escapeHtml(state.error)}</p>` : ''}
      <main class="k-main">${main}</main>
      <footer class="k-footer">Recipes from TheMealDB, their original authors, and us. Homehold Kitchen.</footer>
    </div>`;
  attachHandlers();
  const sitesRoot = document.getElementById('k-sites-root');
  if (sitesRoot && !state.recipeId) {
    mountSites(sitesRoot, {
      cuisines: (state.facets?.cuisines ?? []).map((c) => c.value),
      onRecipesChanged: () => {
        state.facets = null;
        state.list = null;
      },
    });
  } else unmountSites();
  const shopRoot = document.getElementById('k-shop-root');
  if (shopRoot && !state.recipeId) mountShopping(shopRoot, state.editId, navigate);
  else unmountShopping();
  const addBox = document.getElementById('k-shop-addbox');
  if (addBox && state.detail) mountAddToList(addBox, { id: state.detail.id, title: state.detail.title }, () => state.servings, navigate);
  chatPageChanged();
}

function render(): void {
  try {
    renderUnsafe();
  } catch (err) {
    console.error('[recipes] render failed:', err);
    const app = document.querySelector<HTMLDivElement>('#app');
    if (app) app.innerHTML = `<div class="k-page"><p class="k-error">Something broke rendering this page. <a href="/recipes">Reload</a></p></div>`;
  }
}

// ---------- data loading ----------

async function guard(fn: () => Promise<void>): Promise<void> {
  try {
    state.error = null;
    await fn();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Something went wrong';
  }
  render();
}

function loadView(): void {
  if (state.recipeId) {
    const id = state.recipeId;
    state.detail = null;
    state.dislikeOpen = false;
    state.similar = null;
    state.photoIndex = 0;
    state.checked = new Set();
    void recipesApi
      .similar(id)
      .then((list) => {
        if (state.recipeId !== id) return;
        state.similar = list;
        setHtml('k-similar', renderSimilar());
        attachCardHandlers();
      })
      .catch(() => {
        state.similar = [];
        setHtml('k-similar', renderSimilar());
      });
    void guard(async () => {
      const r = await recipesApi.get(id);
      if (state.recipeId !== id) return;
      state.detail = r;
      state.servings = r.servings;
      document.title = `${r.title} · Homehold Kitchen`;
    });
    window.scrollTo({ top: 0 });
    return;
  }
  document.title = 'Homehold Kitchen';
  if (state.view === 'today') void guard(async () => { state.daily = await recipesApi.daily(); });
  if (state.view === 'browse') {
    syncFilterUrl();
    void guard(async () => {
      if (!state.prefs) state.prefs = await recipesApi.prefs().catch(() => null);
      const [facets, list] = await Promise.all([state.facets ? Promise.resolve(state.facets) : recipesApi.facets(), recipesApi.list(state.filters)]);
      state.facets = facets;
      state.list = list;
    });
  }
  if (state.view === 'ours') void guard(async () => { state.ours = (await recipesApi.list({ own: true, sort: 'new' })).items; });
  if (state.view === 'edit') {
    const id = state.editId;
    state.editor = null;
    void guard(async () => {
      const [facets, recipe] = await Promise.all([state.facets ? Promise.resolve(state.facets) : recipesApi.facets(), id ? recipesApi.get(id) : Promise.resolve(null)]);
      state.facets = facets;
      if (state.editId !== id || state.view !== 'edit') return;
      if (recipe && !recipe.canEdit) throw new Error('Only whoever added this recipe (or an admin) can edit it');
      state.editor = newEditor(recipe);
    });
  }
  if (state.view === 'taste') {
    void guard(async () => {
      const t = await recipesApi.taste();
      state.taste = t;
      state.tasteDraft = structuredClone(t.profile);
    });
  }
  if (state.view === 'favorites') void guard(async () => { state.favorites = (await recipesApi.list({ favorites: true })).items; });
  if (state.view === 'random') {
    state.random = null;
    void guard(async () => { state.random = (await recipesApi.random(20)).items; });
  }
  if (state.view === 'sites' && !state.facets) {
    void recipesApi.facets().then((x) => {
      state.facets = x;
    }).catch(() => undefined);
  }
  if (state.view === 'ai') {
    void guard(async () => {
      const [quota, history] = await Promise.all([recipesApi.quota(), recipesApi.history()]);
      state.quota = quota;
      state.history = history;
    });
  }
}

function readUrl(): void {
  const p = new URLSearchParams(window.location.search);
  state.recipeId = p.get('r');
  const v = p.get('view');
  state.view = VIEWS.includes(v as View) ? (v as View) : 'today';
  state.editId = p.get('id');
  if (state.view === 'browse' && !state.recipeId && hasFilterParams(p)) {
    const next = filtersFromQuery(p);
    if (filtersToQuery(next) !== filtersToQuery(state.filters)) state.list = null;
    state.filters = next;
    if (filtersToQuery({ ...next, search: '' })) state.showFilters = true;
  }
}

function navigate(href: string): void {
  history.pushState(null, '', href);
  readUrl();
  chatPageChanged(true);
  render();
  loadView();
}

/** Kitchen AI chat (recipes/chat.ts): only with the 'kitchen-ai' permission; the API enforces it too. */
function maybeMountChat(): void {
  if (!state.user?.permissions.includes('kitchen-ai')) return;
  mountChat({
    currentRecipe: () => (state.recipeId && state.detail?.id === state.recipeId ? { id: state.detail.id, title: state.detail.title } : null),
    navigate,
    changed: (recipeId) => {
      // lists may have changed; reload what's on screen
      state.list = null;
      state.favorites = null;
      state.ours = null;
      if (!state.recipeId || state.recipeId === recipeId) loadView();
    },
  });
}

// Only the results container repaints while filtering/searching, so the
// search input keeps focus (see notes.ts postmortem on type-ahead).
let listSeq = 0;
async function refreshResults(): Promise<void> {
  const seq = ++listSeq;
  syncFilterUrl();
  if (document.getElementById('k-saved-row')) repaintSaved();
  try {
    const list = await recipesApi.list(state.filters);
    if (seq !== listSeq) return; // a newer query already went out
    state.list = list;
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Search failed';
  }
  setHtml('k-results', renderResults());
  attachCardHandlers();
  attachMore();
}

function repaintFilters(): void {
  setHtml('k-filters', renderFilterPanel());
  repaintSaved();
  const btn = document.getElementById('k-toggle-filters');
  const n = activeFilterCount();
  if (btn) btn.innerHTML = `Filters${n ? ` <span class="k-count">${n}</span>` : ''}`;
  attachFilterHandlers();
}

// ---------- handlers ----------

function attachGateHandlers(): void {
  onFormSubmit('k-login', (form) => {
    const username = formValue(form, 'username');
    const password = formValue(form, 'password');
    state.busy = true;
    render();
    void (async () => {
      try {
        await login(username, password);
        state.user = await fetchMe();
        state.error = null;
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Sign-in failed';
      } finally {
        state.busy = false;
        render();
        if (hasAccess()) {
          maybeMountChat();
          void recipesApi.quota().then((q) => { state.quota = q; render(); }).catch(() => undefined);
          loadView();
        }
      }
    })();
  });
  document.getElementById('k-logout')?.addEventListener('click', () => {
    logout();
    unmountChat();
    state.user = null;
    render();
  });
}

function updateFavoriteEverywhere(id: string, on: boolean): void {
  const lists: Array<RecipeSummary[] | undefined> = [
    state.daily?.items.map((i) => i.recipe), state.list?.items, state.random ?? undefined, state.answer?.items.map((i) => i.recipe),
    ...(state.history ?? []).map((h) => h.items.map((i) => i.recipe)),
  ];
  for (const list of lists) for (const r of list ?? []) if (r.id === id) r.favorite = on;
  if (state.detail?.id === id) state.detail.favorite = on;
  if (state.favorites && !on) state.favorites = state.favorites.filter((r) => r.id !== id);
  if (state.favorites && on) state.favorites = null; // reload when opened
}

function attachCardHandlers(): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-open]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(a.getAttribute('href')!);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-fav]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.preventDefault();
      const id = b.dataset.fav!;
      const on = b.getAttribute('aria-pressed') !== 'true';
      // Optimistic: flip every heart for this recipe right away.
      document.querySelectorAll<HTMLButtonElement>(`[data-fav="${id}"]`).forEach((x) => {
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
      updateFavoriteEverywhere(id, on);
      recipesApi.favorite(id, on).catch((err) => {
        updateFavoriteEverywhere(id, !on);
        state.error = err instanceof Error ? err.message : 'Could not save';
        render();
      });
    }),
  );
}

function attachMore(): void {
  document.getElementById('k-more')?.addEventListener('click', () => {
    const current = state.list;
    if (!current) return;
    void (async () => {
      const next = await recipesApi.list({ ...state.filters, page: current.page + 1 });
      state.list = { total: next.total, page: next.page, items: [...current.items, ...next.items] };
      setHtml('k-results', renderResults());
      attachCardHandlers();
      attachMore();
    })();
  });
}

function attachFilterHandlers(): void {
  const f = state.filters;
  document.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.value!;
      switch (b.dataset.chip) {
        case 'category':
          f.category = f.category.includes(v) ? f.category.filter((c) => c !== v) : [...f.category, v];
          break;
        case 'difficulty': {
          const d = v as Difficulty;
          f.difficulty = f.difficulty.includes(d) ? f.difficulty.filter((x) => x !== d) : [...f.difficulty, d];
          break;
        }
        case 'time':
          f.maxMinutes = f.maxMinutes === Number(v) ? null : Number(v);
          break;
        case 'kcal':
          f.maxCalories = f.maxCalories === Number(v) ? null : Number(v);
          break;
        case 'exotic':
          f.exotic = !f.exotic;
          break;
        case 'site':
          f.site = f.site === v ? '' : v;
          break;
      }
      state.list = null;
      repaintFilters();
      setHtml('k-results', renderResults());
      void refreshResults();
    }),
  );
  document.getElementById('k-site')?.addEventListener('change', (e) => {
    f.site = (e.target as HTMLSelectElement).value;
    repaintFilters();
    void refreshResults();
  });
  document.getElementById('k-cuisine')?.addEventListener('change', (e) => {
    f.cuisine = (e.target as HTMLSelectElement).value;
    repaintFilters();
    void refreshResults();
  });
  document.getElementById('k-sort')?.addEventListener('change', (e) => {
    f.sort = (e.target as HTMLSelectElement).value as Filters['sort'];
    void refreshResults();
  });
  document.getElementById('k-clear')?.addEventListener('click', () => {
    state.filters = { ...EMPTY_FILTERS, search: f.search };
    repaintFilters();
    void refreshResults();
  });
  document.getElementById('k-pin')?.addEventListener('click', () => {
    const prefs = state.prefs;
    if (!prefs || !f.site) return;
    const next = prefs.pinnedSites.includes(f.site) ? prefs.pinnedSites.filter((x) => x !== f.site) : [...prefs.pinnedSites, f.site];
    prefs.pinnedSites = next;
    repaintFilters();
    void recipesApi.putPins(next).catch((err) => {
      state.error = err instanceof Error ? err.message : 'Could not save the star';
      render();
    });
  });
}

function repaintSaved(): void {
  setHtml('k-saved-row', renderSaved());
  attachSavedHandlers();
}

/** Re-renders Browse for new filters (saved set applied, back/forward). */
function applyFilters(next: Filters): void {
  state.filters = next;
  state.list = null;
  render();
  void refreshResults();
}

function attachSavedHandlers(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-saved-apply]').forEach((b) =>
    b.addEventListener('click', () => {
      const saved = state.prefs?.savedFilters.find((x) => x.id === b.dataset.savedApply);
      if (!saved) return;
      const next = filtersFromQuery(new URLSearchParams(saved.query));
      if (filtersToQuery(next).replace(/(^|&)q=[^&]*/, '') !== '') state.showFilters = true;
      applyFilters(next);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-saved-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const prefs = state.prefs;
      const saved = prefs?.savedFilters.find((x) => x.id === b.dataset.savedDel);
      if (!prefs || !saved || !window.confirm(`Delete the saved filter “${saved.name}”?`)) return;
      try {
        await recipesApi.deleteFilter(saved.id);
        prefs.savedFilters = prefs.savedFilters.filter((x) => x.id !== saved.id);
      } catch (err) {
        state.error = err instanceof Error ? err.message : 'Could not delete it';
      }
      repaintSaved();
    }),
  );
  document.getElementById('k-save-open')?.addEventListener('click', () => {
    state.savingFilter = true;
    repaintSaved();
    document.querySelector<HTMLInputElement>('#k-save-filter input')?.focus();
  });
  document.getElementById('k-save-cancel')?.addEventListener('click', () => {
    state.savingFilter = false;
    repaintSaved();
  });
  document.getElementById('k-save-filter')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = (e.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>('input');
    const name = input?.value.trim() ?? '';
    if (!name || !state.prefs) return;
    try {
      const saved = await recipesApi.saveFilter(name, filtersToQuery(state.filters));
      state.prefs.savedFilters = [...state.prefs.savedFilters, saved];
      state.savingFilter = false;
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not save the filters');
    }
    repaintSaved();
  });
  document.getElementById('k-share')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const link = `${window.location.origin}/recipes?view=browse&${filtersToQuery(state.filters)}`;
    try {
      await navigator.clipboard.writeText(link);
      btn.textContent = 'Link copied';
    } catch {
      window.prompt('Copy this link:', link);
    }
  });
}

let searchTimer: number | undefined;

function attachHandlers(): void {
  document.getElementById('k-shuffle')?.addEventListener('click', () => {
    state.random = null;
    render();
    window.scrollTo({ top: 0 });
    void guard(async () => { state.random = (await recipesApi.random(20)).items; });
  });
  document.querySelectorAll<HTMLAnchorElement>('[data-view]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href')!);
    }),
  );
  document.querySelectorAll<HTMLAnchorElement>('[data-nav], [data-editor-cancel]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href')!);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-photo]').forEach((b) =>
    b.addEventListener('click', () => {
      state.photoIndex = Number(b.dataset.photo);
      const hero = document.querySelector<HTMLImageElement>('.k-recipe-hero img');
      const src = state.detail?.photos[state.photoIndex];
      if (hero && src) hero.src = src;
      document.querySelectorAll('[data-photo]').forEach((x) => x.classList.toggle('on', x === b));
    }),
  );
  wireVerdict();
  document.getElementById('k-ai-like')?.addEventListener('click', (e) => {
    const title = (e.currentTarget as HTMLElement).dataset.title ?? '';
    state.aiPrefill = `Something new in the spirit of our “${title}” — similar ingredients or feel, but a dish we haven’t cooked yet.`;
    navigate(url({ view: 'ai' }));
  });
  if (state.view === 'edit' && state.editor) {
    wireEditor({
      editor: () => state.editor,
      done: (id) => {
        state.editor = null;
        state.ours = null;
        navigate(id ? url({ r: id }) : url({ view: 'ours' }));
      },
    });
  }
  if (state.view === 'taste') {
    wireTaste({
      data: () => state.taste,
      draft: () => state.tasteDraft,
      saved: (profile) => {
        if (state.taste) state.taste.profile = { ...profile, updatedAt: new Date().toISOString() };
        state.tasteDraft = structuredClone(profile);
      },
    });
  }
  document.querySelector<HTMLAnchorElement>('[data-back]')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back();
    else navigate(url({ view: state.view }));
  });
  attachCardHandlers();
  attachMore();

  // Browse
  const search = document.getElementById('k-search') as HTMLInputElement | null;
  search?.addEventListener('input', () => {
    state.filters.search = search.value;
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => void refreshResults(), 350);
  });
  attachSavedHandlers();
  document.getElementById('k-toggle-filters')?.addEventListener('click', (e) => {
    state.showFilters = !state.showFilters;
    const panel = document.getElementById('k-filters');
    if (panel) panel.hidden = !state.showFilters;
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(state.showFilters));
  });
  attachFilterHandlers();

  // Detail: servings + checklist repaint only the list
  document.querySelectorAll<HTMLButtonElement>('[data-serv]').forEach((b) =>
    b.addEventListener('click', () => {
      state.servings = Math.min(24, Math.max(1, state.servings + Number(b.dataset.serv)));
      if (!state.detail) return;
      setHtml('k-ing-list', renderIngredients(state.detail));
      const label = document.getElementById('k-serv');
      if (label) label.parentElement!.innerHTML = `<strong id="k-serv">${state.servings}</strong> ${state.servings === 1 ? 'serving' : 'servings'}`;
      document.querySelectorAll<HTMLButtonElement>('[data-serv]').forEach((x) => {
        x.disabled = Number(x.dataset.serv) < 0 ? state.servings <= 1 : state.servings >= 24;
      });
      (document.getElementById('k-shop-addbox') as (HTMLElement & { repaint?: () => void }) | null)?.repaint?.();
    }),
  );
  document.getElementById('k-ing-list')?.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.dataset.ing) return;
    const i = Number(t.dataset.ing);
    if (t.checked) state.checked.add(i);
    else state.checked.delete(i);
    t.closest('li')?.classList.toggle('done', t.checked);
  });

  // AI
  document.querySelectorAll<HTMLButtonElement>('[data-example]').forEach((b) =>
    b.addEventListener('click', () => {
      const ta = document.getElementById('k-prompt') as HTMLTextAreaElement | null;
      if (ta) {
        ta.value = b.dataset.example!;
        ta.focus();
      }
    }),
  );
  onFormSubmit('k-ask', (form) => {
    const prompt = formValue(form, 'prompt').trim();
    if (prompt.length < 3 || state.asking) return;
    state.asking = true;
    state.aiError = null;
    setHtml('k-ai-result', renderAiResult());
    form.querySelector<HTMLButtonElement>('button[type=submit]')?.setAttribute('disabled', '');
    void (async () => {
      try {
        const answer = await recipesApi.ask(prompt);
        state.answer = answer;
        pollWebSearch();
        state.aiPrefill = '';
        if (answer.quota) state.quota = answer.quota;
        state.history = await recipesApi.history().catch(() => state.history);
      } catch (err) {
        state.aiError = err instanceof Error ? err.message : 'The AI kitchen is unavailable';
        state.quota = await recipesApi.quota().catch(() => state.quota);
      } finally {
        state.asking = false;
        render();
      }
    })();
  });
}

export async function initRecipes(): Promise<void> {
  installPlateFallback();
  try {
    // last-used Browse filters; a shared link (filters in the URL) wins in readUrl()
    state.filters = filtersFromQuery(new URLSearchParams(localStorage.getItem(FILTERS_KEY) ?? ''));
    if (filtersToQuery({ ...state.filters, search: '' })) state.showFilters = true;
  } catch {
    /* private mode */
  }
  readUrl();
  window.addEventListener('popstate', () => {
    readUrl();
    render();
    loadView();
  });
  render();
  if (!state.checking) return render();
  try {
    state.user = await fetchMe();
  } catch {
    logout();
    state.user = null;
  }
  state.checking = false;
  render();
  if (hasAccess()) {
    maybeMountChat();
    loadView();
    recipesApi.quota().then((q) => { state.quota = q; render(); }).catch(() => undefined);
  }
}
