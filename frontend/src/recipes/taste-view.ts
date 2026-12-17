import { escapeHtml, setHtml } from '../dom-utils';
import { recipesApi, type Level, type TasteProfile, type TasteResponse } from './api';
import { CATEGORY_LABELS } from './ours';

// "Our taste": one shared profile for the household. Level buttons only
// toggle classes (no re-render), adding a cuisine repaints #k-taste-cuisines,
// text fields are read on save.

const LEVELS: Array<[Level, string]> = [[-3, 'Never'], [-1, 'Less'], [0, '—'], [1, 'More'], [2, 'Love']];

function levelControl(key: string, current: number): string {
  return `<div class="k-levels" role="radiogroup" data-level-key="${escapeHtml(key)}">${LEVELS.map(
    ([v, l]) => `<button type="button" role="radio" class="k-level l${v}${current === v ? ' on' : ''}" data-level="${v}" aria-checked="${current === v}">${l}</button>`,
  ).join('')}</div>`;
}

function row(label: string, sub: string, key: string, current: number): string {
  return `<div class="k-taste-row"><div><strong>${escapeHtml(label)}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</div>${levelControl(key, current)}</div>`;
}

function renderCuisineRows(data: TasteResponse, draft: TasteProfile): string {
  const set = Object.keys(draft.cuisineWeights).filter((k) => !k.startsWith('group:')).sort();
  const counts = new Map(data.cuisines.map((c) => [c.value, c.count]));
  const rows = set.map((c) => row(c, counts.has(c) ? `${counts.get(c)} recipes` : '', c, draft.cuisineWeights[c] ?? 0)).join('');
  const options = data.cuisines.filter((c) => !set.includes(c.value));
  return `${rows}
    <div class="k-taste-row add">
      <select id="k-taste-add-cuisine" class="k-select"><option value="">+ A specific cuisine…</option>${options
        .map((c) => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.value)} (${c.count})</option>`)
        .join('')}</select>
    </div>`;
}

export function renderTaste(data: TasteResponse | null, draft: TasteProfile | null, savedAt: string | null): string {
  if (!data || !draft) return '<p class="k-loading">Opening the spice cupboard…</p>';
  const groups = data.groups
    .map((g) => row(g.label, `${g.count} recipes · ${g.cuisines.slice(0, 4).join(', ')}…`, `group:${g.id}`, draft.cuisineWeights[`group:${g.id}`] ?? 0))
    .join('');
  const cats = data.categories.map((c) => row(CATEGORY_LABELS[c] ?? c, '', c, draft.categoryWeights[c] ?? 0)).join('');
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">Shared by the household</p>
      <h1>Our taste</h1>
      <p class="k-lede">Tell the kitchen what we like. It shapes the morning nine, the “Our taste” order in Browse and every AI pick. Our own recipes count too — the more we add, the better it gets.</p>
    </section>
    <form id="k-taste-form" class="k-taste">
      <section><h2>Cuisines</h2><div class="k-taste-rows">${groups}</div>
        <h3>Specific cuisines <small>override their group</small></h3>
        <div class="k-taste-rows" id="k-taste-cuisines">${renderCuisineRows(data, draft)}</div>
      </section>
      <section><h2>Kinds of dishes</h2><div class="k-taste-rows">${cats}</div></section>
      <section>
        <h2>Ingredients</h2>
        <div class="k-field">
          <label for="k-taste-loved">We love <small>comma-separated</small></label>
          <input id="k-taste-loved" name="loved" value="${escapeHtml(draft.lovedIngredients.join(', '))}" placeholder="dill, sour cream, buckwheat, mushrooms" />
        </div>
        <div class="k-field">
          <label for="k-taste-avoid">Never, please <small>these recipes are left out of the daily menu</small></label>
          <input id="k-taste-avoid" name="avoid" value="${escapeHtml(draft.avoidIngredients.join(', '))}" placeholder="coriander, olives" />
        </div>
      </section>
      <section>
        <h2>In our own words</h2>
        <div class="k-field">
          <textarea name="notes" rows="4" maxlength="1000" placeholder="Hearty, homely food. Not too spicy. Big Sunday lunches, quick weekday dinners…">${escapeHtml(draft.notes)}</textarea>
          <small class="k-fineprint">Read by the AI when it picks recipes for us.</small>
        </div>
      </section>
      <div class="k-editor-actions">
        <span class="k-quota" id="k-taste-status">${savedAt ? `Saved ${new Date(savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span>
        <button type="submit" class="k-button" id="k-taste-save">Save our taste</button>
      </div>
    </form>`;
}

export interface TasteHost {
  data: () => TasteResponse | null;
  draft: () => TasteProfile | null;
  saved: (profile: TasteProfile) => void;
}

function wireLevels(host: TasteHost): void {
  document.querySelectorAll<HTMLElement>('[data-level-key]').forEach((group) =>
    group.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) =>
      b.addEventListener('click', () => {
        const draft = host.draft();
        if (!draft) return;
        const key = group.dataset.levelKey!;
        const level = Number(b.dataset.level);
        const isCuisine = key.startsWith('group:') || !(key in CATEGORY_LABELS);
        const map = isCuisine ? draft.cuisineWeights : draft.categoryWeights;
        if (level === 0) delete map[key];
        else map[key] = level;
        group.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((x) => {
          const on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-checked', String(on));
        });
      }),
    ),
  );
}

function wireAddCuisine(host: TasteHost): void {
  document.getElementById('k-taste-add-cuisine')?.addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value;
    const draft = host.draft();
    const data = host.data();
    if (!value || !draft || !data) return;
    draft.cuisineWeights[value] = 1;
    setHtml('k-taste-cuisines', renderCuisineRows(data, draft));
    wireLevels(host);
    wireAddCuisine(host);
  });
}

const words = (s: string) => s.split(/[,;\n]/).map((w) => w.trim()).filter(Boolean);

export function wireTaste(host: TasteHost): void {
  wireLevels(host);
  wireAddCuisine(host);
  document.getElementById('k-taste-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const draft = host.draft();
    if (!draft) return;
    const fd = new FormData(e.target as HTMLFormElement);
    const profile: TasteProfile = {
      ...draft,
      lovedIngredients: words(String(fd.get('loved') ?? '')),
      avoidIngredients: words(String(fd.get('avoid') ?? '')),
      notes: String(fd.get('notes') ?? ''),
    };
    const btn = document.getElementById('k-taste-save') as HTMLButtonElement | null;
    const status = document.getElementById('k-taste-status');
    if (btn) btn.disabled = true;
    void recipesApi
      .saveTaste(profile)
      .then(({ profile: saved }) => {
        host.saved(saved);
        if (status) status.textContent = 'Saved. Tomorrow’s menu will follow it.';
      })
      .catch((err) => {
        if (status) status.textContent = err instanceof Error ? err.message : 'Could not save';
      })
      .finally(() => {
        if (btn) btn.disabled = false;
      });
  });
}
