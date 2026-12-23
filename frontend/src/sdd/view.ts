import { escapeHtml } from '../dom-utils';
import { CHECKLIST, HABITS, INSIGHTS, MINIMAL_CARD, SOURCE_URL, UI, type CheckGroup, type CheckItem, type Lang } from './content';

// Pure HTML for homehold.website/sdd. pages/sdd.ts owns the DOM, the
// language switch and the saved checks; this file only turns state into markup.

/** Escapes text, then turns `backticks` into <code>. */
export function inline(text: string): string {
  return escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
}

export const TOTAL_ITEMS = CHECKLIST.reduce((n, g) => n + g.items.length, 0);

export function countChecked(group: CheckGroup, checked: Set<string>): number {
  return group.items.filter((i) => checked.has(i.id)).length;
}

export function progressText(lang: Lang, done: number, total: number): string {
  return lang === 'uk' ? `${done} з ${total}` : `${done} of ${total}`;
}

function renderItem(item: CheckItem, lang: Lang, checked: Set<string>): string {
  const on = checked.has(item.id);
  return `
    <li class="sdd-item${on ? ' is-done' : ''}">
      <label class="sdd-item-head">
        <input type="checkbox" data-check="${item.id}" ${on ? 'checked' : ''} />
        <span class="sdd-item-id">${item.id}</span>
        <span class="sdd-item-title">${inline(item.title[lang])}</span>
      </label>
      <p class="sdd-why">${inline(item.why[lang])}</p>
      <div class="sdd-example">
        <span class="sdd-example-label">${UI.inEneri[lang]}</span>
        <p>${inline(item.example[lang])}</p>
        ${item.code ? `<pre><code>${escapeHtml(item.code)}</code></pre>` : ''}
      </div>
    </li>`;
}

function renderGroup(group: CheckGroup, lang: Lang, checked: Set<string>): string {
  const done = countChecked(group, checked);
  const total = group.items.length;
  return `
    <section class="sdd-group" aria-labelledby="sdd-g-${group.id}">
      <div class="sdd-group-head">
        <h3 id="sdd-g-${group.id}">${group.id}. ${escapeHtml(group.title[lang])}</h3>
        <span class="sdd-count" data-group-count="${group.id}">${progressText(lang, done, total)}</span>
      </div>
      <ol class="sdd-items">${group.items.map((i) => renderItem(i, lang, checked)).join('')}</ol>
    </section>`;
}

export function renderSdd(lang: Lang, checked: Set<string>): string {
  const done = CHECKLIST.reduce((n, g) => n + countChecked(g, checked), 0);
  return `
    <div class="sdd">
      <nav class="sdd-bar">
        <a class="sdd-back" href="/">← ${UI.back[lang]}</a>
        <span class="sdd-total" data-total>${progressText(lang, done, TOTAL_ITEMS)}</span>
        <div class="sdd-lang" role="group" aria-label="${UI.langLabel[lang]}">
          <button type="button" data-lang="uk" aria-pressed="${lang === 'uk'}">UA</button>
          <button type="button" data-lang="en" aria-pressed="${lang === 'en'}">EN</button>
        </div>
      </nav>

      <header class="sdd-head">
        <h1>${UI.title[lang]}</h1>
        <p class="sdd-lead">${inline(UI.lead[lang]).replace('sdd.huye.moe', `<a href="${SOURCE_URL}/${lang}/index.html" target="_blank" rel="noopener">sdd.huye.moe</a>`)}</p>
      </header>

      <section class="sdd-section">
        <h2>${UI.insights[lang]}</h2>
        <ul class="sdd-insights">
          ${INSIGHTS.map((i) => `<li><strong>${inline(i.title[lang])}.</strong> ${inline(i.body[lang])}</li>`).join('')}
        </ul>
      </section>

      <section class="sdd-section">
        <h2>${UI.habits[lang]}</h2>
        <table class="sdd-habits">
          <thead><tr><th scope="col">${UI.habitOld[lang]}</th><th scope="col">${UI.habitNew[lang]}</th></tr></thead>
          <tbody>
            ${HABITS.map(([old, now]) => `<tr><td><s>${escapeHtml(old[lang])}</s></td><td>${escapeHtml(now[lang])}</td></tr>`).join('')}
          </tbody>
        </table>
      </section>

      <section class="sdd-section">
        <div class="sdd-checklist-head">
          <h2>${UI.checklist[lang]}</h2>
          <button type="button" class="btn btn-sm btn-text btn-neutral" data-reset ${done ? '' : 'disabled'}>${UI.reset[lang]}</button>
        </div>
        <p class="sdd-note">${UI.checklistNote[lang]}</p>
        ${CHECKLIST.map((g) => renderGroup(g, lang, checked)).join('')}
      </section>

      <section class="sdd-section">
        <h2>${UI.minimal[lang]}</h2>
        <p>${inline(UI.minimalLead[lang])}</p>
        <pre class="sdd-card"><code>${escapeHtml(MINIMAL_CARD[lang])}</code></pre>
        <p>${inline(UI.minimalScale[lang])}</p>
      </section>

      <footer class="sdd-foot">${inline(UI.footer[lang])}</footer>
    </div>`;
}
