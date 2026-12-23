import '@fontsource-variable/inter';
import '../sdd/sdd.css';
import { CHECKLIST, UI, type Lang } from '../sdd/content';
import { CHECKS_KEY, LANG_KEY, readChecks, readLang } from '../sdd/state';
import { countChecked, progressText, renderSdd, TOTAL_ITEMS } from '../sdd/view';

// homehold.website/sdd: the SDD handbook digest and project setup checklist.
// Public page, no API. Text lives in sdd/content.ts; markup in sdd/view.ts.

let lang: Lang = 'uk';
let checked = new Set<string>();

const app = () => document.querySelector<HTMLDivElement>('#app')!;

function saveChecks(): void {
  localStorage.setItem(CHECKS_KEY, JSON.stringify([...checked]));
}

function render(): void {
  document.documentElement.lang = lang === 'uk' ? 'uk' : 'en';
  document.title = `${UI.docTitle[lang]} · Homehold`;
  app().innerHTML = renderSdd(lang, checked);
}

// A tick only changes its own row and the counters; the page is not
// re-rendered, so the reader keeps their place.
function updateCounts(): void {
  const root = app();
  for (const g of CHECKLIST) {
    const el = root.querySelector(`[data-group-count="${g.id}"]`);
    if (el) el.textContent = progressText(lang, countChecked(g, checked), g.items.length);
  }
  const total = root.querySelector('[data-total]');
  if (total) total.textContent = progressText(lang, checked.size, TOTAL_ITEMS);
  root.querySelector<HTMLButtonElement>('[data-reset]')!.disabled = checked.size === 0;
}

function onChange(e: Event): void {
  const box = e.target as HTMLInputElement;
  const id = box.dataset.check;
  if (!id) return;
  if (box.checked) checked.add(id);
  else checked.delete(id);
  box.closest('.sdd-item')?.classList.toggle('is-done', box.checked);
  saveChecks();
  updateCounts();
}

function onClick(e: Event): void {
  const target = e.target as HTMLElement;
  const langBtn = target.closest<HTMLButtonElement>('[data-lang]');
  if (langBtn) {
    const next = langBtn.dataset.lang as Lang;
    if (next === lang) return;
    lang = next;
    localStorage.setItem(LANG_KEY, lang);
    const url = new URL(location.href);
    url.searchParams.set('lang', lang);
    history.replaceState(null, '', url);
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    return;
  }
  if (target.closest('[data-reset]')) {
    checked = new Set();
    saveChecks();
    for (const box of app().querySelectorAll<HTMLInputElement>('[data-check]')) {
      box.checked = false;
      box.closest('.sdd-item')?.classList.remove('is-done');
    }
    updateCounts();
  }
}

export function initSdd(): void {
  lang = readLang(location.search, localStorage.getItem(LANG_KEY));
  checked = readChecks(localStorage.getItem(CHECKS_KEY));
  render();
  app().addEventListener('change', onChange);
  app().addEventListener('click', onClick);
}
