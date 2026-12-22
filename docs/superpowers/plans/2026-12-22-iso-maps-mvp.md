# Iso Maps MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working `/maps` builder in Homehold with a minimal code-drawn tile set (3 themes), save/load and PDF export, to test the functionality before investing in rich tiles.

**Architecture:** Backend: one Prisma model `IsoMap` + `/isomap` CRUD router behind a new `maps` permission. Frontend: lazy page chunk `pages/maps.ts` with pure, unit-tested modules (geometry, map model, tile catalogue) and a thin SVG renderer/editor UI. PDF is built client-side from the same SVG.

**Tech Stack:** Express + Prisma + vitest/supertest (backend); vanilla TS + Vite + vitest (frontend); `jspdf` + `svg2pdf.js` (lazy).

**Spec:** `docs/superpowers/specs/2026-12-22-iso-maps-design.md` (MVP = stage 1 with a minimal tile set; no Opus-drawn tiles, no room generator yet).

## Global Constraints

- Work only in `/root/homehold/homehold-maps` (branch `feature/maps`). No push without the owner's explicit yes. No commits unless the owner asks (owner rule overrides "commit" steps below).
- Tests never touch the live DB: integration tests use `docker-compose.test.yml` (:5434, `TEST_DB_AVAILABLE=1`).
- Tile paint values only: `var(--ink)`, `var(--shade)`, `var(--paper)`, `none`. Outline stroke 2, detail stroke 1.
- Grid: 2:1 iso, cell 64×32, level height 32. Max 48×48 cells, levels 0–5.
- Slots: `floor`, `wallN`, `wallW`, `object`, `ceiling`. Rotation 0–3.
- Default colours: ink `#000000`, shade `#BDBDBD`, paper `#FFFFFF`.
- UI copy in Ukrainian.

## Review Focus

1. Map `data` larger than the limit (256 KB) or malformed → 400, nothing saved.
2. Another user's map id → 404 (never leaked or overwritten).
3. Placing on a cell outside the grid or above level 5 → ignored, no crash.
4. Autosave while a previous save is in flight → saves serialise; last state wins.
5. Custom PDF size with non-numeric/zero/huge mm (limit 10–2000 mm) → clamped, export still works.

---

### Task 1: Backend — IsoMap model, `maps` permission, `/isomap` API

**Files:**
- Modify: `backend/prisma/schema.prisma` (model `IsoMap { id uuid, ownerId → User (onDelete Cascade), name String, data Json, createdAt, updatedAt }`, back-relation on User)
- Create: `backend/src/apps/isomap/isomap.router.ts`
- Modify: `backend/src/routes.ts`, `backend/src/app.ts` (mount `/isomap`), `backend/src/middleware/Authentication.ts` (`PERMISSIONS` += `'maps'`), `backend/test/helpers/db.ts` (`resetData` deletes isoMap first)
- Test: `backend/test/integration/isomap.test.ts`

**Interfaces — produces (JSON):**
- `GET /isomap` → `[{id,name,updatedAt}]` (own, newest first)
- `POST /isomap {name, data}` → 201 `{id,name,data,updatedAt}`
- `GET /isomap/:id` → `{id,name,data,updatedAt}`
- `PUT /isomap/:id {name?, data?}` → 200 same shape
- `POST /isomap/:id/duplicate` → 201 (name + " (копія)")
- `DELETE /isomap/:id` → 204
- `data` must be an object with `cells` array; serialized ≤ 256 KB, else 400. Name 1–80 chars (trimmed), default "Нова мапа". Max 200 maps per user (400).

- [ ] Step 1: test `isomap CRUD`: plain user → 403; admin creates, lists, gets, updates, duplicates, deletes; other user GET/PUT/DELETE on it → 404; `data` 300 KB → 400; `data: "x"` → 400.
- [ ] Step 2: run `npm test -- isomap` with test DB → fails.
- [ ] Step 3: implement router + schema + permission.
- [ ] Step 4: run → passes; full backend suite still green.

### Task 2: Frontend pure core — geometry, map model, history

**Files:**
- Create: `frontend/src/maps/geometry.ts`, `frontend/src/maps/model.ts`
- Test: `frontend/src/maps/geometry.test.ts`, `frontend/src/maps/model.test.ts`

**Interfaces — produces:**
- `geometry.ts`: `CELL_W=64, CELL_H=32, LEVEL_H=32`; `toScreen(x:number,y:number,z:number): {sx:number, sy:number}` (anchor = bottom vertex of the floor diamond: `sx=(x-y)*32`, `sy=(x+y)*16+32-z*32`); `toCell(sx:number, sy:number, z:number): {x:number,y:number}` (inverse, floored); `drawOrder(a:Cell,b:Cell): number` (z, then x+y, then slot order floor<wallN<wallW<object<ceiling).
- `model.ts`: types `Slot`, `Cell {x,y,z,slot,tile,rot}`, `MapData {w,h,cells:Cell[],colors:{ink,shade,paper},view:{grid:boolean,ceiling:boolean}}`; `emptyMap(w=16,h=16): MapData`; `place(m, cell): MapData` (replaces same x,y,z,slot; ignores out-of-bounds / z∉0..5); `erase(m,x,y,z,slot?)` (no slot = all slots at that x,y,z); `rotate(m,x,y,z,slot)`; `History` class with `push(m)`, `undo(): MapData|null`, `redo()`, cap 100.

- [ ] Step 1: tests: `toCell(toScreen(x,y,z)) ` round-trips for a 5×5 sample at z 0 and 2; place twice in same slot keeps 1 cell; place out of bounds → unchanged; erase without slot clears all; undo/redo restores; drawOrder sorts floor before object in same cell and far cell before near cell.
- [ ] Step 2: run `npx vitest run src/maps` → fails.
- [ ] Step 3: implement.
- [ ] Step 4: run → passes.

### Task 3: Minimal tile catalogue (code-drawn SVG)

**Files:**
- Create: `frontend/src/maps/tiles.ts` (catalogue + SVG builders), `frontend/src/maps/patterns.ts` (shared `<pattern>` defs: stipple, hatch, brick, planks, tiles — vars only)
- Test: `frontend/src/maps/tiles.test.ts`

**Interfaces — produces:**
- `type TileDef {id:string, theme:ThemeId, group:Group, name:string, slot:Slot, svg:(rot:number)=>string}` where svg returns inner SVG markup drawn relative to the cell anchor.
- `THEMES: {id:'home'|'industrial'|'nature', name:string, groups:Group[]}[]`; `TILES: TileDef[]`; `tileById(id): TileDef|undefined`; `patternDefs(): string`.
- Minimal set (~22 tiles): **Житло** — floor parquet, floor tile, wall plaster (wallN/wallW), wall with door, wall with window, stairs (object), ladder (object), table, bed, box, ceiling slab. **Індустріальне** — floor concrete, floor grating, wall brick, wall with roll-up door, shelving, pallet+crates, barrel. **Природа** — grass, dirt, raised ground block (hill), rock cliff block (2 levels), cave wall, boulder, bush.

- [ ] Step 1: test: every tile for rot 0–3 returns markup whose `fill`/`stroke` attributes are only `var(--ink|--shade|--paper)` or `none`/`url(#…)`; no `<script`, `<image`, `href="http`; every theme has ≥1 floor and ≥1 wall; ids unique.
- [ ] Step 2: run → fails.
- [ ] Step 3: implement; render a contact sheet (all tiles, rot 0 and 1) via Playwright into the scratchpad and look at it.
- [ ] Step 4: run → passes.

### Task 4: Renderer + editor page `/maps`

**Files:**
- Create: `frontend/src/maps/render.ts` (`renderMapSvg(m:MapData, opts:{grid:boolean, level:number|null, forExport:boolean}): string` — full `<svg>` with viewBox fitted to content, CSS vars set from `m.colors`), `frontend/src/maps/api.ts` (typed client for `/isomap`), `frontend/src/pages/maps.ts` (`initMaps()`), `frontend/src/maps/maps.css`
- Modify: `frontend/src/main.ts` (lazy route `/maps`), `frontend/src/pages/landing.ts` (Maps card + permission checkbox `['maps','Maps']`, nav link)
- Test: `frontend/src/maps/render.test.ts`

**Behaviour:**
- List view: own maps, "Нова мапа", open, rename, duplicate, delete (confirm).
- Editor: left panel theme select → group tabs → tile thumbnails; canvas with pan (drag with empty tool / two fingers), zoom (wheel / pinch), hover cell highlight; tools Поставити / Стерти / Повернути / Піпетка; level −/+ (shows current level, lower levels dimmed); undo/redo (Ctrl+Z / Ctrl+Shift+Z + buttons); toggles сітка / стеля; colour inputs лінії / заливка / фон; grid size (w×h) on create; autosave debounced 2 s with status "Збережено"/"Зберігаю…"/"Помилка", serialised saves.
- Phone (<760px): panel becomes bottom sheet; tap places.

- [ ] Step 1: render test: one floor + one wall → svg contains both tile markups in draw order, `--ink` set to map colour, viewBox non-empty; empty map → valid svg.
- [ ] Step 2: implement; build passes (`npm run build`).
- [ ] Step 3: run dev stack against the test DB, drive with Playwright at 1280 and 390 widths: create map, place tiles from each theme, rotate, erase, change colours, reload → state persists. Screenshot and look.

### Task 5: PDF export

**Files:**
- Create: `frontend/src/maps/pdf.ts` (`exportPdf(m:MapData, name:string, page:{format:'a4p'|'a4l'|'custom', wMm?:number, hMm?:number, grid:boolean}): Promise<void>`; lazy `import('jspdf')`, `import('svg2pdf.js')`)
- Modify: `frontend/package.json` (deps `jspdf`, `svg2pdf.js`), `pages/maps.ts` (PDF dialog)
- Test: `frontend/src/maps/pdf.test.ts` for `fitToPage(contentW, contentH, pageW, pageH, margin=10): {scale,x,y}` and `clampMm`.

- [ ] Step 1: tests for `fitToPage` (wide map on portrait → width-bound, centred) and `clampMm` (0→10, 5000→2000, NaN→210).
- [ ] Step 2: implement; check whether patterns survive svg2pdf — if not, render patterned faces as flat `--shade` fill in export mode.
- [ ] Step 3: export a sample map in Playwright (download), open the PDF with `pdftoppm`/Playwright to PNG, look at it.

### Task 6: Wrap-up

- [ ] Update `CLAUDE.md` with a short "Maps feature" section (routes, model, tile contract).
- [ ] Full test suites (backend with test DB, frontend), both builds.
- [ ] Report to owner with screenshots; ask before push to `dev`.
