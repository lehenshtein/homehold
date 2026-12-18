import { apiFetch } from '../api';
import { escapeHtml } from '../dom-utils';

// Kitchen shopping lists. Recipes go onto a list with a number of servings;
// the backend (plain script, no AI) merges their scaled ingredients into one
// list. Items can be ticked off or removed, recipes removed or re-portioned,
// own items added; a list can be sent to Telegram (the account's linked
// chat), marked done or deleted. Lists made by the household's kitchen-ai
// accounts are shared between them.

interface ListRecipe {
  recipeId: string;
  title: string;
  image: string | null;
  servings: number;
  baseServings: number | null;
}

interface Item {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  recipes: string[];
  checked: boolean;
  removed: boolean;
  custom: boolean;
}

interface List {
  id: string;
  name: string;
  status: 'active' | 'done';
  household: boolean;
  owner: string;
  createdAt: string;
  doneAt: string | null;
  recipes: ListRecipe[];
  items: Item[];
}

interface ListSummary {
  id: string;
  name: string;
  status: 'active' | 'done';
  owner: string;
  createdAt: string;
  doneAt: string | null;
  recipes: Array<{ title: string; servings: number }>;
  items: number;
  checked: number;
}

const json = (body: object) => ({ body: JSON.stringify(body) });
const api = {
  lists: () => apiFetch<{ lists: ListSummary[] }>('/shopping'),
  get: (id: string) => apiFetch<List>(`/shopping/${id}`),
  create: (body: { name?: string; recipeId?: string; servings?: number }) => apiFetch<List>('/shopping', { method: 'POST', ...json(body) }),
  patch: (id: string, body: { name?: string; status?: string }) => apiFetch<List>(`/shopping/${id}`, { method: 'PATCH', ...json(body) }),
  remove: (id: string) => apiFetch<{ deleted: boolean }>(`/shopping/${id}`, { method: 'DELETE' }),
  addRecipe: (id: string, recipeId: string, servings: number) => apiFetch<List>(`/shopping/${id}/recipes`, { method: 'POST', ...json({ recipeId, servings }) }),
  setServings: (id: string, recipeId: string, servings: number) => apiFetch<List>(`/shopping/${id}/recipes/${recipeId}`, { method: 'PATCH', ...json({ servings }) }),
  dropRecipe: (id: string, recipeId: string) => apiFetch<List>(`/shopping/${id}/recipes/${recipeId}`, { method: 'DELETE' }),
  addItem: (id: string, text: string) => apiFetch<List>(`/shopping/${id}/items`, { method: 'POST', ...json({ text }) }),
  patchItem: (id: string, itemId: string, body: { checked?: boolean; removed?: boolean }) => apiFetch<List>(`/shopping/${id}/items/${itemId}`, { method: 'PATCH', ...json(body) }),
  dropItem: (id: string, itemId: string) => apiFetch<List>(`/shopping/${id}/items/${itemId}`, { method: 'DELETE' }),
  telegram: (id: string) => apiFetch<{ sent: boolean }>(`/shopping/${id}/telegram`, { method: 'POST' }),
  telegramLink: () => apiFetch<{ linked: boolean; code?: string; link?: string | null }>('/shopping/telegram'),
};

const listHref = (id?: string) => `/recipes?view=shopping${id ? `&id=${encodeURIComponent(id)}` : ''}`;

function amount(i: { quantity: number | null; unit: string | null }): string {
  if (i.quantity === null) return '';
  const q = Number.isInteger(i.quantity) ? String(i.quantity) : String(Math.round(i.quantity * 100) / 100);
  return i.unit ? `${q} ${i.unit}` : q;
}

function day(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '';
}

// ---------------------------------------------------------------------------
// "Add to shopping list" on a recipe page

export function mountAddToList(el: HTMLElement, recipe: { id: string; title: string }, servings: () => number, go: (href: string) => void): void {
  let open = false;
  let lists: ListSummary[] | null = null;
  let note = '';
  const paint = () => {
    if (!el.isConnected) return;
    const n = servings();
    if (!open) {
      el.innerHTML = `
        <button type="button" class="k-button ghost small" id="k-shop-open">🛒 Add ${n} serving${n === 1 ? '' : 's'} to a shopping list</button>
        ${note}`;
      el.querySelector('#k-shop-open')?.addEventListener('click', async () => {
        open = true;
        note = '';
        paint();
        try {
          lists = (await api.lists()).lists.filter((l) => l.status === 'active');
        } catch {
          lists = [];
        }
        paint();
      });
      return;
    }
    el.innerHTML = `
      <form class="k-shop-add" id="k-shop-form">
        <p class="k-shop-add-title">Add <b>${escapeHtml(recipe.title)}</b> × ${n} serving${n === 1 ? '' : 's'} to:</p>
        ${lists === null ? '<p class="k-loading">Loading lists…</p>' : `
          ${lists.map((l, i) => `<label class="k-shop-choice"><input type="radio" name="list" value="${l.id}" ${i === 0 ? 'checked' : ''} /> ${escapeHtml(l.name)} <small>${l.recipes.length} recipe${l.recipes.length === 1 ? '' : 's'}</small></label>`).join('')}
          <label class="k-shop-choice"><input type="radio" name="list" value="" ${lists.length ? '' : 'checked'} /> New list <input name="name" maxlength="80" placeholder="e.g. Saturday shop" autocomplete="off" /></label>`}
        <div class="k-shop-add-actions">
          <button type="submit" class="k-button small" ${lists === null ? 'disabled' : ''}>Add</button>
          <button type="button" class="k-link" id="k-shop-cancel">Cancel</button>
        </div>
      </form>`;
    el.querySelector('#k-shop-cancel')?.addEventListener('click', () => {
      open = false;
      paint();
    });
    el.querySelector<HTMLInputElement>('input[name=name]')?.addEventListener('focus', () => {
      const radio = el.querySelector<HTMLInputElement>('input[name=list][value=""]');
      if (radio) radio.checked = true;
    });
    el.querySelector<HTMLFormElement>('#k-shop-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget as HTMLFormElement);
      const listId = String(f.get('list') ?? '');
      const name = String(f.get('name') ?? '').trim();
      try {
        const list = listId ? await api.addRecipe(listId, recipe.id, servings()) : await api.create({ name: name || undefined, recipeId: recipe.id, servings: servings() });
        note = `<p class="k-shop-note">Added to <a href="${listHref(list.id)}" data-shop-go>${escapeHtml(list.name)} →</a></p>`;
      } catch (err) {
        note = `<p class="k-error">${escapeHtml(err instanceof Error ? err.message : 'Could not add it')}</p>`;
      }
      open = false;
      paint();
      el.querySelector<HTMLAnchorElement>('[data-shop-go]')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        go((ev.currentTarget as HTMLAnchorElement).getAttribute('href')!);
      });
    });
  };
  paint();
  // the servings stepper changes the number on the button
  el.dataset.repaint = '1';
  (el as HTMLElement & { repaint?: () => void }).repaint = paint;
}

// ---------------------------------------------------------------------------
// Shopping page: all lists, or one list

const s = {
  lists: null as ListSummary[] | null,
  list: null as List | null,
  error: null as string | null,
  busy: false,
  showRemoved: false,
  telegram: null as { linked: boolean; link?: string | null } | null,
  sent: '',
};

let root: HTMLElement | null = null;
let currentId: string | null = null;
let goTo: (href: string) => void = () => undefined;

function renderOverview(): string {
  const lists = s.lists;
  const active = lists?.filter((l) => l.status === 'active') ?? [];
  const done = lists?.filter((l) => l.status === 'done') ?? [];
  const card = (l: ListSummary) => `
    <a class="k-shop-card${l.status === 'done' ? ' done' : ''}" href="${listHref(l.id)}" data-shop-go>
      <h3>${escapeHtml(l.name)}</h3>
      <p class="k-fineprint">${l.recipes.length ? l.recipes.map((r) => `${escapeHtml(r.title)} × ${r.servings}`).join(' · ') : 'No recipes yet'}</p>
      <p class="k-fineprint">${l.checked}/${l.items} bought · ${l.status === 'done' ? `done ${day(l.doneAt)}` : `since ${day(l.createdAt)}`} · ${escapeHtml(l.owner)}</p>
    </a>`;
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">Menu &amp; shopping</p>
      <h1>Shopping lists</h1>
      <p class="k-lede">Open a recipe, pick the servings and tap “Add to a shopping list”. Everything you need is added up here.</p>
      <p><button type="button" class="k-button" id="k-shop-new">New empty list</button></p>
    </section>
    ${!lists ? '<p class="k-loading">Loading…</p>' : ''}
    ${lists && !active.length ? '<p class="k-empty">No open lists.</p>' : ''}
    ${active.length ? `<div class="k-shop-cards">${active.map(card).join('')}</div>` : ''}
    ${done.length ? `<h2 class="k-section-title">Done</h2><div class="k-shop-cards">${done.map(card).join('')}</div>` : ''}`;
}

function renderItem(i: Item): string {
  const amt = amount(i);
  return `
    <li class="k-shop-item${i.checked ? ' checked' : ''}">
      <label>
        <input type="checkbox" data-item-check="${i.id}" ${i.checked ? 'checked' : ''} />
        <span class="k-shop-amt">${escapeHtml(amt)}</span>
        <span class="k-shop-name">${escapeHtml(i.name)}${i.note ? ` <small>(${escapeHtml(i.note)})</small>` : ''}</span>
      </label>
      <span class="k-shop-for">${i.custom ? 'added by hand' : escapeHtml(i.recipes.join(', '))}</span>
      <button type="button" class="k-shop-x" data-item-drop="${i.id}" aria-label="Remove ${escapeHtml(i.name)}">×</button>
    </li>`;
}

function renderList(l: List): string {
  const shown = l.items.filter((i) => !i.removed);
  const removed = l.items.filter((i) => i.removed);
  const left = shown.filter((i) => !i.checked).length;
  const tg = s.telegram;
  return `
    <section class="k-hero compact">
      <a class="k-back" href="${listHref()}" data-shop-go>← All lists</a>
      <p class="k-eyebrow">${l.status === 'done' ? `Done ${day(l.doneAt)}` : 'Shopping list'}${l.household ? ' · shared' : ''}</p>
      <h1>${escapeHtml(l.name)}</h1>
      <p class="k-lede">${shown.length ? `${left} of ${shown.length} still to buy` : 'Empty for now'}</p>
    </section>
    <div class="k-shop">
      <section class="k-shop-recipes">
        <h2 class="k-section-title">Menu</h2>
        ${l.recipes.length ? `<ul>${l.recipes.map((r) => `
          <li>
            <a href="/recipes?r=${r.recipeId}" data-shop-go>${escapeHtml(r.title)}</a>
            <div class="k-stepper small" role="group" aria-label="Servings of ${escapeHtml(r.title)}">
              <button type="button" data-rs="${r.recipeId}" data-d="-1" ${r.servings <= 1 ? 'disabled' : ''} aria-label="Fewer servings">−</button>
              <span><strong>${r.servings}</strong> serv.</span>
              <button type="button" data-rs="${r.recipeId}" data-d="1" aria-label="More servings">+</button>
            </div>
            <button type="button" class="k-shop-x" data-recipe-drop="${r.recipeId}" aria-label="Remove ${escapeHtml(r.title)} from the list">×</button>
          </li>`).join('')}</ul>` : '<p class="k-fineprint">No recipes. Add some from a recipe page, or just write items below.</p>'}
      </section>
      <section class="k-shop-items">
        <h2 class="k-section-title">To buy</h2>
        ${shown.length ? `<ul>${shown.filter((i) => !i.checked).map(renderItem).join('')}${shown.filter((i) => i.checked).map(renderItem).join('')}</ul>` : ''}
        <form id="k-item-add" class="k-shop-add-item">
          <input name="text" maxlength="200" placeholder="Add an item, e.g. 2 l milk" autocomplete="off" />
          <button type="submit" class="k-button ghost small">Add</button>
        </form>
        ${removed.length ? `
          <button type="button" class="k-link" id="k-removed-toggle">${s.showRemoved ? 'Hide' : 'Show'} removed (${removed.length})</button>
          ${s.showRemoved ? `<ul class="k-shop-removed">${removed.map((i) => `<li>${escapeHtml([amount(i), i.name].filter(Boolean).join(' '))} <button type="button" class="k-link" data-item-restore="${i.id}">Restore</button></li>`).join('')}</ul>` : ''}` : ''}
      </section>
    </div>
    <div class="k-shop-actions">
      <button type="button" class="k-button" id="k-shop-tg" ${s.busy ? 'disabled' : ''}>Send to Telegram</button>
      <button type="button" class="k-button ghost" id="k-shop-done">${l.status === 'done' ? 'Reopen' : 'Done ✓'}</button>
      <button type="button" class="k-link danger" id="k-shop-delete">Delete list</button>
    </div>
    ${s.sent ? `<p class="k-shop-note">${s.sent}</p>` : ''}
    ${tg && !tg.linked ? `
      <div class="k-site-note k-shop-link">
        <p>To get lists in Telegram, connect your account to the bot once:</p>
        ${tg.link ? `<p><a class="k-button small" href="${escapeHtml(tg.link)}" target="_blank" rel="noopener noreferrer">Open the bot and tap Start</a></p>` : '<p>The bot address is unknown; ask the admin.</p>'}
        <p class="k-fineprint">Then come back and tap “Send to Telegram” again.</p>
      </div>` : ''}`;
}

function html(): string {
  return `${s.error ? `<p class="k-error">${escapeHtml(s.error)}</p>` : ''}${currentId ? (s.list ? renderList(s.list) : '<p class="k-loading">Loading…</p>') : renderOverview()}`;
}

function paint(): void {
  if (!root?.isConnected) return;
  root.innerHTML = html();
  wire();
}

async function run(fn: () => Promise<List | void>): Promise<void> {
  s.error = null;
  try {
    const out = await fn();
    if (out) s.list = out;
  } catch (err) {
    s.error = err instanceof Error ? err.message : 'Something went wrong';
  }
  paint();
}

function wire(): void {
  if (!root) return;
  root.querySelectorAll<HTMLAnchorElement>('[data-shop-go]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      goTo(a.getAttribute('href')!);
    }),
  );
  root.querySelector('#k-shop-new')?.addEventListener('click', async () => {
    const name = window.prompt('Name of the list (optional):', '') ?? null;
    if (name === null) return;
    try {
      const list = await api.create({ name: name.trim() || undefined });
      goTo(listHref(list.id));
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Could not create it';
      paint();
    }
  });
  const l = s.list;
  if (!l || !currentId) return;
  root.querySelectorAll<HTMLInputElement>('[data-item-check]').forEach((c) =>
    c.addEventListener('change', () => void run(() => api.patchItem(l.id, c.dataset.itemCheck!, { checked: c.checked }))),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-item-drop]').forEach((b) => b.addEventListener('click', () => void run(() => api.dropItem(l.id, b.dataset.itemDrop!))));
  root.querySelectorAll<HTMLButtonElement>('[data-item-restore]').forEach((b) => b.addEventListener('click', () => void run(() => api.patchItem(l.id, b.dataset.itemRestore!, { removed: false }))));
  root.querySelectorAll<HTMLButtonElement>('[data-rs]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = l.recipes.find((x) => x.recipeId === b.dataset.rs);
      if (!r) return;
      const next = Math.max(1, Math.min(100, r.servings + Number(b.dataset.d)));
      void run(() => api.setServings(l.id, r.recipeId, next));
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-recipe-drop]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = l.recipes.find((x) => x.recipeId === b.dataset.recipeDrop);
      if (r && window.confirm(`Remove ${r.title} and its ingredients from the list?`)) void run(() => api.dropRecipe(l.id, r.recipeId));
    }),
  );
  root.querySelector<HTMLFormElement>('#k-item-add')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = (e.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>('input')!;
    const text = input.value.trim();
    if (text) void run(() => api.addItem(l.id, text)).then(() => root?.querySelector<HTMLInputElement>('#k-item-add input')?.focus());
  });
  root.querySelector('#k-removed-toggle')?.addEventListener('click', () => {
    s.showRemoved = !s.showRemoved;
    paint();
  });
  root.querySelector('#k-shop-done')?.addEventListener('click', () => void run(() => api.patch(l.id, { status: l.status === 'done' ? 'active' : 'done' })));
  root.querySelector('#k-shop-delete')?.addEventListener('click', async () => {
    if (!window.confirm(`Delete the list “${l.name}”?`)) return;
    try {
      await api.remove(l.id);
      goTo(listHref());
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Could not delete it';
      paint();
    }
  });
  root.querySelector('#k-shop-tg')?.addEventListener('click', async () => {
    s.busy = true;
    s.sent = '';
    paint();
    try {
      await api.telegram(l.id);
      s.sent = 'Sent to your Telegram ✓';
      s.telegram = { linked: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/connect telegram/i.test(msg)) s.telegram = await api.telegramLink().catch(() => ({ linked: false, link: null }));
      else s.error = msg || 'Could not send it';
    } finally {
      s.busy = false;
      paint();
    }
  });
}

export function mountShopping(el: HTMLElement, listId: string | null, go: (href: string) => void): void {
  const changed = listId !== currentId || root === null;
  root = el;
  goTo = go;
  if (changed) {
    currentId = listId;
    s.list = null;
    s.error = null;
    s.sent = '';
    s.showRemoved = false;
  }
  paint();
  if (!changed) return;
  if (listId) {
    void run(() => api.get(listId));
  } else {
    void api
      .lists()
      .then((x) => (s.lists = x.lists))
      .catch((err) => (s.error = err instanceof Error ? err.message : 'Could not load the lists'))
      .finally(paint);
  }
}

export function unmountShopping(): void {
  root = null;
}
