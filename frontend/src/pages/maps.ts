import '@fontsource-variable/inter';
import '../maps/maps.css';
import { fetchMe, isLoggedIn, type CurrentUser } from '../auth';
import { escapeHtml } from '../dom-utils';
import { mapsApi, type IsoMapRecord, type MapSummary } from '../maps/api';
import { toCell } from '../maps/geometry';
import { cellsAt, emptyMap, erase, History, MAX_LEVEL, MAX_SIZE, normaliseMap, rotate, type Cell, type MapData, type Slot } from '../maps/model';
import { Saver, type SaveStatus } from '../maps/saver';
import { renderMapSvg } from '../maps/render';
import { placeTile } from '../maps/place';
import { GROUP_NAMES, THEMES, TILES, tileById, type Group, type ThemeId, type TileDef } from '../maps/tiles';
import { patternDefs } from '../maps/draw';

// homehold.website/maps — Iso Maps: a personal isometric map builder.
// Two views: the list of maps and the editor (?id=<map>). The editor
// re-renders only the map <svg> on each edit; panels are rendered once
// per view so inputs keep focus.

type Tool = 'place' | 'erase' | 'pick' | 'rotate' | 'pan';

interface Editor {
  id: string;
  name: string;
  map: MapData;
  history: History;
  tool: Tool;
  theme: ThemeId;
  group: Group;
  tileId: string;
  rot: number;
  /** new walls are placed cut low */
  wallLow: boolean;
  level: number;
  zoom: number;
  panX: number;
  panY: number;
  saver: Saver<{ name: string; data: MapData }>;
}

const app = () => document.querySelector<HTMLDivElement>('#app')!;
let user: CurrentUser | null = null;
let ed: Editor | null = null;

const TOOL_NAMES: Record<Tool, string> = { place: 'Ставити', erase: 'Стерти', pick: 'Піпетка', rotate: 'Повернути', pan: 'Рука' };
const THUMB_VIEWBOX = '-40 -104 80 120';

// ---------- boot ----------

export async function initMaps(): Promise<void> {
  if (!isLoggedIn()) return renderMessage('Увійди на головній сторінці Homehold, щоб користуватися мапами.');
  try {
    user = await fetchMe();
  } catch {
    return renderMessage('Сесія закінчилась. Увійди знову на головній сторінці.');
  }
  if (!user.permissions.includes('maps')) return renderMessage('У тебе немає доступу до Iso Maps. Попроси адміна.');
  window.addEventListener('popstate', () => void route());
  window.addEventListener('beforeunload', (e) => {
    if (ed?.saver.pending) {
      void ed.saver.flush();
      e.preventDefault();
    }
  });
  await route();
}

async function route(): Promise<void> {
  const id = new URLSearchParams(location.search).get('id');
  if (id) await openEditor(id);
  else await showList();
}

function go(url: string): void {
  history.pushState(null, '', url);
  void route();
}

/** leave the editor only once the map is saved, or the user agrees to drop changes */
async function leaveEditor(url: string): Promise<void> {
  if (ed && !(await ed.saver.flush())) {
    const msg = ed.saver.status.state === 'error' ? ed.saver.status.message : '';
    if (!confirm(`Не вдалося зберегти мапу${msg ? ` (${msg})` : ''}. Вийти без збереження останніх змін?`)) return;
  }
  go(url);
}

function renderMessage(text: string, extra = ''): void {
  app().innerHTML = `<div class="im-page"><header class="im-top"><a href="/" class="im-home">Homehold</a></header><p class="im-msg">${escapeHtml(text)}</p>${extra}</div>`;
}

// ---------- list ----------

async function showList(): Promise<void> {
  if (ed) ed.saver.stop();
  ed = null;
  let maps: MapSummary[] = [];
  try {
    maps = await mapsApi.list();
  } catch (e) {
    return renderMessage((e as Error).message);
  }
  const date = (s: string) => new Date(s).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  app().innerHTML = `
  <div class="im-page">
    <header class="im-top"><a href="/" class="im-home">Homehold</a><h1>Ізометричні мапи</h1></header>
    <form id="im-new" class="im-new">
      <label>Назва <input name="name" maxlength="80" placeholder="Нова мапа"></label>
      <label>Ширина <input name="w" type="number" min="1" max="${MAX_SIZE}" value="16"></label>
      <label>Глибина <input name="h" type="number" min="1" max="${MAX_SIZE}" value="16"></label>
      <button class="btn btn-fill btn-primary" type="submit">Створити мапу</button>
    </form>
    <ul class="im-list">
      ${maps.length ? maps.map((m) => `
        <li>
          <a href="?id=${m.id}" data-open="${m.id}"><strong>${escapeHtml(m.name)}</strong><small>${date(m.updatedAt)}</small></a>
          <button class="btn btn-sm btn-stroke btn-neutral" data-dup="${m.id}">Копія</button>
          <button class="btn btn-sm btn-stroke btn-danger" data-del="${m.id}" data-name="${escapeHtml(m.name)}">Видалити</button>
        </li>`).join('') : '<li class="im-empty">Ще немає мап. Створи першу вище.</li>'}
    </ul>
    <p class="im-err" id="im-list-err" role="alert"></p>
  </div>`;
  // every list action shows its error instead of failing silently
  const guarded = (btn: HTMLButtonElement | null, run: () => Promise<void>) => async () => {
    const err = document.getElementById('im-list-err');
    if (err) err.textContent = '';
    if (btn) btn.disabled = true;
    try {
      await run();
    } catch (e) {
      if (err) err.textContent = (e as Error).message;
      if (btn) btn.disabled = false;
    }
  };
  document.getElementById('im-new')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const f = new FormData(form);
    void guarded(form.querySelector('button'), async () => {
      const name = String(f.get('name') || '').trim() || 'Нова мапа';
      const created = await mapsApi.create(name, emptyMap(Number(f.get('w')), Number(f.get('h'))));
      go(`?id=${created.id}`);
    })();
  });
  app().querySelectorAll<HTMLAnchorElement>('[data-open]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      go(`?id=${a.dataset.open}`);
    }),
  );
  app().querySelectorAll<HTMLButtonElement>('[data-dup]').forEach((b) =>
    b.addEventListener('click', guarded(b, async () => {
      await mapsApi.duplicate(b.dataset.dup!);
      void showList();
    })),
  );
  app().querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!confirm(`Видалити мапу «${b.dataset.name}»? Це не можна скасувати.`)) return;
      void guarded(b, async () => {
        await mapsApi.remove(b.dataset.del!);
        void showList();
      })();
    }),
  );
}

// ---------- editor ----------

async function openEditor(id: string): Promise<void> {
  let rec: IsoMapRecord;
  try {
    rec = await mapsApi.get(id);
  } catch (e) {
    return renderMessage((e as Error).message, '<p><a href="/maps">← До списку мап</a></p>');
  }
  const map = normaliseMap(rec.data);
  const first = TILES[0];
  ed = {
    id, name: rec.name, map, history: new History(), tool: 'place', theme: first.theme, group: first.group, tileId: first.id,
    rot: 0, wallLow: false, level: 0, zoom: 1, panX: 0, panY: 0,
    saver: new Saver({
      snapshot: () => ({ name: ed!.name, data: ed!.map }),
      save: async (v) => {
        await mapsApi.update(id, v);
      },
      onStatus: () => renderStatus(),
    }),
  };
  ed.history.push(map);
  renderEditor();
}

function themeTiles(theme: ThemeId, group: Group): TileDef[] {
  return TILES.filter((t) => t.theme === theme && t.group === group && !t.hidden);
}

function thumb(t: TileDef, rot = 0): string {
  const slot = t.slot === 'wall' ? 'wallN' : t.slot;
  return `<svg viewBox="${THUMB_VIEWBOX}" aria-hidden="true">${t.svg(rot, slot as Slot)}</svg>`;
}

function renderEditor(): void {
  const e = ed!;
  const th = THEMES.find((t) => t.id === e.theme)!;
  app().innerHTML = `
  <div class="im-editor">
    <svg width="0" height="0" class="im-defs" aria-hidden="true"><defs>${patternDefs()}</defs></svg>
    <header class="im-bar">
      <a href="/maps" class="im-back" data-back>← Мапи</a>
      <input id="im-name" class="im-name" maxlength="80" value="${escapeHtml(e.name)}" aria-label="Назва мапи">
      <span id="im-save" class="im-save"></span>
      <span class="im-grow"></span>
      <button class="btn btn-sm btn-stroke btn-neutral" id="im-undo" title="Скасувати (Ctrl+Z)">↶</button>
      <button class="btn btn-sm btn-stroke btn-neutral" id="im-redo" title="Повторити (Ctrl+Shift+Z)">↷</button>
      <button class="btn btn-sm btn-fill btn-primary" id="im-pdf">PDF</button>
    </header>
    <aside class="im-panel" id="im-panel">
      <label class="im-field">Тема
        <select id="im-theme">${THEMES.map((t) => `<option value="${t.id}" ${t.id === e.theme ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
      </label>
      <div class="im-groups" id="im-groups">${th.groups.map((g) => `<button data-group="${g}" class="${g === e.group ? 'on' : ''}">${GROUP_NAMES[g]}</button>`).join('')}</div>
      <div class="im-rotbar">
        <button id="im-rot-l" aria-label="Повернути проти годинникової">↺</button>
        <span>Поворот <b id="im-rot-p"></b></span>
        <button id="im-rot-r" aria-label="Повернути за годинниковою">↻</button>
      </div>
      <div class="im-seg im-wallmode" id="im-wallmode" title="Як ставити нові стіни">
        <button data-low="0" class="${e.wallLow ? '' : 'on'}">Висока стіна</button><button data-low="1" class="${e.wallLow ? 'on' : ''}">Низька стіна</button>
      </div>
      <div class="im-tiles" id="im-tiles"></div>
    </aside>
    <div class="im-tools">
      <button class="btn btn-sm btn-fill btn-primary im-sheet-btn" id="im-sheet">Тайли</button>
      <div class="im-seg" id="im-toolset">${(Object.keys(TOOL_NAMES) as Tool[]).map((t) => `<button data-tool="${t}" class="${t === e.tool ? 'on' : ''}">${TOOL_NAMES[t]}</button>`).join('')}</div>
      <button class="btn btn-sm btn-stroke btn-neutral" id="im-rot" title="Поворот нового тайла (R)">⟳ <span id="im-rot-v"></span></button>
      <span class="im-level">Рівень <button id="im-down" aria-label="Нижче">−</button><b id="im-level-v"></b><button id="im-up" aria-label="Вище">+</button></span>
      <label class="im-check"><input type="checkbox" id="im-grid" ${e.map.view.grid ? 'checked' : ''}> Сітка</label>
      <label class="im-check"><input type="checkbox" id="im-ceiling" ${e.map.view.ceiling ? 'checked' : ''}> Стеля</label>
      <label class="im-check" title="Невисока стінка під підлогою на відкритих краях"><input type="checkbox" id="im-base-thin" ${e.map.view.base === 'thin' ? 'checked' : ''}> Тонкий борт</label>
      <label class="im-check" title="Стінка на цілий рівень під підлогою на відкритих краях"><input type="checkbox" id="im-base-tall" ${e.map.view.base === 'tall' ? 'checked' : ''}> Високий борт</label>
      <label class="im-color">Лінії <input type="color" id="im-ink" value="${e.map.colors.ink}"></label>
      <label class="im-color">Тінь <input type="color" id="im-shade" value="${e.map.colors.shade}"></label>
      <label class="im-color" title="Колір світлих граней тайлів; аркуш завжди білий">Фон тайлів <input type="color" id="im-paper" value="${e.map.colors.paper}"></label>
      <span class="im-zoom"><button id="im-zout" aria-label="Віддалити">−</button><button id="im-zfit">100%</button><button id="im-zin" aria-label="Наблизити">+</button></span>
    </div>
    <main class="im-stage" id="im-stage"><div class="im-canvas" id="im-canvas"></div><svg class="im-hover" id="im-hover"></svg></main>
    <dialog id="im-pdf-dlg" class="im-dlg">
      <form method="dialog" id="im-pdf-form">
        <h2>Експорт у PDF</h2>
        <label><input type="radio" name="fmt" value="a4p" checked> A4 книжкова</label>
        <label><input type="radio" name="fmt" value="a4l"> A4 альбомна</label>
        <label><input type="radio" name="fmt" value="custom"> Свій розмір, мм</label>
        <div class="im-custom"><input name="wMm" type="number" min="10" max="2000" step="any" value="300" disabled required aria-label="Ширина, мм"> × <input name="hMm" type="number" min="10" max="2000" step="any" value="300" disabled required aria-label="Висота, мм"></div>
        <label><input type="checkbox" name="grid"> Із сіткою</label>
        <p class="im-err" id="im-pdf-err"></p>
        <menu><button value="ok" class="btn btn-fill btn-primary" id="im-pdf-go">Завантажити PDF</button><button value="cancel" formnovalidate class="btn btn-text btn-neutral">Скасувати</button></menu>
      </form>
    </dialog>
  </div>`;
  renderTiles();
  renderMap();
  renderStatus();
  wireEditor();
}

function renderTiles(): void {
  const e = ed!;
  const tiles = themeTiles(e.theme, e.group);
  if (!tiles.some((t) => t.id === e.tileId) && tiles[0]) e.tileId = tiles[0].id;
  document.getElementById('im-tiles')!.innerHTML = tiles
    .map((t) => `<button data-tile="${t.id}" class="${t.id === e.tileId ? 'on' : ''}" title="${escapeHtml(t.name)}">${thumb(t, t.slot === 'wall' ? 0 : e.rot)}<span>${escapeHtml(t.name)}</span></button>`)
    .join('');
}

function renderMap(): void {
  const e = ed!;
  const c = document.getElementById('im-canvas')!;
  c.innerHTML = renderMapSvg(e.map, { grid: e.map.view.grid, level: e.level, forExport: false });
  // 1 SVG unit = 1 CSS px at 100% zoom
  const svg = c.querySelector('svg')!;
  const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  applyView();
}

function applyView(): void {
  const e = ed!;
  const c = document.getElementById('im-canvas')!;
  c.style.transform = `translate(${e.panX}px, ${e.panY}px) scale(${e.zoom})`;
  document.getElementById('im-zfit')!.textContent = `${Math.round(e.zoom * 100)}%`;
}

function renderStatus(): void {
  const e = ed!;
  const s = document.getElementById('im-save');
  if (!s) return;
  const st: SaveStatus = e.saver.status;
  s.textContent = st.state === 'error' ? `Не збережено: ${st.message}. Пробую ще раз…` : { saved: 'Збережено', saving: 'Зберігаю…', dirty: 'Є зміни' }[st.state];
  s.className = `im-save ${st.state}`;
  s.title = s.textContent;
  document.getElementById('im-level-v')!.textContent = String(e.level);
  document.getElementById('im-rot-v')!.textContent = `${e.rot * 90}°`;
  document.getElementById('im-rot-p')!.textContent = `${e.rot * 90}°`;
  document.querySelectorAll<HTMLButtonElement>('[data-low]').forEach((b) => b.classList.toggle('on', (b.dataset.low === '1') === e.wallLow));
  document.getElementById('im-wallmode')!.hidden = tileById(e.tileId)?.slot !== 'wall';
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === e.tool));
  document.getElementById('im-stage')!.dataset.tool = e.tool;
}

// ---------- edits ----------

function commit(next: MapData): void {
  const e = ed!;
  if (next === e.map) return;
  e.map = next;
  e.history.push(next);
  renderMap();
  scheduleSave();
}

function scheduleSave(): void {
  ed!.saver.changed();
}

/** cell + position inside it (0..1) under a client point, on the current level */
function hit(clientX: number, clientY: number): { x: number; y: number; fu: number; fv: number } | null {
  const svg = document.querySelector<SVGSVGElement>('#im-canvas svg');
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  const { x, y } = toCell(p.x, p.y, ed!.level);
  // continuous grid coords of the point, to find the nearest edge
  const a = p.x / 32;
  const b = (p.y - 16 + ed!.level * 32) / 16;
  const gx = (a + b) / 2 + 0.5, gy = (b - a) / 2 + 0.5;
  return { x, y, fu: gx - x, fv: gy - y };
}

/** the wall edge nearest the pointer: own N/W edge, or the neighbour's for front edges */
function wallTarget(h: { x: number; y: number; fu: number; fv: number }): { x: number; y: number; slot: Slot } {
  const d = [
    { d: h.fv, x: h.x, y: h.y, slot: 'wallN' as Slot },
    { d: h.fu, x: h.x, y: h.y, slot: 'wallW' as Slot },
    { d: 1 - h.fv, x: h.x, y: h.y + 1, slot: 'wallN' as Slot },
    { d: 1 - h.fu, x: h.x + 1, y: h.y, slot: 'wallW' as Slot },
  ].sort((p, q) => p.d - q.d);
  return d[0];
}

function topCell(cells: Cell[], h: { fu: number; fv: number; x: number; y: number }): Cell | undefined {
  const wt = wallTarget(h);
  const wall = ed!.map.cells.find((c) => c.x === wt.x && c.y === wt.y && c.z === ed!.level && c.slot === wt.slot);
  const near = Math.min(h.fu, h.fv, 1 - h.fu, 1 - h.fv) < 0.2;
  const by = (s: Slot) => cells.find((c) => c.slot === s);
  return by('object') ?? (near && wall ? wall : undefined) ?? (ed!.map.view.ceiling ? by('ceiling') : undefined) ?? wall ?? by('floor');
}

function act(clientX: number, clientY: number, dragging: boolean): void {
  const e = ed!;
  const h = hit(clientX, clientY);
  if (!h) return;
  const tile = tileById(e.tileId);
  if (e.tool === 'place' && tile) {
    if (tile.slot === 'wall') {
      const w = wallTarget(h);
      commit(placeTile(e.map, tile, { x: w.x, y: w.y, z: e.level }, e.rot, { wallSlot: w.slot as 'wallN' | 'wallW', low: e.wallLow }));
    } else {
      commit(placeTile(e.map, tile, { x: h.x, y: h.y, z: e.level }, e.rot, {}));
    }
    return;
  }
  const here = cellsAt(e.map, h.x, h.y, e.level);
  const top = topCell(here, h);
  if (e.tool === 'erase' && top) commit(erase(e.map, top.x, top.y, top.z, top.slot));
  if (dragging) return;
  if (e.tool === 'rotate' && top) commit(rotate(e.map, top.x, top.y, top.z, top.slot));
  if (e.tool === 'pick' && top) {
    // a hidden part (car half) picks the whole object it belongs to
    const t = TILES.find((x) => x.parts?.some((p) => p.tile === top.tile)) ?? tileById(top.tile);
    if (!t) return;
    Object.assign(e, { theme: t.theme, group: t.group, tileId: t.id, rot: top.rot, tool: 'place' as Tool, wallLow: !!top.low });
    renderEditor();
  }
}

function showHover(clientX: number, clientY: number): void {
  const e = ed!;
  const hov = document.getElementById('im-hover') as unknown as SVGSVGElement | null;
  const svg = document.querySelector<SVGSVGElement>('#im-canvas svg');
  const h = hit(clientX, clientY);
  if (!hov || !svg || !h || e.tool === 'pan' || h.x < 0 || h.y < 0 || h.x >= e.map.w || h.y >= e.map.h) {
    if (hov) hov.innerHTML = '';
    return;
  }
  hov.setAttribute('viewBox', svg.getAttribute('viewBox')!);
  const r = svg.getBoundingClientRect();
  const stage = document.getElementById('im-stage')!.getBoundingClientRect();
  Object.assign(hov.style, { left: `${r.left - stage.left}px`, top: `${r.top - stage.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const pt = (gx: number, gy: number) => `${(gx - gy) * 32},${(gx + gy) * 16 - e.level * 32}`;
  const tile = tileById(e.tileId);
  if (e.tool === 'place' && tile?.slot === 'wall') {
    const w = wallTarget(h);
    const [a, b] = w.slot === 'wallN' ? [pt(w.x, w.y), pt(w.x + 1, w.y)] : [pt(w.x, w.y), pt(w.x, w.y + 1)];
    hov.innerHTML = `<polyline points="${a} ${b}" class="edge"/>`;
  } else {
    hov.innerHTML = `<polygon points="${pt(h.x, h.y)} ${pt(h.x + 1, h.y)} ${pt(h.x + 1, h.y + 1)} ${pt(h.x, h.y + 1)}"/>`;
  }
}

function setZoom(z: number, cx?: number, cy?: number): void {
  const e = ed!;
  const nz = Math.max(0.25, Math.min(6, z));
  if (cx !== undefined && cy !== undefined) {
    const stage = document.getElementById('im-stage')!.getBoundingClientRect();
    const px = cx - stage.left, py = cy - stage.top;
    e.panX = px - ((px - e.panX) * nz) / e.zoom;
    e.panY = py - ((py - e.panY) * nz) / e.zoom;
  }
  e.zoom = nz;
  applyView();
}

function undo(): void {
  const m = ed!.history.undo();
  if (m) {
    ed!.map = m;
    renderMap();
    scheduleSave();
  }
}

function redo(): void {
  const m = ed!.history.redo();
  if (m) {
    ed!.map = m;
    renderMap();
    scheduleSave();
  }
}

function wireEditor(): void {
  const e = ed!;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  $('im-name').addEventListener('input', (ev) => {
    const v = (ev.target as HTMLInputElement).value.trim();
    if (v) {
      e.name = v;
      scheduleSave();
    }
  });
  $('im-name').addEventListener('keydown', (ev) => ev.stopPropagation());
  app().querySelector('[data-back]')!.addEventListener('click', (ev) => {
    ev.preventDefault();
    void leaveEditor('/maps');
  });
  $('im-theme').addEventListener('change', (ev) => {
    e.theme = (ev.target as HTMLSelectElement).value as ThemeId;
    e.group = THEMES.find((t) => t.id === e.theme)!.groups[0];
    const g = $('im-groups');
    g.innerHTML = THEMES.find((t) => t.id === e.theme)!.groups.map((x) => `<button data-group="${x}" class="${x === e.group ? 'on' : ''}">${GROUP_NAMES[x]}</button>`).join('');
    renderTiles();
  });
  $('im-groups').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-group]');
    if (!b) return;
    e.group = b.dataset.group as Group;
    $('im-groups').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderTiles();
  });
  $('im-tiles').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-tile]');
    if (!b) return;
    e.tileId = b.dataset.tile!;
    e.tool = 'place';
    renderTiles();
    renderStatus();
    document.body.classList.remove('im-sheet-open');
  });
  $('im-toolset').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-tool]');
    if (!b) return;
    e.tool = b.dataset.tool as Tool;
    renderStatus();
  });
  const rot = () => {
    e.rot = (e.rot + 1) % 4;
    renderTiles();
    renderStatus();
  };
  $('im-rot').addEventListener('click', rot);
  $('im-rot-r').addEventListener('click', rot);
  $('im-rot-l').addEventListener('click', () => {
    e.rot = (e.rot + 3) % 4;
    renderTiles();
    renderStatus();
  });
  $('im-wallmode').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-low]');
    if (!b) return;
    e.wallLow = b.dataset.low === '1';
    renderStatus();
  });
  $('im-sheet').addEventListener('click', () => document.body.classList.toggle('im-sheet-open'));
  const level = (d: number) => {
    e.level = Math.max(0, Math.min(MAX_LEVEL, e.level + d));
    renderMap();
    renderStatus();
  };
  $('im-down').addEventListener('click', () => level(-1));
  $('im-up').addEventListener('click', () => level(1));
  $('im-undo').addEventListener('click', undo);
  $('im-redo').addEventListener('click', redo);
  const view = (k: 'grid' | 'ceiling') => (ev: Event) => commit({ ...e.map, view: { ...e.map.view, [k]: (ev.target as HTMLInputElement).checked } });
  $('im-grid').addEventListener('change', view('grid'));
  $('im-ceiling').addEventListener('change', view('ceiling'));
  // the two base toggles are exclusive: thin, tall or none
  for (const kind of ['thin', 'tall'] as const) {
    $(`im-base-${kind}`).addEventListener('change', (ev) => {
      const on = (ev.target as HTMLInputElement).checked;
      ($(`im-base-${kind === 'thin' ? 'tall' : 'thin'}`) as HTMLInputElement).checked = false;
      commit({ ...e.map, view: { ...e.map.view, base: on ? kind : 'none' } });
    });
  }
  for (const k of ['ink', 'shade', 'paper'] as const) {
    // live preview while dragging the picker, one history step on change
    $(`im-${k}`).addEventListener('input', (ev) => {
      e.map = { ...e.map, colors: { ...e.map.colors, [k]: (ev.target as HTMLInputElement).value } };
      renderMap();
    });
    $(`im-${k}`).addEventListener('change', () => {
      e.history.push(e.map);
      scheduleSave();
    });
  }
  $('im-zin').addEventListener('click', () => setZoom(e.zoom * 1.25));
  $('im-zout').addEventListener('click', () => setZoom(e.zoom / 1.25));
  $('im-zfit').addEventListener('click', () => {
    Object.assign(e, { zoom: 1, panX: 0, panY: 0 });
    applyView();
  });
  wirePdf();

  // Pointer input.
  // Mouse/pen: act on press, drag-paint with place/erase; middle button pans.
  // Touch: nothing happens until we know it's not a gesture: a tap acts on
  // release, a one-finger drag starts painting after 8px, a second finger
  // turns it into pan + pinch zoom (anchored to where the fingers started).
  const stage = $('im-stage');
  const pointers = new Map<number, { x: number; y: number }>();
  let painting = false;
  let panning: { x: number; y: number; px: number; py: number } | null = null;
  let pinch: { d: number; zoom: number; mx: number; my: number; wx: number; wy: number } | null = null;
  let touchStart: { x: number; y: number } | null = null;
  let gestured = false; // a pinch happened: ignore fingers until all are up
  let lastKey = '';
  const keyAt = (x: number, y: number) => {
    const h = hit(x, y);
    if (!h) return '';
    return `${h.x},${h.y},${e.tool === 'place' && tileById(e.tileId)?.slot === 'wall' ? wallTarget(h).slot : ''}`;
  };
  const startPaint = (x: number, y: number) => {
    painting = e.tool === 'place' || e.tool === 'erase';
    lastKey = keyAt(x, y); // the press's own cell: moving inside it must not act again
    act(x, y, false);
  };
  const stageXY = (x: number, y: number) => {
    const r = stage.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };
  stage.addEventListener('pointerdown', (ev) => {
    stage.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 2) {
      // second finger: cancel any pending tap / paint and start the gesture
      painting = false;
      touchStart = null;
      gestured = true;
      const [a, b] = [...pointers.values()];
      const m = stageXY((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: e.zoom, mx: m.x, my: m.y, wx: (m.x - e.panX) / e.zoom, wy: (m.y - e.panY) / e.zoom };
      return;
    }
    if (pointers.size > 2 || gestured) return;
    if (e.tool === 'pan' || ev.button === 1) {
      panning = { x: ev.clientX, y: ev.clientY, px: e.panX, py: e.panY };
      return;
    }
    if (ev.button !== 0) return;
    if (ev.pointerType === 'touch') touchStart = { x: ev.clientX, y: ev.clientY };
    else startPaint(ev.clientX, ev.clientY);
  });
  stage.addEventListener('pointermove', (ev) => {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const m = stageXY((a.x + b.x) / 2, (a.y + b.y) / 2);
      // keep the map point that was under the fingers' start midpoint under the current midpoint
      e.zoom = Math.max(0.25, Math.min(6, (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
      e.panX = m.x - pinch.wx * e.zoom;
      e.panY = m.y - pinch.wy * e.zoom;
      applyView();
      return;
    }
    if (gestured) return;
    if (panning) {
      e.panX = panning.px + ev.clientX - panning.x;
      e.panY = panning.py + ev.clientY - panning.y;
      applyView();
      return;
    }
    if (ev.pointerType !== 'touch') showHover(ev.clientX, ev.clientY);
    if (touchStart && Math.hypot(ev.clientX - touchStart.x, ev.clientY - touchStart.y) > 8) {
      const t = touchStart;
      touchStart = null;
      if (e.tool === 'place' || e.tool === 'erase') startPaint(t.x, t.y);
    }
    if (painting) {
      const key = keyAt(ev.clientX, ev.clientY);
      if (key && key !== lastKey) {
        lastKey = key;
        act(ev.clientX, ev.clientY, true);
      }
    }
  });
  const end = (ev: PointerEvent) => {
    const wasTap = touchStart && ev.type === 'pointerup' && !gestured;
    pointers.delete(ev.pointerId);
    if (wasTap) startPaint(touchStart!.x, touchStart!.y);
    touchStart = null;
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) {
      panning = null;
      painting = false;
      gestured = false;
    }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('pointerleave', () => {
    const hov = document.getElementById('im-hover');
    if (hov) hov.innerHTML = '';
  });
  stage.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    setZoom(e.zoom * (ev.deltaY < 0 ? 1.12 : 1 / 1.12), ev.clientX, ev.clientY);
  }, { passive: false });
  stage.addEventListener('contextmenu', (ev) => ev.preventDefault());

  document.onkeydown = (ev) => {
    if (!ed || (ev.target instanceof Element && ev.target.closest('input, select, dialog'))) return;
    // ev.code = physical key, so shortcuts work on the Ukrainian layout too
    const k = ({ KeyZ: 'z', KeyY: 'y', KeyR: 'r', KeyE: 'e', KeyB: 'b', BracketRight: ']', BracketLeft: '[' } as Record<string, string>)[ev.code] ?? ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
      ev.preventDefault();
      redo();
    } else if (k === 'r') rot();
    else if (k === 'e') { e.tool = 'erase'; renderStatus(); }
    else if (k === 'b') { e.tool = 'place'; renderStatus(); }
    else if (k === 'pageup' || k === ']') level(1);
    else if (k === 'pagedown' || k === '[') level(-1);
  };
}

function wirePdf(): void {
  const dlg = document.getElementById('im-pdf-dlg') as HTMLDialogElement;
  const form = document.getElementById('im-pdf-form') as HTMLFormElement;
  const err = document.getElementById('im-pdf-err')!;
  document.getElementById('im-pdf')!.addEventListener('click', () => {
    err.textContent = '';
    dlg.showModal();
  });
  // size fields only count (and are only validated) for a custom page
  form.addEventListener('change', () => {
    const custom = (form.elements.namedItem('fmt') as RadioNodeList).value === 'custom';
    form.querySelectorAll<HTMLInputElement>('.im-custom input').forEach((i) => (i.disabled = !custom));
  });
  form.addEventListener('submit', async (ev) => {
    const submitter = (ev as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value !== 'ok') return;
    ev.preventDefault();
    const f = new FormData(form);
    const go = document.getElementById('im-pdf-go') as HTMLButtonElement;
    go.disabled = true;
    go.textContent = 'Готую…';
    try {
      const { exportPdf } = await import('../maps/pdf');
      await exportPdf(ed!.map, ed!.name, {
        format: f.get('fmt') as 'a4p' | 'a4l' | 'custom',
        wMm: f.get('wMm') ? Number(f.get('wMm')) : Number.NaN,
        hMm: f.get('hMm') ? Number(f.get('hMm')) : Number.NaN,
        grid: f.get('grid') === 'on',
      });
      dlg.close();
    } catch (e) {
      err.textContent = `Не вдалося зробити PDF: ${(e as Error).message}`;
    } finally {
      go.disabled = false;
      go.textContent = 'Завантажити PDF';
    }
  });
}
