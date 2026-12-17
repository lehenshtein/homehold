import { escapeHtml, setHtml } from '../dom-utils';
import { recipesApi, type OwnRecipeInput, type RecipeDetail } from './api';
import { resizeImage } from './image';

// "Our recipes" editor: the household's own dishes, with photos. Same
// focus rule as the rest of the page: nothing re-renders the form while
// typing — photo add/remove repaints only #k-photos, category chips just
// toggle their class, and all text is read from the <form> on submit.

export const MAX_PHOTOS = 6;

export const CATEGORY_LABELS: Record<string, string> = {
  breakfast: 'Breakfast', soup: 'Soups', salad: 'Salads', starter: 'Starters', meat: 'Meat', poultry: 'Poultry',
  fish: 'Fish & seafood', vegetarian: 'Vegetarian', vegan: 'Vegan', pasta: 'Pasta & noodles', side: 'Sides',
  baking: 'Baking', dessert: 'Desserts',
};

export interface EditorState {
  id: string | null; // null = new recipe
  initial: RecipeDetail | null;
  photos: string[];
  categories: string[];
  uploading: number;
  saving: boolean;
  error: string | null;
}

export function newEditor(initial: RecipeDetail | null = null): EditorState {
  return {
    id: initial?.id ?? null,
    initial,
    photos: initial?.photos?.length ? [...initial.photos] : initial?.image ? [initial.image] : [],
    categories: initial ? [...initial.categories] : [],
    uploading: 0,
    saving: false,
    error: null,
  };
}

function ingredientLine(i: RecipeDetail['ingredients'][number]): string {
  const q = i.quantity === null ? '' : `${+i.quantity.toFixed(3)}${i.quantityMax ? `-${+i.quantityMax.toFixed(3)}` : ''}`;
  return [q, i.unit ?? '', i.name, i.note ? `(${i.note})` : ''].filter(Boolean).join(' ');
}

export function renderPhotos(ed: EditorState): string {
  const thumbs = ed.photos
    .map(
      (url, i) => `
      <figure class="k-thumb${i === 0 ? ' cover' : ''}">
        <img src="${escapeHtml(url)}" alt="" />
        <figcaption>
          ${i === 0 ? '<span>Cover</span>' : `<button type="button" class="k-link" data-photo-cover="${i}">Make cover</button>`}
          <button type="button" class="k-link" data-photo-remove="${i}" aria-label="Remove photo">Remove</button>
        </figcaption>
      </figure>`,
    )
    .join('');
  const pending = Array.from({ length: ed.uploading }, () => '<figure class="k-thumb pending"><span>Uploading…</span></figure>').join('');
  const canAdd = ed.photos.length + ed.uploading < MAX_PHOTOS;
  return `
    <div class="k-thumbs">
      ${thumbs}${pending}
      ${canAdd ? `<label class="k-thumb add"><input type="file" id="k-photo-input" accept="image/*" multiple hidden /><span>+ Add photos</span></label>` : ''}
    </div>`;
}

export function renderEditor(ed: EditorState, cuisines: string[], backHref: string): string {
  const r = ed.initial;
  const val = (v: unknown) => escapeHtml(v === null || v === undefined ? '' : String(v));
  return `
    <section class="k-hero compact">
      <p class="k-eyebrow">${ed.id ? 'Edit' : 'Add'} one of ours</p>
      <h1>${ed.id ? escapeHtml(r?.title ?? '') : 'A recipe we love'}</h1>
    </section>
    <form id="k-own-form" class="k-editor" novalidate>
      <div class="k-field">
        <label>Photos <small>First one is the cover. Up to ${MAX_PHOTOS}.</small></label>
        <div id="k-photos">${renderPhotos(ed)}</div>
      </div>
      <div class="k-field">
        <label for="k-own-title">Name</label>
        <input id="k-own-title" name="title" required maxlength="120" value="${val(r?.title)}" placeholder="Grandma’s borscht" />
      </div>
      <div class="k-field-row">
        <div class="k-field">
          <label for="k-own-cuisine">Cuisine</label>
          <input id="k-own-cuisine" name="cuisine" list="k-cuisines" value="${val(r?.cuisine)}" placeholder="Ukrainian" />
          <datalist id="k-cuisines">${cuisines.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}</datalist>
        </div>
        <div class="k-field small"><label for="k-own-servings">Serves</label><input id="k-own-servings" name="servings" type="number" min="1" max="24" inputmode="numeric" value="${val(r?.servings ?? 4)}" /></div>
        <div class="k-field small"><label for="k-own-prep">Prep, min</label><input id="k-own-prep" name="prepMinutes" type="number" min="0" inputmode="numeric" value="${val(r?.prepMinutes)}" /></div>
        <div class="k-field small"><label for="k-own-cook">Cook, min</label><input id="k-own-cook" name="cookMinutes" type="number" min="0" inputmode="numeric" value="${val(r?.cookMinutes)}" /></div>
      </div>
      <div class="k-field-row">
        <div class="k-field">
          <label for="k-own-difficulty">Effort</label>
          <select id="k-own-difficulty" name="difficulty" class="k-select">
            ${[['', 'Work it out'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Challenging']]
              .map(([v, l]) => `<option value="${v}"${(r?.difficulty ?? '') === v && ed.id ? ' selected' : ''}>${l}</option>`)
              .join('')}
          </select>
        </div>
        <div class="k-field small"><label for="k-own-kcal">kcal / serving</label><input id="k-own-kcal" name="calories" type="number" min="0" inputmode="numeric" value="${val(r?.calories)}" placeholder="auto" /></div>
      </div>
      <div class="k-field">
        <label>Type</label>
        <div class="k-chips">${Object.entries(CATEGORY_LABELS)
          .map(([v, l]) => `<button type="button" class="k-chip${ed.categories.includes(v) ? ' on' : ''}" data-own-cat="${v}" aria-pressed="${ed.categories.includes(v)}">${l}</button>`)
          .join('')}</div>
      </div>
      <div class="k-field">
        <label for="k-own-ingredients">Ingredients <small>One per line, e.g. “2 tbsp sour cream” — amounts get scaled by servings.</small></label>
        <textarea id="k-own-ingredients" name="ingredients" rows="9" placeholder="3 beetroots&#10;1/2 head cabbage&#10;2 tbsp tomato paste&#10;Fresh dill">${escapeHtml(r ? r.ingredients.map(ingredientLine).join('\n') : '')}</textarea>
      </div>
      <div class="k-field">
        <label for="k-own-steps">Method <small>One step per line.</small></label>
        <textarea id="k-own-steps" name="steps" rows="9" placeholder="Simmer the beetroot for 40 minutes.&#10;Add the cabbage…">${escapeHtml(r ? r.steps.join('\n') : '')}</textarea>
      </div>
      <div class="k-field">
        <label for="k-own-link">Link <small>Optional — where it came from.</small></label>
        <input id="k-own-link" name="sourceUrl" type="url" value="${val(r?.sourceUrl)}" placeholder="https://" />
      </div>
      <p class="k-fineprint">Empty time and calories are filled in overnight by the AI kitchen.</p>
      <div id="k-own-error">${ed.error ? `<p class="k-error">${escapeHtml(ed.error)}</p>` : ''}</div>
      <div class="k-editor-actions">
        <a class="k-link" href="${backHref}" data-editor-cancel>Cancel</a>
        ${ed.id ? '<button type="button" class="k-link danger" id="k-own-delete">Delete recipe</button>' : ''}
        <button type="submit" class="k-button" id="k-own-save">${ed.id ? 'Save changes' : 'Save recipe'}</button>
      </div>
    </form>`;
}

export interface EditorHost {
  editor: () => EditorState | null;
  done: (id: string | null) => void; // navigate after save (id) or delete (null)
}

function repaintPhotos(ed: EditorState, host: EditorHost): void {
  setHtml('k-photos', renderPhotos(ed));
  wirePhotos(host);
}

function showError(ed: EditorState, msg: string | null): void {
  ed.error = msg;
  setHtml('k-own-error', msg ? `<p class="k-error">${escapeHtml(msg)}</p>` : '');
}

function wirePhotos(host: EditorHost): void {
  const ed = host.editor();
  if (!ed) return;
  document.getElementById('k-photo-input')?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])].slice(0, MAX_PHOTOS - ed.photos.length - ed.uploading);
    input.value = '';
    if (!files.length) return;
    ed.uploading += files.length;
    showError(ed, null);
    repaintPhotos(ed, host);
    for (const file of files) {
      void (async () => {
        try {
          const url = await recipesApi.upload(await resizeImage(file));
          ed.photos.push(url);
        } catch (err) {
          showError(ed, err instanceof Error ? err.message : 'Upload failed');
        } finally {
          ed.uploading--;
          if (host.editor() === ed) repaintPhotos(ed, host);
        }
      })();
    }
  });
  document.querySelectorAll<HTMLButtonElement>('[data-photo-remove]').forEach((b) =>
    b.addEventListener('click', () => {
      ed.photos.splice(Number(b.dataset.photoRemove), 1);
      repaintPhotos(ed, host);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-photo-cover]').forEach((b) =>
    b.addEventListener('click', () => {
      const [p] = ed.photos.splice(Number(b.dataset.photoCover), 1);
      ed.photos.unshift(p);
      repaintPhotos(ed, host);
    }),
  );
}

export function wireEditor(host: EditorHost): void {
  const ed = host.editor();
  if (!ed) return;
  wirePhotos(host);

  document.querySelectorAll<HTMLButtonElement>('[data-own-cat]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.ownCat!;
      ed.categories = ed.categories.includes(v) ? ed.categories.filter((c) => c !== v) : [...ed.categories, v];
      b.classList.toggle('on', ed.categories.includes(v));
      b.setAttribute('aria-pressed', String(ed.categories.includes(v)));
    }),
  );

  document.getElementById('k-own-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (ed.saving) return;
    if (ed.uploading) return showError(ed, 'Wait for the photos to finish uploading');
    // Read everything now, synchronously (see dom-utils onFormSubmit note).
    const fd = new FormData(e.target as HTMLFormElement);
    const get = (k: string) => String(fd.get(k) ?? '');
    const input: OwnRecipeInput = {
      title: get('title'), cuisine: get('cuisine'), categories: ed.categories, servings: get('servings'),
      prepMinutes: get('prepMinutes'), cookMinutes: get('cookMinutes'), difficulty: get('difficulty'),
      calories: get('calories'), ingredients: get('ingredients'), steps: get('steps'), sourceUrl: get('sourceUrl'),
      photos: ed.photos,
    };
    ed.saving = true;
    const save = document.getElementById('k-own-save') as HTMLButtonElement | null;
    if (save) save.disabled = true;
    void (async () => {
      try {
        const { id } = ed.id ? await recipesApi.updateOwn(ed.id, input) : await recipesApi.createOwn(input);
        host.done(id);
      } catch (err) {
        showError(ed, err instanceof Error ? err.message : 'Could not save');
        if (save) save.disabled = false;
      } finally {
        ed.saving = false;
      }
    })();
  });

  document.getElementById('k-own-delete')?.addEventListener('click', () => {
    if (!ed.id || !confirm('Delete this recipe and its photos?')) return;
    void recipesApi
      .deleteOwn(ed.id)
      .then(() => host.done(null))
      .catch((err) => showError(ed, err instanceof Error ? err.message : 'Could not delete'));
  });
}
