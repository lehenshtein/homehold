import { apiFetch } from '../api';
import { escapeHtml } from '../dom-utils';

// Kitchen "Sites" page: add recipe websites to the importer without code.
// Plain scripts on the backend (no AI): find the site's sitemaps, sample a
// few pages to say which sitemap lists recipe posts, save the site and run
// the import, watching its progress. Same permission as the AI chat
// ('kitchen-ai'); the backend enforces it on every /recipe-sites call.

type Kind = 'recipes' | 'maybe' | 'other';

interface FoundSitemap {
  url: string;
  kind: Kind;
  pages: number | null;
  sampled: number;
  recipes: number;
  recommended: boolean;
  hint: string;
}

interface Discovery {
  homepage: string;
  host: string;
  suggestedId: string;
  suggestedName: string;
  foundVia: 'robots' | 'guess' | 'none';
  robots: { found: boolean; blocksAiAgents: string[] };
  sitemaps: FoundSitemap[];
  existing: string | null;
}

interface RunReport {
  urls?: number;
  known?: number;
  fetched?: number;
  imported?: number;
  skipped?: number;
  failed?: number;
  todo?: number;
}

interface Site {
  id: string;
  name: string | null;
  homepage: string;
  sitemaps: string[];
  scope: 'all' | 'slavic';
  defaultCuisine: string | null;
  skipListings: boolean;
  filterKey: string;
  recipes: number;
  run: { status: 'idle' | 'running' | 'done' | 'failed'; startedAt: string | null; finishedAt: string | null; report: RunReport | null; error: string | null } | null;
  builtIn: boolean;
}

const api = {
  list: () => apiFetch<{ sites: Site[]; running: string | null }>('/recipe-sites'),
  discover: (url: string) => apiFetch<Discovery>('/recipe-sites/discover', { method: 'POST', body: JSON.stringify({ url }) }),
  create: (body: object) => apiFetch<Site>('/recipe-sites', { method: 'POST', body: JSON.stringify(body) }),
  run: (id: string) => apiFetch<Site>(`/recipe-sites/${encodeURIComponent(id)}/run`, { method: 'POST' }),
  remove: (id: string) => apiFetch<{ deleted: boolean }>(`/recipe-sites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

interface Draft {
  id: string;
  name: string;
  homepage: string;
  sitemaps: string;
  scope: 'all' | 'slavic';
  defaultCuisine: string;
  skipListings: boolean;
}

const s = {
  sites: null as Site[] | null,
  url: '',
  finding: false,
  found: null as Discovery | null,
  draft: null as Draft | null,
  saving: false,
  error: null as string | null,
  formError: null as string | null,
  cuisines: [] as string[],
};

let root: HTMLElement | null = null;
let poll: number | undefined;
let onRecipesChanged: () => void = () => undefined;

function browseLink(site: Site): string {
  return `/recipes?view=browse&site=${encodeURIComponent(site.filterKey)}`;
}

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
}

function badge(sm: FoundSitemap): string {
  if (sm.recommended) return '<span class="k-site-badge yes">Recipes</span>';
  if (sm.kind === 'other') return '<span class="k-site-badge no">Not recipes</span>';
  if (sm.sampled) return '<span class="k-site-badge no">No recipe data</span>';
  return '<span class="k-site-badge maybe">Maybe</span>';
}

function renderFound(f: Discovery): string {
  const d = s.draft!;
  const chosen = new Set(d.sitemaps.split('\n').map((x) => x.trim()).filter(Boolean));
  const notes: string[] = [];
  if (f.existing) notes.push(`This site is already in the list as <b>${escapeHtml(f.existing)}</b>. Adding it again would import nothing new.`);
  if (f.foundVia === 'none') notes.push('No sitemap found: robots.txt names none and the usual addresses (/sitemap_index.xml, /sitemap.xml, /wp-sitemap.xml) don’t exist. If you know the address, paste it into the sitemaps box below.');
  if (f.robots.blocksAiAgents.length) notes.push(`For your information: this site’s robots.txt asks AI crawlers (${f.robots.blocksAiAgents.map(escapeHtml).join(', ')}) not to visit.`);
  const recommended = f.sitemaps.filter((x) => x.recommended).length;
  return `
    <section class="k-sites-found">
      <h2 class="k-section-title">${escapeHtml(f.host)}</h2>
      ${f.foundVia !== 'none' ? `<p class="k-fineprint">Found ${f.sitemaps.length} sitemap${f.sitemaps.length === 1 ? '' : 's'} via ${f.foundVia === 'robots' ? 'robots.txt' : 'the standard address'}. ${recommended ? `Ticked: the ${recommended === 1 ? 'one' : recommended} with recipe posts.` : 'None of the sampled ones has recipe data.'}</p>` : ''}
      ${notes.map((n) => `<p class="k-site-note">${n}</p>`).join('')}
      <ul class="k-site-maps">
        ${f.sitemaps.map((sm) => `
          <li class="${sm.recommended ? 'rec' : ''}">
            <label>
              <input type="checkbox" data-sitemap="${escapeHtml(sm.url)}" ${chosen.has(sm.url) ? 'checked' : ''} />
              <span class="k-site-map-url">${escapeHtml(sm.url.replace(/^https?:\/\/(www\.)?/, ''))}</span>
              ${badge(sm)}
            </label>
            <p class="k-site-hint">${escapeHtml(sm.hint)}${sm.pages !== null ? ` ${sm.pages} pages listed.` : ''} <a href="${escapeHtml(sm.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a></p>
          </li>`).join('')}
      </ul>
      ${renderForm()}
    </section>`;
}

function renderForm(): string {
  const d = s.draft!;
  const v = (x: string) => escapeHtml(x);
  return `
    <form id="k-site-form" class="k-editor k-site-form" novalidate>
      <div class="k-field-row">
        <div class="k-field">
          <label for="k-site-id">Id <small>part of the site name, used in the importer</small></label>
          <input id="k-site-id" name="id" required maxlength="40" pattern="[a-z0-9][a-z0-9-]+" value="${v(d.id)}" />
        </div>
        <div class="k-field">
          <label for="k-site-name">Name</label>
          <input id="k-site-name" name="name" maxlength="80" value="${v(d.name)}" />
        </div>
      </div>
      <div class="k-field">
        <label for="k-site-maps">Sitemaps with the recipe posts <small>one per line; the ticks above fill this in</small></label>
        <textarea id="k-site-maps" name="sitemaps" rows="${Math.max(2, d.sitemaps.split('\n').length)}" placeholder="https://example.com/post-sitemap.xml">${v(d.sitemaps)}</textarea>
      </div>
      <div class="k-field-row">
        <div class="k-field">
          <label for="k-site-scope">Which recipes</label>
          <select id="k-site-scope" name="scope" class="k-select">
            <option value="all"${d.scope === 'all' ? ' selected' : ''}>All recipes on the site</option>
            <option value="slavic"${d.scope === 'slavic' ? ' selected' : ''}>Only Slavic dishes</option>
          </select>
        </div>
        <div class="k-field">
          <label for="k-site-cuisine">Default cuisine <small>when a page names none</small></label>
          <input id="k-site-cuisine" name="defaultCuisine" list="k-site-cuisines" maxlength="40" value="${v(d.defaultCuisine)}" placeholder="Ukrainian" />
          <datalist id="k-site-cuisines">${s.cuisines.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}</datalist>
        </div>
      </div>
      <label class="k-site-check"><input type="checkbox" name="skipListings" ${d.skipListings ? 'checked' : ''} /> Skip category, tag and “about” pages</label>
      ${s.formError ? `<p class="k-error">${escapeHtml(s.formError)}</p>` : ''}
      <div class="k-editor-actions">
        <span class="k-quota">Already imported pages are never fetched twice; the site is also re-checked every Sunday.</span>
        <button type="submit" class="k-button" ${s.saving ? 'disabled' : ''}>${s.saving ? 'Saving…' : 'Save and import'}</button>
      </div>
    </form>`;
}

function progress(site: Site): string {
  const run = site.run;
  if (!run || run.status === 'idle') return '<p class="k-fineprint">Not imported yet.</p>';
  const r = run.report ?? {};
  const todo = r.todo ?? 0;
  const done = Math.max(0, (r.fetched ?? 0));
  const counts = `${r.imported ?? 0} imported · ${r.skipped ?? 0} skipped${r.failed ? ` · ${r.failed} failed` : ''}`;
  if (run.status === 'running') {
    const pct = todo ? Math.min(100, Math.round((done / todo) * 100)) : 0;
    return `
      <div class="k-site-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${todo}" aria-valuenow="${done}"><span style="width:${pct}%"></span></div>
      <p class="k-fineprint">${r.todo === undefined ? 'Reading sitemaps…' : `Importing: ${done} of ${todo} pages · ${counts}`}</p>`;
  }
  if (run.status === 'failed') return `<p class="k-error">Import failed ${when(run.finishedAt)}: ${escapeHtml(run.error ?? '')}</p>`;
  return `<p class="k-fineprint">Last import ${when(run.finishedAt)}: ${r.urls ?? 0} pages in the sitemaps, ${todo} new checked · ${counts}.</p>`;
}

function renderSite(site: Site, anyRunning: boolean): string {
  const host = site.homepage.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return `
    <article class="k-site${site.run?.status === 'running' ? ' running' : ''}">
      <div class="k-site-head">
        <div>
          <h3>${escapeHtml(site.name || site.id)}</h3>
          <p class="k-fineprint"><a href="${escapeHtml(site.homepage)}" target="_blank" rel="noopener noreferrer">${escapeHtml(host)} ↗</a> · id ${escapeHtml(site.id)} · ${site.scope === 'slavic' ? 'Slavic dishes only' : 'all recipes'}${site.defaultCuisine ? ` · default ${escapeHtml(site.defaultCuisine)}` : ''}</p>
        </div>
        <a class="k-link" href="${browseLink(site)}" data-site-browse>${site.recipes} recipe${site.recipes === 1 ? '' : 's'} →</a>
      </div>
      ${site.builtIn ? '<p class="k-fineprint">Built in (sources/sites.ts) · imported every Sunday.</p>' : progress(site)}
      ${site.builtIn ? '' : `
        <div class="k-site-actions">
          <button type="button" class="k-button ghost" data-site-run="${escapeHtml(site.id)}" ${anyRunning ? 'disabled' : ''}>${site.run?.status === 'running' ? 'Importing…' : 'Import new recipes'}</button>
          <button type="button" class="k-link" data-site-delete="${escapeHtml(site.id)}" ${site.run?.status === 'running' ? 'disabled' : ''}>Remove site</button>
        </div>`}
    </article>`;
}

function html(): string {
  const anyRunning = !!s.sites?.some((x) => x.run?.status === 'running');
  const custom = s.sites?.filter((x) => !x.builtIn) ?? [];
  const builtIn = s.sites?.filter((x) => x.builtIn) ?? [];
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">Recipe sources</p>
      <h1>Add a recipe site</h1>
      <p class="k-lede">Paste a site’s address. A script finds its sitemaps and checks which one lists recipe posts; then save it and the import starts.</p>
      <form id="k-site-find" class="k-searchbar" novalidate>
        <input id="k-site-url" type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="olgainthekitchen.com" value="${escapeHtml(s.url)}" autocomplete="off" required />
        <button type="submit" class="k-button" ${s.finding ? 'disabled' : ''}>${s.finding ? 'Looking…' : 'Find sitemaps'}</button>
      </form>
      ${s.finding ? '<div class="k-thinking"><span></span><span></span><span></span><p>Reading robots.txt and the sitemaps, sampling a few pages… up to half a minute.</p></div>' : ''}
      ${s.error ? `<p class="k-error">${escapeHtml(s.error)}</p>` : ''}
    </section>
    ${s.found && s.draft ? renderFound(s.found) : ''}
    <h2 class="k-section-title">Your sites</h2>
    ${!s.sites ? '<p class="k-loading">Loading…</p>' : custom.length ? `<div class="k-sites">${custom.map((x) => renderSite(x, anyRunning)).join('')}</div>` : '<p class="k-empty">None yet. Add one above.</p>'}
    ${builtIn.length ? `<details class="k-sites-builtin"><summary>Built-in sites (${builtIn.length})</summary><div class="k-sites">${builtIn.map((x) => renderSite(x, anyRunning)).join('')}</div></details>` : ''}`;
}

function paint(): void {
  if (!root || !root.isConnected) return;
  const open = (root.querySelector('.k-sites-builtin') as HTMLDetailsElement | null)?.open;
  root.innerHTML = html();
  if (open) (root.querySelector('.k-sites-builtin') as HTMLDetailsElement | null)?.setAttribute('open', '');
  wire();
}

/** Only the site list (keeps the form and what is typed in it). */
function paintList(): void {
  if (!root?.isConnected) return;
  const anyRunning = !!s.sites?.some((x) => x.run?.status === 'running');
  const list = root.querySelector('.k-sites');
  const custom = s.sites?.filter((x) => !x.builtIn) ?? [];
  if (list && custom.length) {
    list.innerHTML = custom.map((x) => renderSite(x, anyRunning)).join('');
    wireList();
  } else paint();
}

async function refresh(listOnly = false): Promise<void> {
  try {
    const before = s.sites?.find((x) => x.run?.status === 'running')?.id;
    const { sites } = await api.list();
    s.sites = sites;
    const finished = before && sites.find((x) => x.id === before)?.run?.status !== 'running';
    if (finished) onRecipesChanged();
  } catch (err) {
    s.error = err instanceof Error ? err.message : 'Could not load the sites';
  }
  if (listOnly) paintList();
  else paint();
  schedulePoll();
}

function schedulePoll(): void {
  window.clearTimeout(poll);
  if (s.sites?.some((x) => x.run?.status === 'running')) poll = window.setTimeout(() => void refresh(true), 2000);
}

function syncChecksFromText(): void {
  const chosen = new Set(s.draft!.sitemaps.split('\n').map((x) => x.trim()).filter(Boolean));
  root?.querySelectorAll<HTMLInputElement>('[data-sitemap]').forEach((c) => (c.checked = chosen.has(c.dataset.sitemap!)));
}

function readForm(form: HTMLFormElement): void {
  const d = s.draft!;
  const f = new FormData(form);
  d.id = String(f.get('id') ?? '').trim().toLowerCase();
  d.name = String(f.get('name') ?? '');
  d.sitemaps = String(f.get('sitemaps') ?? '');
  d.scope = f.get('scope') === 'slavic' ? 'slavic' : 'all';
  d.defaultCuisine = String(f.get('defaultCuisine') ?? '');
  d.skipListings = f.get('skipListings') === 'on';
}

function wireList(): void {
  root?.querySelectorAll<HTMLButtonElement>('[data-site-run]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api.run(b.dataset.siteRun!);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : 'Could not start the import');
      }
      void refresh(true);
    }),
  );
  root?.querySelectorAll<HTMLButtonElement>('[data-site-delete]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = b.dataset.siteDelete!;
      if (!window.confirm(`Remove “${id}” from the importer? Recipes already imported stay in the catalog.`)) return;
      try {
        await api.remove(id);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : 'Could not remove it');
      }
      void refresh();
    }),
  );
}

function wire(): void {
  if (!root) return;
  wireList();
  const find = root.querySelector<HTMLFormElement>('#k-site-find');
  find?.addEventListener('submit', async (e) => {
    e.preventDefault();
    s.url = (root!.querySelector<HTMLInputElement>('#k-site-url')?.value ?? '').trim();
    if (!s.url) return;
    s.finding = true;
    s.error = null;
    s.found = null;
    s.draft = null;
    s.formError = null;
    paint();
    try {
      const f = await api.discover(s.url);
      s.found = f;
      s.draft = {
        id: f.suggestedId,
        name: f.suggestedName,
        homepage: f.homepage,
        sitemaps: f.sitemaps.filter((x) => x.recommended).map((x) => x.url).join('\n'),
        scope: 'all',
        defaultCuisine: '',
        skipListings: true,
      };
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Could not read that site';
    } finally {
      s.finding = false;
      paint();
    }
  });
  // the url input lives in a form re-rendered on every paint: keep what's typed
  root.querySelector<HTMLInputElement>('#k-site-url')?.addEventListener('input', (e) => (s.url = (e.target as HTMLInputElement).value));

  const form = root.querySelector<HTMLFormElement>('#k-site-form');
  if (!form) return;
  form.addEventListener('input', () => readForm(form));
  root.querySelectorAll<HTMLInputElement>('[data-sitemap]').forEach((c) =>
    c.addEventListener('change', () => {
      readForm(form);
      const lines = s.draft!.sitemaps.split('\n').map((x) => x.trim()).filter(Boolean);
      const url = c.dataset.sitemap!;
      const next = c.checked ? [...new Set([...lines, url])] : lines.filter((x) => x !== url);
      s.draft!.sitemaps = next.join('\n');
      const box = form.querySelector<HTMLTextAreaElement>('#k-site-maps');
      if (box) {
        box.value = s.draft!.sitemaps;
        box.rows = Math.max(2, next.length);
      }
    }),
  );
  form.querySelector<HTMLTextAreaElement>('#k-site-maps')?.addEventListener('input', () => syncChecksFromText());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    readForm(form);
    const d = s.draft!;
    s.saving = true;
    s.formError = null;
    paint();
    try {
      await api.create({
        id: d.id,
        name: d.name.trim() || null,
        homepage: d.homepage,
        sitemaps: d.sitemaps.split('\n').map((x) => x.trim()).filter(Boolean),
        scope: d.scope,
        defaultCuisine: d.defaultCuisine.trim() || null,
        skipListings: d.skipListings,
        start: true,
      });
      s.found = null;
      s.draft = null;
      s.url = '';
    } catch (err) {
      s.formError = err instanceof Error ? err.message : 'Could not save the site';
    } finally {
      s.saving = false;
    }
    await refresh();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

/** Paints the page into `el` (re-created on every page render) and loads the list. */
export function mountSites(el: HTMLElement, opts: { cuisines: string[]; onRecipesChanged: () => void }): void {
  const first = root === null || !s.sites;
  root = el;
  s.cuisines = opts.cuisines;
  onRecipesChanged = opts.onRecipesChanged;
  paint();
  if (first) void refresh();
  else schedulePoll();
}

export function unmountSites(): void {
  window.clearTimeout(poll);
  root = null;
}
