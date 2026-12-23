# Homehold - Claude Context

## Project Overview

**Homehold** is a hub/landing page linking out to all of the owner's pet
projects (starting with `eneri`), with a future shared authentication
system — including a guest account — used across those pet projects.

- **Domain**: homehold.website (Cloudflare -> Contabo VPS, already configured)
- **Backend repo**: `backend/` (this is a monorepo, unlike `eneri`/`eneri-be`
  which are split into two repos)

## Tech Stack

- TypeScript everywhere — **no Angular** (project convention shared with
  `eneri`/`eneri-be`)
- Frontend: vanilla TypeScript + Vite (no framework — deliberately light for
  a link-hub page)
- Backend: Express + TypeScript + Prisma
- Database: **PostgreSQL, one instance shared by all pet projects** (unlike
  `eneri-be`'s MongoDB, which is dedicated to that project alone)

## Ports

New projects on this VPS use a dedicated `6xxx` block, kept separate from
`eneri`/`eneri-be` (`3000`/`4000`) and the unrelated `salt-ash` project
(`4100`/`4101`) to avoid any collision or confusion:
- `homehold-frontend` -> host `127.0.0.1:6100` (container port 80, nginx)
- `homehold-backend` -> host `127.0.0.1:6101` (container port 6101, `PORT` env)
- `homehold-db` -> not published to the host by default
- `dreich` (sibling repo) -> host `127.0.0.1:6001`
- `foundry` (Foundry VTT, not in this repo — see "Foundry VTT" below) -> host `127.0.0.1:6200`

## Directory Structure

```
frontend/          # vanilla TS + Vite, no client router — see "Routing" below
  src/pages/recipes.ts + src/recipes/  # Kitchen — see "Recipes feature"
  index.html
  src/main.ts        # thin router: pathname -> initLanding() or initNotes()
  src/pages/
    landing.ts          # hero (auth UI) + project grid
    notes.ts             # pinboard app (see "Notes feature" below)
  src/auth.ts         # login/guestLogin/logout/changePassword/createUser/fetchMe
  src/pages/sdd.ts + src/sdd/  # /sdd: public bilingual (UA/EN) SDD handbook digest + setup checklist; text in sdd/content.ts, checks in localStorage
  src/notes-api.ts     # typed client for /note/* endpoints
  src/api.ts            # fetch wrapper: base /api, injects token, throws on non-2xx
  src/dom-utils.ts        # escapeHtml, formValue, onFormSubmit (shared safe-form-read helper)
  src/style.css
  vite.config.ts       # dev-only: proxies /api/* -> localhost:6101
  nginx.conf             # prod: same /api/* proxy, -> homehold-backend:6101
  Dockerfile               # multi-stage: vite build -> nginx:alpine + nginx.conf
backend/            # Express + TypeScript + Prisma
  src/server.ts      # Express app; mounts addUserToRequest, /auth, /user, /note; GET /ping
  src/routes.ts       # router aggregator (AuthenticationRoutes, UserRoutes, NoteRoutes)
  src/middleware/Authentication.ts  # addUserToRequest, requireAuthentication, requireAdmin
  src/library/
    prisma.ts          # shared PrismaClient singleton — import this, don't `new PrismaClient()` elsewhere
    password.ts          # generateSalt/hashPassword (PBKDF2, same scheme as eneri-be)
    jwt.ts                 # createToken/verifyToken (7d expiry, JWT_SIGN_KEY)
  src/apps/
    authentication/     # POST /auth/login, POST /auth/guest, POST /auth/change-password
    user/                 # GET /user/me (auth'd), POST /user (admin-only, creates account)
    note/                  # GET/POST /note, GET/PUT/DELETE /note/:id, items, share/unshare
      note.lib.ts            # PASTEL_COLORS, cleanupExpiredGuestNotes, serializeSummary/Detail
  src/scripts/seedAdmin.ts  # idempotent: creates lehenshtein/admin only if it doesn't exist yet
  prisma/schema.prisma  # User, Note, TodoItem, NoteShare — see "Notes feature" below
  Dockerfile          # node:20-alpine multi-stage, installs openssl (Prisma needs it on Alpine)
  .env.example
docker-compose.yml    # homehold-db (postgres, w/ healthcheck) + homehold-backend + homehold-frontend
docker-compose.test.yml  # throwaway test Postgres on :5434 (tmpfs)
ai-bridge/             # host-side claude CLI bridge (systemd) — see "Recipes feature"
.env.example           # POSTGRES_USER/PASSWORD/DB for docker-compose.yml
package.json            # root-only: orchestrates hot-reload dev via `concurrently` (see "Local Development")
.github/workflows/main.yml
```

### Routing (no client router, deliberately)

`/notes` isn't a build-time page or an SPA route — `main.ts` just checks
`window.location.pathname` and calls `initLanding()` or `initNotes()`.
Every navigation (including clicking a `<a href="/notes">` link) is a
normal full page load; nginx (`frontend/nginx.conf`, prod) and Vite (dev)
both fall back unmatched paths to `index.html`, which re-runs the same
router. No history/pushState handling needed. Fine for a two-page app —
revisit if a third page shows up.

## Conventions (carried over from `eneri-be` for consistency)

- Health check endpoint: `GET /ping` -> `200 ok` — used by the deploy
  workflow's health check step
- `src/routes.ts` router-aggregator pattern: each entity app's router gets
  imported and re-exported here, then mounted in `server.ts`
- Auth: JWT (7-day expiry, `JWT_SIGN_KEY`), PBKDF2 password hashing with a
  per-user salt — same scheme as `eneri-be`'s `Authentication.ts`, except
  the token payload/lookup key is `username` (eneri-be uses `email`), since
  homehold has no email/registration flow (yet)
- `addUserToRequest` is mounted globally in `server.ts` (before the route
  mounts), so `req.user` is populated (or `undefined`) on every request —
  same pattern as eneri-be
- No Joi/`ValidateSchema` layer here — request bodies are checked with
  plain `if` guards in the controllers instead, to keep the dependency
  footprint down at this scaffold stage. Revisit if validation needs grow.

## Auth — implemented (2026-08-19)

No self-registration — accounts only come from an admin creating them.

- **Bootstrap admin**: `lehenshtein` / `admin`, created by
  `src/scripts/seedAdmin.ts` on first backend start (idempotent — only
  creates it if the username doesn't already exist, so it never resets a
  password that's since been changed). **Change this password after first
  login.**
- `POST /auth/login` `{ username, password }` -> `{ token, user }`
- `POST /auth/change-password` `{ currentPassword, newPassword }`
  (requires auth) -> updates the caller's own password
- `GET /user/me` (requires auth) -> `{ username, role, isGuest }`
- `POST /user` `{ username, password }` (requires **admin** role) -> creates
  a new account with `role: 'user'` and the given temporary password; the
  new user is expected to `POST /auth/change-password` after first login
- Frontend (`src/main.ts`/`auth.ts`): token stored in `localStorage`
  (`homehold_token` key), sent back as the raw value in an `authorization`
  header (no `Bearer ` prefix — matches `eneri-be`'s convention). Session
  restored on page load via `GET /user/me`; a 401 there clears the stored
  token.
- **Guest accounts are implemented.** `POST /auth/guest` (no body) logs in
  as a single shared `guest` account — created lazily on first use, never
  registered any other way. Regular `POST /auth/login` explicitly rejects
  `isGuest` users (its random password is never revealed), so `guest` can
  only be reached through this endpoint. Every visitor who clicks "Continue
  as guest" gets the *same* account/identity — deliberate, see "Notes
  feature" below for why (one shared guest note + one shared guest to-do,
  not per-visitor).

### API routing: `/api/*` proxy, not a separate subdomain

The frontend's own nginx container proxies `/api/*` -> `homehold-backend:6101`
(stripping the prefix) over the internal Docker network — see
`frontend/nginx.conf` (prod) and `frontend/vite.config.ts` (dev,
`npm run dev`, same rewrite against `localhost:6101`). Frontend code always
calls relative `/api/...` paths (`src/api.ts`), so it's identical in dev,
Docker, and prod.

**This means the VPS's host nginx (`homehold.conf`) needed no changes** —
it already proxies everything on `homehold.website` to
`127.0.0.1:6100` (the frontend container), which now internally forwards
`/api/*` onward. The backend is still not reachable on its own subdomain
(`api.homehold.website` — see Nginx/TLS section below); it doesn't need to
be for this to work.

## Notes feature — implemented (2026-08-19)

A shared pinboard at `homehold.website/notes` — sticky notes and to-do
lists, ownable, shareable between users (including the shared `guest`
identity). Not a separate pet project (see "Shared Database" below) — its
tables (`Note`, `TodoItem`, `NoteShare`) live directly in homehold's own
schema, and it's served by homehold's own frontend/backend.

### Data model (`prisma/schema.prisma`)

- `Note` — `type` (`note` | `todo`), `title`, `content` (text body, `note`
  type only), `color` (pastel hex, random at creation, stays stable),
  `tags` (see below), `visibility` (see below), `ownerId`
- `TodoItem` — belongs to a `Note`, `text` + `done` + `position`
- `NoteShare` — join table, `(noteId, userId)` unique — only meaningful
  when `visibility = 'specific'`; the exact set of people who can see it

### Sharing model: 5 visibility levels, not free-text sharing

`Note.visibility` (enum, default `private`):

| Value | Who can see it | Why it exists |
|---|---|---|
| `private` | owner only | default |
| `public` | **everyone** — all registered users + guest | "share with everyone" |
| `guests` | owner + the shared `guest` account, **not** other registered users | lets you hand something to guest without it cluttering every registered user's "shared with me" list |
| `users` | owner + all registered users, **not** guest | broad share, deliberately excluding the noisy shared guest identity |
| `specific` | owner + whoever's explicitly picked (`NoteShare` rows) | the multiselect — picks from `GET /user`'s list, which itself excludes guest |

Guest is **never individually selectable** in the `specific` picker
(`GET /user` excludes `isGuest` users, and `note.controller.ts`'s
`updateSharing` also filters `isGuest: false` server-side even if a client
sent a guest id anyway) — the only way to reach guest is the dedicated
`guests` visibility level. This was a deliberate design decision (confirmed
with the project owner) to keep guest access as one clear toggle rather
than a name in a crowded user-picker.

Switching visibility away from `specific` clears any existing `NoteShare`
rows for that note (`updateSharing` always does
`deleteMany` → optionally `createMany` → `update` in one transaction) — so
switching back to `specific` later starts from an empty pick list, not
stale state.

### Tags & search (added 2026-08-19)

`Note.tags` is a **Postgres scalar list** (`String[]`), not a normalized
`Tag` table — right call at this scale, and `db push` handles it. Revisit
only if tags need their own metadata (colors, descriptions, renames).

**Always stored normalized** by `normalizeTags()` (`note.lib.ts`): trimmed,
lowercased, inner whitespace → `-`, deduped, each capped at
`MAX_TAG_LENGTH` (24), list capped at `MAX_TAGS` (10). So `"  Groceries "`,
`"HOME"` and `"two words"` store as `groceries`, `home`, `two-words`, and
`tags: { has: x }` lookups are always exact — no case-variant splitting.
`normalizeTag()` in `pages/notes.ts` mirrors this client-side so the chip
you see is exactly what gets saved.

**Search** is one extra `search` param on the existing `GET /note`, not a
separate endpoint: `title contains (case-insensitive) OR tags has (exact)`,
**AND-ed** with the existing visibility scope. That ordering matters —
searching can never widen what you're allowed to see (verified: a guest
searching for a term in someone's private note gets `[]`, and only starts
matching once that note is made public).

**`GET /note/tags`** returns the *caller's own* tags with usage counts,
most-used first — powers the "5 most used" clickable cloud. Prisma can't
`groupBy` array elements, so counting happens in JS over the user's own
notes; at personal-board scale that beats dropping to raw SQL `unnest`.
Note this is deliberately per-owner: your cloud never suggests tags from
notes merely shared *with* you.

**Route-ordering trap**: `router.get('/tags')` MUST stay above
`router.get('/:id')` in `note.router.ts` — Express matches in registration
order, so `/:id` would otherwise swallow `/tags` and try to look up a note
with id `"tags"`. There's a comment on it; don't reorder.

### Permissions

- **Owner only**: edit title/content, edit tags, add/edit/delete to-do
  items, delete the note, change sharing (`PUT /note/:id/sharing`)
- **Everyone else who can see it**: read-only — can open and view, cannot
  modify anything (backend enforces this in `note.controller.ts`'s
  `loadNote()` + `isOwner` checks on every mutating route; frontend also
  hides the edit/delete controls, but the backend is the actual gate)
- List filters (`GET /note?filter=`): `mine` (owned), `shared` (visible via
  any of the 4 non-private paths above, excluding your own), `all` (union)
  — matches the pinboard's All / My notes / Shared with me toggle. The
  where-clause logic lives once in `note.lib.ts`'s `visibilityWhere()`,
  reused by both `list` and `loadNote`'s `isNoteVisibleTo()` so they can't
  drift apart.

### Guest limits: one note + one to-do, 72h auto-expiry

Because every guest visitor shares the *one* `guest` account (see "Auth"
above), guest-owned content is capped **globally**, not per-visitor:
- At most 1 note **and** 1 to-do list owned by `guest` at a time (separate
  counters per `type` — `note.controller.ts`'s `create` checks
  `prisma.note.count({ where: { ownerId, type } })`)
- `cleanupExpiredGuestNotes()` (`note.lib.ts`) deletes any of `guest`'s
  notes older than 72h. **No cron job** — it just runs lazily at the top of
  `GET /note` (list) and `POST /note` (create), so it fires "each time the
  board initializes, someone goes there", per spec. Verified manually by
  backdating a guest note's `createdAt` in Postgres and confirming the next
  list call swept it (and that creation was allowed again afterward).

### API (`/note` and `/user`, all routes require auth)

| Method | Path | Notes |
|---|---|---|
| GET | `/note?filter=all\|mine\|shared&search=` | summaries for the pinboard; `search` matches title (ci substring) or exact tag |
| GET | `/note/tags` | `[{tag, count}]` — caller's own tags, most-used first. **Must be routed above `/:id`** |
| POST | `/note` | `{ type, title, content?, tags? }` or `{ type: 'todo', title, items?: string[], tags? }` |
| GET | `/note/:id` | full detail incl. items/sharedWith (owner-visible only) |
| PUT | `/note/:id` | `{ title?, content?, tags? }` — owner only |
| DELETE | `/note/:id` | owner only |
| POST/PUT/DELETE | `/note/:id/items[/:itemId]` | add/edit/delete a to-do item — owner only |
| PUT | `/note/:id/sharing` | `{ visibility, userIds? }` — owner only, see "Sharing model" above |
| GET | `/user` | `[{id, username}]`, excludes guest + caller — powers the sharing multiselect |

### Frontend UI notes

- **Design system** (`style.css` top): CSS custom properties —
  `--surface-*`/`--text*`/`--border-soft` for generic UI, separate
  `--board-*` tokens just for the pinboard, and `--tone-primary/success/
  danger/warning/neutral` driving a reusable `.btn` system:
  `.btn` + one of `.btn-fill`/`.btn-stroke`/`.btn-text` (fill = solid
  tone-colored bg with a soft glow shadow, stroke = tinted outline, text =
  ghost) + one tone class, optional `.btn-sm`/`.btn-icon`. Uses
  `color-mix()` for the tinted hover/glow states — deliberately not
  Material (no ripple, no flat elevation cards). Applied consistently
  across landing + notes; the "+ Note"/"+ To-do list" `.pastel-button`s are
  a deliberate *exception* — they're playful sticker-colored actions, not
  semantic-status buttons, so they stay outside the tone system.
- **Pinboard** (`.corkboard`): dot-grid texture via a single
  `radial-gradient`, using `--board-bg`/`--board-texture` tokens (dark by
  default, since that's how the owner actually uses it — no more literal
  brown cork blobs, which looked bad against a dark page). `min-height:
  560px`, page `max-width: 1180px` — deliberately large, it's the
  centerpiece. Stickers get a small deterministic tilt (`hashRotation()` —
  hashes the note id, not `Math.random()`, so it doesn't jitter on
  re-render) and a pin dot. A sticker shows a badge (🌍/🕶️/👥/🎯 per
  visibility) when `isSharedByMe` is true.
- **Detail panel reads as "the sticker, opened"**: `.note-detail` sets
  `--note-color` inline (the note's own pastel color) and the stylesheet
  uses it for a colored border tint, a colored glow (`box-shadow` via
  `color-mix`), a pin (`::before`) and a colored accent strip (`::after`)
  — while the card body itself stays on the normal dark `--surface-1`, per
  "still dark, but with the feeling of actually opening a sticker."
- **Type-ahead without losing focus** (the one real architectural
  constraint here): the app renders by replacing `#app.innerHTML`, so
  calling `render()` on each keystroke would destroy the very `<input>`
  being typed into and drop focus/caret after one character. Both the tag
  editor and the search box therefore use `setHtml()` (`dom-utils.ts`) to
  rewrite **only** their dropdown/chip/cloud containers, never the input.
  Any future type-ahead must follow the same rule.
- **Mobile keyboards can't be trusted to fire Enter** (reported bug: on
  Chrome/Android tags and search both appeared but "didn't work"). Android
  IMEs frequently don't emit a `keydown` with `key === 'Enter'`, and because
  the tag input sits inside the create `<form>`, tapping Go submitted the
  form and created the note with no tags at all. Three defences, all needed:
  1. an explicit **Add** button beside the tag input (never relies on a key
     event), 2. **live debounced search** (400ms) so searching needs no Enter
     at all, 3. the create-submit handler **rescues** any text still sitting
     in the tag input so a premature submit can't silently drop it. Keep all
     three if this area is touched; desktop-only testing will not catch this.
- **No debounce anywhere except live search**: both type-aheads filter
  *already-fetched* data client-side — tag suggestions from `state.myTags`
  (one `GET /note/tags` per page load), search suggestions from
  `state.suggestPool`. So they're instant, fire zero requests per
  keystroke, and have no in-flight-race bookkeeping. The *search query
  itself* is debounced (400ms) because it does hit the API — and it repaints
  only `#corkboard` via `renderCorkboardInner()` + `wireStickerClicks()`,
  never a full `render()`, so the input keeps focus mid-typing. `suggestPool` is a
  snapshot of the current filter's notes taken only on *unsearched* loads,
  so suggestions don't progressively collapse into the results as you type.
- **Tag editor** (`renderTagEditor`/`attachTagEditorHandlers`, shared by the
  create form and the detail view via a `ns` id prefix + `getTags`/`setTags`
  hooks): chips with ✕, Enter/comma to add, Backspace-on-empty removes the
  last one, and the cloud below shows the 5 most-used tags — narrowing to
  matches as you type, per spec. In the create form tags are local
  (`state.draftTags`) until submit; in the detail view each change PUTs
  optimistically and refreshes the cloud's counts.
- **Sharing panel**: `VISIBILITY_OPTIONS` (`notes-api.ts`) drives a radio
  card list with per-option help text (`.visibility-option`); picking
  `specific` reveals a checkbox "chip" list (`.user-checkbox`) fed by
  `GET /user`. Changing the radio/checkboxes only updates local
  `state.sharingDraft` and re-renders — no API call until "Save sharing" is
  clicked (`PUT /note/:id/sharing`).
- **Every path into the detail view must call `primeSharingState(note)`.**
  There are exactly two (`openNote()` and the create-note submit handler);
  both do. It sets `state.sharingDraft` *and* kicks off the `GET /user`
  fetch. Postmortem — this was a real reported bug: the create handler used
  to assemble the detail view by hand and skipped the fetch, so
  `state.registeredUsers` stayed `null`, which is exactly the value that
  renders "Loading users…". Result: on any freshly-pinned note the
  "Specific people" picker hung on that message forever — no request in
  flight, no error, nothing to debug from — while the same note worked fine
  after closing and reopening it (which routes through `openNote`). Hence
  the single shared function instead of two hand-rolled setups. If a third
  entry point ever appears, route it through `primeSharingState` too.
- Clicking a sticker opens an in-page detail view (no navigation) —
  `state.view` in `notes.ts` switches between `board` / `create` / `detail`
  and re-renders `#app`'s content, same single-page-app pattern as
  `landing.ts`.
- All forms (create note/todo, add item) use the same `onFormSubmit`/
  `withBusy` pattern as `landing.ts` — see `dom-utils.ts` and the "login
  form sends empty values" postmortem two sections up for why form values
  must be captured *before* any re-render, not looked up from the DOM
  afterward.
- Checkbox/inline-edit interactions on to-do items and the sharing
  radios/checkboxes all read `e.target`'s value directly inside the
  handler — safe by the same rule, since that's synchronous at event-fire
  time regardless of any later re-render.

## Recipes feature ("Kitchen") — implemented (2026-12-17)

`homehold.website/recipes`: an English, picture-first recipe site. Catalog
scraped from open sources, a fixed **daily menu of nine** (3 easy · 3 medium
· 3 adventurous) also pushed every morning by the Telegram bot
**@HomeholdAgent**, favourites, servings scaling, rich filters, nutrition,
and an **"Ask AI"** picker limited to **3 requests per user per day**,
enforced in the database. Like Notes, it's a homehold feature, so its
tables live in homehold's schema (`Recipe`, `RecipeFavorite`, `DailyPick`,
`TelegramSubscriber`, `AiRequest`, `AppState`).

### Access
Registered account **plus** the `recipes` permission (`User.permissions`,
a `String[]`). Admins implicitly have every permission; the shared guest
account never gets any (`hasPermission()` in `middleware/Authentication.ts`,
`requirePermission('recipes')` on the whole `/recipe` router). Admins grant
it on the landing page → **Access** (`GET /user/admin`,
`PUT /user/:id/permissions`). `GET /user/me` returns effective
`permissions`.

### Pipeline (`backend/src/apps/recipe/`)
- `sources/mealdb.ts` — TheMealDB open API (test key `1`, personal use),
  enumerated `search.php?f=a..z` (~790 meals). `sources/jsonld.ts` —
  generic **schema.org/Recipe JSON-LD** importer for any recipe page
  (admin `POST /recipe/import {url}` or CLI `import <url>`). Reading only
  the structured data is what gives "ingredients + method, no ads, no
  story". Handles `@graph`, `HowToSection`, ISO durations, unquoted
  `type=application/ld+json`, budget-blog price tags `($0.18*)`.
- `lib/ingredients.ts` → `{name, quantity, quantityMax, unit, note}`
  (fractions, unicode ½, ranges `2-3`, `2 x 400g cans`). No leading number
  ⇒ `quantity: null` (shown verbatim, never scaled).
- `lib/classify.ts` / `lib/normalize.ts` — deterministic first pass on every
  import: categories (fixed vocabulary in `lib/types.ts` `CATEGORIES`),
  vegetarian/vegan inference, time from "simmer 25-30 minutes" mentions,
  difficulty score, `exotic` = cuisine outside `FAMILIAR_CUISINES`.
- `ai/enrich.ts` — nightly AI pass (Haiku, batches of 8) overwrites the
  estimates with realistic times, difficulty and per-serving nutrition;
  sets `enrichedAt` so it runs once per recipe, and a later re-scrape
  (`importer.ts upsertRecipe`) never downgrades enriched fields.
- `lib/daily.ts` — pure, **date-seeded** picker (same day ⇒ same nine),
  avoids the last 21 days, varies main category/cuisine, prefers photos.
  `daily.service.ts` stores the result in `DailyPick` on first request, so
  site, Telegram and `/today` always agree. AI-generated recipes are never
  in the daily menu or the shared catalog list (only in favourites and the
  asker's AI history).

### Local recipe pictures (`images.ts`, added 2026-12-17)
Remote pictures are copied into the uploads volume (`r-<sha1>.<ext>`,
magic-byte checked, ≤6 MB) and `Recipe.image` points at `/api/uploads/…`;
the original URL stays in `imageSource` (the importer keeps the local copy
while the source still serves the same URL). 403/404/410 or non-image →
`image = null` (UI shows the typographic plate; the frontend also swaps any
`<img class="k-img">` that fails to load for the plate). Nightly 04:45
(`IMAGES_CRON`, `IMAGES_DAILY_LIMIT` 1500); by hand `recipes.js images`.
Telegram albums absolutise site-relative pictures with `SITE_URL`.

### Curated Slavic sites (`sources/sites.ts`, added 2026-12-17)
Sitemap crawl of a few English-language blogs (polonist, letthebakingbegin,
alyonascooking, whereismyspoon, recipesfromeurope) through the JSON-LD
parser; `scope: 'slavic'` sites keep only recipes whose cuisine or dish name
is Slavic. Only unseen URLs are fetched (imported ones via `sourceId`,
skipped ones remembered in `AppState sites:skipped:<id>`), 1.5 s between
requests per host. Weekly job Sunday 04:00 (`SITES_CRON`); by hand:
`recipes.js sites [--only ID] [--limit N] [--dry-run]`. Before adding a site:
its JSON-LD must carry ingredients + steps. robots.txt is not a gate (owner's
call, 2026-12-18), except that sites explicitly blocking Claude/Anthropic
agents aren't bulk-crawled (single pages can go through the chat). See the
exclusion note in the file.

### Our taste + our own recipes (added 2026-12-17)
- **`TasteProfile`** (single row `id='household'`, shared by everyone with
  access; `lib/taste.ts`): per-cuisine-group / cuisine / dish-type levels
  `-3 never · -1 less · 0 · 1 more · 2 love` (a specific cuisine overrides
  its group; groups in `CUISINE_GROUPS`, default `group:slavic = 2`), loved
  and avoided ingredients, free-text notes. `GET|PUT /recipe/taste`.
- **Own recipes** (`source: 'own'`, `own.controller.ts`): written by hand on
  `/recipes?view=edit`, up to 6 photos (`Recipe.photos`, cover = `image`).
  Photos are resized in the browser (≤1600px JPEG, EXIF dropped —
  `recipes/image.ts`), `POST /recipe/upload` takes the raw body, checks
  magic bytes (JPEG/PNG/WebP only), stores `<uuid>.<ext>` in `UPLOAD_DIR`
  (`homehold_uploads` volume at `/data/uploads`), served publicly by
  unguessable name at `/api/uploads/…` (an `<img>` can't send the auth
  header). Edit/delete: author or admin; dropped photos are deleted.
  Enrichment fills only fields the cook left empty. Own recipes are never
  in the daily menu (that's for discovery) nor in the AI catalog lines.
- **How they steer picks**: `taste.service.ts scoringContext()` →
  affinity = cuisine level ×1.2 + dish-type levels + loved ingredients +
  household favourites' cuisines + **similarity to our own recipes**
  (`lib/similarity.ts`: Jaccard over key ingredients, staples ignored,
  +cuisine/category bonus; ×4, capped +2.5). Used by the daily picker
  (`affinity × 0.9` in the score; "never" cuisines/types and avoided
  ingredients are filtered out), by `GET /recipe?sort=taste` (Browse
  default "Our taste"), and `GET /recipe/:id/similar` ("More like this").
  The AI prompt gets `describeTaste()` + favourites + our recipes' titles
  and key ingredients. Own recipe pages have "Find more like this with AI"
  (prefills the Ask AI prompt; still uses a pick).
- After editing taste mid-morning, re-pick today's nine with
  `recipes.js daily --reset` (otherwise it applies from tomorrow).

### Jobs (`scheduler.ts`, croner, `RECIPES_TZ` default Europe/Kyiv)
Only when `RECIPES_JOBS=true` (prod): 09:00 daily nine + broadcast, 03:15
enrich up to `ENRICH_DAILY_LIMIT` (160), Monday 03:00 TheMealDB refresh.
Telegram long polling only when `TELEGRAM_POLLING=true` — **one process per
bot token**, so never enable it in dev while prod runs.

### Telegram (`telegram.ts`, `lib/telegram-format.ts`)
`/start` subscribes and sends today's menu, `/stop`, `/today`. Morning post
= a 9-photo album (3×3 grid) + an HTML text message with numbered links to
`/recipes?r=<id>`, sent at 09:00. A 403 (bot blocked) deactivates the subscriber. Text is
built by pure functions and **pinned by snapshot tests**, so a format change
has to be accepted on purpose (`npx vitest run -u`).

### Link previews (`og.ts`, added 2026-12-17)
Telegram & co. don't run JS, so `frontend/nginx.conf` routes **preview bots
only** (`map $http_user_agent $is_preview_bot`) on `= /recipes` to the
public backend `GET /og/recipes?r=<id>`: og:title/description/image of that
recipe (cover photo, "cuisine · N min · level · kcal"), or the generic card
`frontend/public/og-kitchen.jpg` (1200×630). People still get the SPA.
Telegram caches previews: refresh an old link via @WebpageBot.

### "Not for us" (`RecipeDislike`, `lib/dislike.ts`, added 2026-12-17)
Anyone can mark a recipe (optional reason ≤200 chars); it steers the whole
household. Plain ingredient similarity misses bad *ideas* (milk, sugar,
flour are staples), so each dish also gets a signature: starch **base**
(only when the title names it, or a porridge/pudding title; baking never
counts), **sweet** (sweet words and no savoury marker) and **dairy**. A
sweet disliked dish matches candidates by how much of its signature they
carry (another starch counts 0.7); savoury dislikes use ingredient
similarity only, so "pasta with cream" doesn't sink carbonara.
`likeBad` ≥ 0.45 → affinity penalty up to −5; ≥ 0.8 (or the dish itself) →
out of the daily nine, the AI catalog and "You might also like". The AI
prompt lists the dishes, their signature and reasons (`describeDisliked`).
Marking drops the caller's favourite. API: `POST|DELETE /recipe/:id/dislike`,
`GET /recipe/dislikes`; `GET /recipe/:id` returns `disliked`, `dislikeReason`.
Today's nine are fixed once picked: re-pick with `recipes.js daily --reset`.

### Kitchen AI chat (`apps/recipe/chat/`, `frontend/src/recipes/chat.ts`, added 2026-12-18)
Floating "Ask the kitchen" button + side panel on `/recipes`. **Access: the
`kitchen-ai` permission AND `recipes`** (admins implicit, guest never),
granted on the landing page → Access. `/chat` router enforces both; threads
are per user (other users' ids → 404). `CHAT_DAILY_LIMIT` (default 50)
answers/user/day, Kyiv midnight (`lib/day.ts startOfDay`); failed turns
don't count. `CHAT_MODEL` (default sonnet).
- **Harness** (`engine.ts`): one message = one turn, run in the background
  (POST → 202, client polls `GET /chat/threads/:id` while the assistant
  message is `pending`; one pending turn per thread → 409). Each step is a
  tool-less bridge call returning `{reply, calls[]}` (`STEP_SCHEMA`); the
  backend runs the calls and feeds results back, ≤8 steps. History (16
  msgs), the recipe open on screen, household taste + "Not for us" go into
  the prompt. Interrupted turns are failed on server start.
- **Tools** (`tools.ts`, validated, run as the user): `search_recipes`,
  `get_recipe`, `read_url`, `add_kitchen_note`, `save_recipe` (English; `sourceUrl` only if read
  in this chat; duplicate URL → returns the existing one; no URL → `own`),
  `update_recipe`, `delete_recipe` (only recipes the user added, or admin),
  `set_favorite`, `mark_not_for_us`. Actions are stored on the message and
  shown as cards.
- **URL safety** (`net.ts`): http(s), ports 80/443, no credentials, every
  redirect hop must resolve to public IPs (no localhost/LAN/Docker/metadata),
  size caps. robots.txt is deliberately NOT consulted for the chat (owner's
  call, 2026-12-18: one page a household member shared, like a browser);
  the weekly crawler (`sources/sites.ts`) doesn't gate on it either, but
  skips sites that explicitly block Claude/Anthropic agents.
  Known gap: DNS-rebinding window between check and fetch. Tests set
  `CHAT_ALLOW_PRIVATE_URLS=1` to use a local fake site.
- Page text is untrusted: prompt wraps tool results and tells the model to
  ignore instructions in them; tools can only touch recipes anyway.
- Tests: `test/unit/chat-net.test.ts`, `test/integration/chat.test.ts`
  (fake bridge scripts the model; fake site with redirect/image).
- **Kitchen notes** (`Recipe.kitchenNotes`): the chat's remarks per recipe
  (checks, corrections, substitutions, doubts), appended by
  `add_kitchen_note` as `YYYY-MM-DD · user: text` (last 4000 chars kept),
  or replaced via `update_recipe {kitchenNotes}`. Shown as a "Kitchen notes"
  block under the method; scrapers never touch it.

### AI ("Ask AI") — via Claude Code on the VPS, through `ai-bridge/`
The backend container can't run the host's `claude` CLI, so
`ai-bridge/bridge.mjs` (zero-dependency Node, systemd unit
`homehold-ai-bridge`) runs **on the host** and listens on the unix socket
`/run/homehold-ai/bridge.sock`, bind-mounted into `homehold-backend`
(`docker-compose.yml`). No TCP port. Each request is one isolated
`claude -p --output-format json --json-schema … --tools "" --system-prompt …`
run in an empty dir (no file access, no MCP, no session saved), max 2
concurrent. (`--bare` can't be used: it disables the OAuth login.) Install
or update: `sh ai-bridge/install.sh`; logs: `journalctl -u homehold-ai-bridge`.
- `POST /recipe/ai {prompt}` → Claude (Sonnet) gets the catalog as
  `id | title | cuisine | categories | difficulty | min | kcal` lines,
  returns catalog picks (unknown ids dropped) and, only if the catalog
  lacks matches, up to 3 new recipes (saved as `source: 'ai'`, no photo →
  typographic "plate" on the site).
- **Limit (quota.ts)**: each request must claim a free
  `(userId, day, slot)` row, slot ∈ 1..`AI_DAILY_LIMIT`, under a unique
  index, so a 4th request can't succeed even when requests race (tested
  with 6 concurrent). A failed AI call releases its slot.

### Sites page (added 2026-12-18)
`/recipes?view=sites`, tab shown only with `kitchen-ai`; API `/recipe-sites`
behind `recipes` + `kitchen-ai` (same gate as the chat). Plain scripts, no AI:
`sources/discover.ts` reads robots.txt `Sitemap:` lines (else tries
/sitemap_index.xml, /sitemap.xml, /wp-sitemap.xml, /post-sitemap.xml),
expands sitemap indexes, classifies children by name (recipe → likely,
post → maybe, page/category/tag/author/web-story/taxonomies/wprm → not),
then samples 3 pages of up to 3 likely sitemaps for schema.org Recipe data
and ticks the ones that have it. robots.txt AI-agent blocks are shown as
information only. Saved sites live in `CrawlSite` (id slug unique across
built-ins, sitemaps, scope all|slavic, defaultCuisine, skipListings → the
`notListing` filter) and are crawled by the weekly job too (`allSites()`).
`POST /recipe-sites {…, start:true}` / `POST /:id/run` start a background
crawl (`sites.runner.ts`, one at a time per process, 409 otherwise); progress
(`CrawlReport` + `todo`) is written to the row every ~2 s and the page polls.
Custom sites' URLs pass `assertPublicUrl` per fetch. Deleting a site keeps
its recipes. Restart → running imports marked failed (`failInterruptedRuns`).

### Browse filters in the URL, stars, saved filters (added 2026-12-18)
Browse mirrors its filters into the address bar (`?view=browse&q=…&site=…`
via `history.replaceState`), so a copied link opens with the same filters;
the last ones are remembered in localStorage (`homehold.kitchen.filters`); a
link's filters win. Per account: `User.pinnedSites` (starred sources, shown
as chips in the Source group; `PUT /recipe/prefs/pins`) and `SavedFilter`
(name + query string; `GET /recipe/prefs`, `POST|DELETE /recipe/saved-filters`).

### Ask AI never writes recipes; it may search the web (2026-12-18)
Owner's call: picks come only from the catalog; the schema has no
`newRecipes`. When fewer than 3 fit, or the model sets `searchWeb` (the
dish asked for isn't in the pantry), `ai/websearch.ts` runs in the
background: a bridge call with `webSearch: true` (the CLI's WebSearch tool
only) returns page URLs; the backend reads each page itself (`safeFetch` +
`parseRecipeHtml`) and keeps only complete English schema.org recipes
(max 3), saved as `source: 'web'` — an existing one is reused untouched.
`AiRequest.webStatus` searching|done|failed (+ `webNote`); the page polls
`GET /recipe/ai/:id`. Found recipes go first. `AI_WEB_SEARCH=false` turns
it off. The bridge (`ai-bridge/bridge.mjs`, host service) must be the
version that understands `webSearch` — reinstall with `sh ai-bridge/install.sh`.

### Shopping lists (added 2026-12-18)
`/recipes?view=shopping[&id=]`, API `/shopping` behind `recipes`. A recipe
page has "Add N servings to a shopping list" (new or existing list; adding
the same recipe again adds servings). `lib/shopping.ts` (pure, no AI)
scales and merges ingredients: same normalised name + unit family (g/kg,
ml/l; others exact), countables rounded up to whole, spoons/cups to halves.
Items are rows (`ShoppingItem`, merge `key`): ticks (`checked`) and removals
(`removed`, hidden, restorable) survive re-merges after servings/recipe
changes; hand-added items are `custom`. Lists made by a `kitchen-ai` account
are `household` and visible to the other `kitchen-ai` account; others see
only their own. Done/reopen, delete. Telegram: each account links its own
chat once via `t.me/<bot>?start=link-<code>` (`GET /shopping/telegram`; bot
handles `/start link-…` / `/link …` without subscribing to the daily post);
`POST /shopping/:id/telegram` sends to the clicker's chat only (409
`needLink` otherwise). `User.telegramChatId/telegramLinkCode` deliberately
have no `@unique` (would make the container's `db push` stop at a
data-loss prompt).

### API (`/recipe`, all behind `requirePermission('recipes')`)
`GET /` (filters: `search` (title/cuisine/ingredients), `category` csv =
ALL, `difficulty` csv, `cuisine`, `maxMinutes`, `maxCalories`,
`minProtein`, `exotic=1`, `favorites=1`, `site` (source key: `mealdb`,
`own`, or `web:<host>` without www — derived in SQL from `sourceUrl`, so new
crawl sites appear on their own), `sort=title|quick|light|new`, `page`),
`GET /facets` (+ `sites` with labels/counts), `GET /random?count=20[&site=]`
(catalog only, "Not for us" twins skipped; the "Random" tab), `GET /daily`, `GET /ai/quota`, `GET /ai/history`,
`POST /ai`, `POST /import` (admin), `GET /:id`, `POST|DELETE /:id/favorite`,
`GET /dislikes`, `POST|DELETE /:id/dislike`.
Literal routes stay above `/:id` (same trap as notes).

### Frontend (`pages/recipes.ts`, `recipes/`)
Lazy-loaded chunk (its fonts + CSS only load on `/recipes`); self-hosted
Cormorant Garamond + Inter (`@fontsource`), styles scoped under
`body.kitchen`, light/dark. Views via `?view=browse|favorites|ai`,
recipe via `?r=<id>` (pushState inside the page). Same focus rule as notes:
search and the AI textarea are never re-rendered while typing — only
`#k-results` / `#k-ai-result` / `#k-ing-list` are repainted (`setHtml`).
Servings scaling + fraction formatting in `recipes/scale.ts`.

### Operator CLI
`docker exec homehold-backend node build/scripts/recipes.js <cmd>` (dev:
`npm run recipes -- <cmd>` in backend): `scrape [--limit N] [--dry-run]`,
`import <url>`, `enrich [--limit N]`, `daily [--day D] [--reset]` (prints the post),
`send <chatId>`, `broadcast`, `stats`.

### Test harness
- `npm run test:db:up` (root) — throwaway Postgres `homehold-db-test` on
  `127.0.0.1:5434`, tmpfs (`docker-compose.test.yml`). Global setup
  `db push --force-reset`es it and **refuses any DB whose name lacks
  "test"**. Never point tests at `homehold-db`.
- `npm test` (backend) — unit (`test/unit`: parsers on recorded TheMealDB
  fixtures + a noisy JSON-LD page, classifier, daily picker, Telegram post
  snapshots) + integration (`test/integration`: permissions, filters,
  favourites, daily stability, AI quota incl. race + refund, Telegram bot
  against a **fake Bot API**; AI against a **fake bridge** on a temp
  socket). Integration suites skip if the test DB is down.
- `npm run test:live` (backend) — real TheMealDB + 3 real recipe sites.
  Run before touching scrapers; failures mean a site changed.
- `npm test` (frontend) — scaling/formatting.
- `node scripts/shots-ours.mjs <dir> <photo>` (frontend) — taste editor +
  own recipe with photos; writes data, dev stack only.
- `npm run shots -- <dir> [ai]` (frontend, Playwright) — logs in, walks
  every view, asserts search keeps focus / servings scale / favourites
  save, writes desktop + mobile screenshots, prints console errors.
- Second dev stack beside the live one: `backend/.env` with
  `PORT=6111` + a `homehold_dev` DB in the test container, and
  `VITE_API_TARGET=http://localhost:6111 npx vite --port 5174`
  (vite's default proxy target 6101 **is the live backend on the VPS**).

### Prisma: `db push`, not migrations (deliberate, for now)

The Docker entrypoint (`backend/Dockerfile` CMD) runs `npx prisma db push`
on every start — directly syncs the DB schema to `schema.prisma`, no
migration history table, no committed SQL migration files. This is
Prisma's own recommended approach for early prototyping. **Move to real
`prisma migrate` once this holds actual user data that must survive a
schema change without risk of `db push` prompting for
`--accept-data-loss`.**

### Local `.env` gotcha (bit us once, worth remembering)

`backend/.env`'s `DATABASE_URL` password must match root `.env`'s
`POSTGRES_PASSWORD` **exactly**. Postgres only applies
`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` from env vars on the
*first* start against an empty volume — after that, changing either `.env`
file alone just makes the backend's credentials stop matching what's
actually in Postgres, with an opaque `P1000: Authentication failed` error.
If you need to actually rotate the password later, see "if i will change
them, database will break?" reasoning: either `ALTER ROLE ... WITH
PASSWORD` inside Postgres and update `.env` to match, or (only if there's
no real data yet) `docker compose down -v` to wipe and reinit clean.

## Iso Maps ("/maps") — MVP (2026-12-22)

Personal isometric map builder for tabletop sessions. Spec:
`docs/superpowers/specs/2026-12-22-iso-maps-design.md`, plan:
`docs/superpowers/plans/2026-12-22-iso-maps-mvp.md`.

- **Access**: permission `maps` (admins implicitly). Landing card + nav
  link only for users who have it; Access panel has an "Iso Maps" box.
- **Backend** `backend/src/apps/isomap/isomap.router.ts`, model `IsoMap`
  (ownerId, name, data Json). `/isomap` list/get/create/update/duplicate/
  delete; other users' maps are 404. `data` must have a `cells` array and be
  ≤ 3 MB; 200 maps per user. `/isomap` has its own 4 MB JSON parser,
  mounted before the global 100 KB one.
- **Frontend** lazy chunk `pages/maps.ts` + `src/maps/`:
  `geometry.ts` (2:1 iso, cell 64×32, level 32 px; anchor = bottom vertex of
  the floor diamond), `model.ts` (pure MapData ops + snapshot History),
  `draw.ts` (Pen drawing kit + shared patterns), `tiles.ts` (catalogue),
  `render.ts` (map → svg), `pdf.ts` (jspdf + svg2pdf, lazy).
- **Tile contract**: only `var(--ink)`, `var(--shade)`, `var(--paper)`,
  `none` or the shared `url(#iso-…)` patterns; no opacity/style/images.
  `tiles.test.ts` enforces it. Export inlines the colours (svg2pdf can't read
  CSS vars).
- **Slots**: floor, wallN, wallW, object, ceiling. Walls live on a cell's
  back edges; the editor picks the edge nearest the pointer (front edges go
  to the neighbour cell). Walls are 64 px (2 levels = one storey) and ignore
  rotation except mirroring. Terrain blocks (hill, cliff) draw down to the
  level below.
- **Editor rendering**: each tile kind goes once into `<defs>` and cells
  `<use>` it (a full 48×48 map is ~160 KB of SVG); export inlines the tiles.
  Composed props are depth-sorted by `Pen` so all four rotations draw right.
  Autosave goes through `src/maps/saver.ts` (debounce, one request at a
  time, backoff on errors, `flush()` before leaving the editor).
- **Placing** goes through `src/maps/place.ts` `placeTile()`: walls on the
  chosen edge, high or `low: true` (cut at 16 px by a clipPath with a hatched
  cap, so you see past it); multi-cell tiles (`parts`, e.g. `st-car`) place
  all their halves or nothing. Halves are `hidden` from the picker; the pipette
  on a half selects the whole object.
- **Colours**: the sheet (editor and PDF page) is always white; `colors.paper`
  ("Фон тайлів") only paints the tiles' light faces.
- **Slopes** (`nat-slope*`, `nat-steps`) sit at the upper level and fall one
  level. Tiles with `sides: true` get an open-sides mask as `svg(rot, slot,
  open)` and draw a side only where no floor continues next to it.
- **Tile modules**: `src/maps/tiles.ts` (base set, drawn by hand) plus
  `src/maps/tiles/{home,industrial,nature,street}.ts` (drawn by Opus 5.6
  through the same Pen kit, 2026-12-22). Shared types, `T()`, `wall()` and
  `crateInto()` live in `src/maps/tile-kit.ts`. Themes and their groups are
  derived from the catalogue (group order = first tile). The street car is two
  tiles (`st-car-rear` + `st-car-front`) placed next to each other with the
  same rotation.
- **Floor bases** (`view.base`: none / thin 8 px / tall 32 px, two exclusive
  toggles in the editor): side walls under floor tiles, drawn only on open
  +u/+v edges (no floor next to it on the same level). Tiles with
  `solid: true` (hill, cliff) keep their own sides; `baseTex` picks the side
  texture.
- Not yet: Opus-drawn detailed tiles, room generator (spec stages 2–3),
  cutaway-walls toggle, PDF title line, a map `version` (two open tabs of the
  same map overwrite each other), faster repaint for very large maps.

## Shared Database — Open Decision

The Postgres instance (`homehold-db`) is meant to be **shared by every pet
project**, not just Homehold itself. Only a `User` table exists right now.
**Before onboarding a second pet project**, decide and document here:
- Table-prefix convention (e.g. `projectname_table`) in one shared `public`
  schema, vs.
- One Postgres schema (namespace) per project, referencing `users` via a
  cross-schema foreign key or just by shared `user_id`

Do not add project-specific tables to `schema.prisma` until this is decided.

## Foundry VTT — hosted alongside (2026-12-01)

Foundry Virtual Tabletop runs on the same VPS at
`https://foundry.homehold.website`, linked from the landing page's project
grid (`pages/landing.ts`, icon `assets/images/logo/foundry-logo.svg`). It
is **not part of this repo** — it lives only on the VPS:

- `/root/foundry/docker-compose.yml` — `felddy/foundryvtt:release` image,
  container `foundry`, `127.0.0.1:6200` -> container `30000`, data in the
  `foundry_foundry-data` named volume (`/data`: worlds, modules, config)
- `/root/foundry/.env` (chmod 600) — `FOUNDRY_LICENSE_KEY`. The installed
  zip is cached in the volume (`CONTAINER_CACHE=/data/container_cache`), so
  restarts don't re-download. **To upgrade**, add a fresh timed
  `FOUNDRY_RELEASE_URL=` (foundryvtt.com -> Purchased Licenses ->
  Linux/NodeJS, valid 5 min) or `FOUNDRY_USERNAME`/`FOUNDRY_PASSWORD`, then
  `docker compose up -d`; remove the one-time URL afterwards.
- `/etc/nginx/sites-available/foundry.conf` — proxies to `:6200` with
  websocket upgrade headers (Foundry requires them), `client_max_body_size
  300M` for asset uploads; Let's Encrypt cert via certbot (expires
  2027-03-01, auto-renew). Cloudflare record is DNS-only (grey cloud).
- Installed version at setup: 14 build 371.
- Growth limits: container logs capped (`json-file`, 3 × 10 MB),
  `CONTAINER_CACHE_SIZE=1` (only the current release zip is kept in cache).

### Foundry backups (nightly, 04:30 Europe/Berlin)

`/etc/cron.d/foundry-backup` -> `/root/foundry/backup.sh`, log at
`/var/log/foundry-backup.log` (logrotate: monthly, 2 kept).
- Archives `Config/` + `Data/` (worlds, systems, modules, assets) to
  `/root/foundry/backups/foundry-YYYY-MM-DD_HHMM.tar.zst`; skips `Logs/` and
  `container_cache/`.
- **Stops the `foundry` container while archiving** (worlds are LevelDB —
  live copies can be corrupt), then restarts it. Games running at 04:30
  get kicked for the duration.
- Hard caps: **max 2 archives, max 20 GiB total** (oldest pruned first; the
  newest is always kept). A single archive that would exceed 20 GiB is cut
  off mid-write and the run fails, so it can't fill the disk. Refuses to
  start with < 25 GiB free disk.
- Telegram on success/failure, using `TELEGRAM_TOKEN`/`TELEGRAM_CHANNEL_ID`
  from `/root/foundry/backup.env` (chmod 600) — same bot/channel as the
  GitHub deploy notifications, but those are GitHub secrets, so the values
  had to be copied onto the VPS separately.
- Restore: `docker stop foundry`, then
  `zstd -dc <archive> | tar -x -C /var/lib/docker/volumes/foundry_foundry-data/_data`,
  `docker start foundry`.

### VPS swap

4 GB `/swapfile` (in `/etc/fstab`), `vm.swappiness=10`
(`/etc/sysctl.d/99-swap.conf`) — added 2026-12-01 as an OOM safety net
(server had no swap; eneri-ssr + n8n + Foundry + Docker builds during a
deploy could otherwise trigger the OOM killer).

## Deploy

Mirrors the `eneri` / `eneri-be` deploy pattern used on the same VPS: those
two keep `main` untouched and deploy off a separate branch
(`develop`/`development`) — homehold follows the same split, deploying off
**`dev`**, not `main`.

- Self-hosted GitHub Actions runner (registered on the VPS as
  `/root/actions-runner-homehold`, systemd service
  `actions.runner.lehenshtein-homehold.homehold.service`) runs
  `docker compose up -d --build` for all three services on push to `dev`
  (see `.github/workflows/main.yml`)
- Health check against `/ping` (backend, port 6101) and `/` (frontend,
  port 6100)
- Rollback via `pre-deploy-*` git tags
- **The `dev` branch doesn't exist yet** — create/push it to trigger the
  first automated deploy; until then use the manual steps below

**Manual deploy**, on the VPS:
```bash
cd /root/homehold/homehold
git pull
docker compose up -d --build
```
(`.env` / `backend/.env` already exist on the VPS with generated secrets —
don't overwrite them with `.env.example` again.)

### Nginx / TLS — done

Both live, Let's Encrypt certs via certbot (auto-renew, expire
2026-11-17). `eneri`/`dreich`/`salt-ash`/`n8n` nginx configs were not
touched by either.
- `/etc/nginx/sites-available/homehold.conf` -> `homehold.website` ->
  `127.0.0.1:6100` (frontend; handles `/api/*` internally, see above)
- `/etc/nginx/sites-available/api.homehold.conf` -> `api.homehold.website`
  -> `127.0.0.1:6101` (backend directly — not used by homehold's own
  frontend, only for external consumers: other services, direct `curl`,
  a future mobile client, etc.)

Note: as of this writing the VPS is still running whatever backend/frontend
code was last pushed to `dev` — the notes feature only goes live there once
this is committed/pushed and the runner deploys it.

## Roadmap

- [x] Phase 0: scaffold, static landing page, backend health check,
      `docker compose up --build` works end-to-end locally
- [x] Phase 1: full auth — admin-bootstrapped login, change own password,
      admin creates new accounts, guest login (see "Auth — implemented")
- [x] Notes feature (not originally in this roadmap, built 2026-08-19): see
      "Notes feature — implemented" above
- [x] Recipes / Kitchen (2026-12-17): see "Recipes feature" above
- [x] Kitchen AI chat (2026-12-18): see "Kitchen AI chat" above
- [ ] Phase 2: landing page wired to backend (project registry table
      instead of the hardcoded array in `pages/landing.ts`),
      account/profile page
- [ ] Phase 3+: onboard first real *external* pet project (Notes doesn't
      count — it's part of homehold itself, see its section above),
      resolve the shared-DB schema/prefix convention below

## Local Development

Two modes — pick based on what you're doing:

**Hot-reload dev** (day-to-day feature work — Vite HMR + `nodemon`
auto-restart, no image rebuilds). One-time setup, then `npm run dev` every
time:
```bash
npm run install:all
cp .env.example .env
cp backend/.env.development.example backend/.env   # NOTE: not .env.example — see below

npm run dev   # localhost:5173 (frontend) + localhost:6101 (backend), color-coded logs
```
The root `package.json`'s `dev` script (via `concurrently`) does 3 things:
`docker compose up -d homehold-db` (Postgres, published on host port
`5433` for this purpose), then runs `backend`'s and `frontend`'s own `dev`
scripts together. Backend's `dev` script chains `prisma db push` (syncs
schema) → idempotent admin seed → `nodemon`. Run just one side with
`npm run dev:backend` / `npm run dev:frontend` (still needs
`npm run dev:db` running first).

`backend/.env.development.example` differs from `backend/.env.example`
only in `DATABASE_URL`'s host: `localhost:5433` (what `docker-compose.yml`
publishes `homehold-db` on) instead of `homehold-db` (the Docker-network
hostname, unreachable from outside Docker). Verified this whole flow
end-to-end (`db push` synced, seed ran idempotently, nodemon restarted on
file touch, Vite proxy reached the backend) before writing it down here —
also hit and fixed an orphaned-process gotcha along the way: killing the
top-level `npm run dev` PID doesn't kill the `nodemon`/`vite` children it
spawned via `concurrently`; use `pkill -f "nodemon|vite|concurrently"` (or
just close the terminal) to actually free the ports.

**Full Docker stack** (matches prod exactly — use this to sanity-check
before pushing, not for iterating):
```bash
cp .env.example .env && cp backend/.env.example backend/.env
docker compose up -d --build
```
