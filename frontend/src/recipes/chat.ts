import { apiFetch } from '../api';
import { escapeHtml } from '../dom-utils';

// Kitchen AI chat: a floating button + side panel, mounted in its own root
// outside #app so page re-renders never touch it (or the text being typed).
// Only shown to accounts with the 'kitchen-ai' permission; the backend
// enforces the same rule on every /chat call. A turn runs on the server
// (tool loop, see backend apps/recipe/chat/engine.ts); we poll the thread
// while the assistant message is pending.

interface ChatAction {
  kind: 'read' | 'saved' | 'updated' | 'noted' | 'deleted' | 'favorite' | 'unfavorite' | 'dislike' | 'undislike';
  recipeId?: string;
  title?: string;
  url?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'done' | 'pending' | 'failed';
  progress: string | null;
  actions: ChatAction[];
}

interface Quota { used: number; limit: number; left: number }

const chatApi = {
  threads: () => apiFetch<{ threads: Array<{ id: string; title: string }>; quota: Quota }>('/chat/threads'),
  create: () => apiFetch<{ id: string; title: string }>('/chat/threads', { method: 'POST' }),
  get: (id: string) => apiFetch<{ thread: { id: string; title: string }; messages: ChatMessage[]; quota: Quota }>(`/chat/threads/${encodeURIComponent(id)}`),
  send: (id: string, text: string, recipeId: string | null) =>
    apiFetch<{ user: ChatMessage; assistant: ChatMessage; quota: Quota }>(`/chat/threads/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, recipeId }),
    }),
};

export interface ChatHost {
  /** id + title of the recipe open on screen, if any */
  currentRecipe: () => { id: string; title: string } | null;
  navigate: (href: string) => void;
  /** a chat action changed this recipe (or the lists) */
  changed: (recipeId: string | null) => void;
}

const THREAD_KEY = 'homehold.kitchen.chat.thread';

const chat = {
  host: null as ChatHost | null,
  open: false,
  threadId: null as string | null,
  messages: [] as ChatMessage[],
  quota: null as Quota | null,
  error: null as string | null,
  aboutRecipe: true,
  sending: false,
  poll: 0 as number | ReturnType<typeof setTimeout>,
  seenActions: new Set<string>(),
};

const ACTION_LABEL: Record<ChatAction['kind'], string> = {
  read: 'Read',
  saved: 'Added',
  updated: 'Updated',
  noted: 'Kitchen note on',
  deleted: 'Deleted',
  favorite: 'Saved to favourites',
  unfavorite: 'Removed from favourites',
  dislike: 'Marked not for us',
  undislike: 'Unmarked',
};

/** Escape, then turn /recipes?r=<id> and http(s) links into links. */
export function formatChatText(text: string): string {
  const safe = escapeHtml(text);
  return safe
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)"'])/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\//, '').slice(0, 48)}${u.length > 56 ? '…' : ''}</a>`)
    .replace(/(^|[\s(])(\/recipes\?r=[0-9a-f-]{36})/g, (_m, pre, href) => `${pre}<a href="${href}" data-chat-nav>open recipe</a>`)
    .replace(/\n/g, '<br>');
}

function actionHtml(a: ChatAction): string {
  const label = ACTION_LABEL[a.kind] ?? a.kind;
  const title = escapeHtml(a.title ?? (a.url ? new URL(a.url).hostname : ''));
  if (a.recipeId && a.kind !== 'deleted') return `<a class="k-chat-action" href="/recipes?r=${escapeHtml(a.recipeId)}" data-chat-nav><span>${label}</span> ${title} →</a>`;
  if (a.url) return `<a class="k-chat-action muted" href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer"><span>${label}</span> ${title}</a>`;
  return `<div class="k-chat-action muted"><span>${label}</span> ${title}</div>`;
}

function messageHtml(m: ChatMessage): string {
  if (m.role === 'user') return `<div class="k-chat-msg user">${formatChatText(m.content)}</div>`;
  const actions = (m.actions ?? []).map(actionHtml).join('');
  if (m.status === 'pending') {
    return `<div class="k-chat-msg bot pending">${actions ? `<div class="k-chat-actions">${actions}</div>` : ''}<span class="k-chat-progress">${escapeHtml(m.progress || 'Thinking…')}</span><span class="k-chat-dots"><i></i><i></i><i></i></span></div>`;
  }
  return `<div class="k-chat-msg bot${m.status === 'failed' ? ' failed' : ''}">${formatChatText(m.content)}${actions ? `<div class="k-chat-actions">${actions}</div>` : ''}</div>`;
}

function busy(): boolean {
  return chat.sending || chat.messages.some((m) => m.status === 'pending');
}

function paintMessages(): void {
  const list = document.getElementById('k-chat-list');
  if (!list) return;
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  list.innerHTML = chat.messages.length
    ? chat.messages.map(messageHtml).join('')
    : `<div class="k-chat-empty">
        <p>Ask me anything about cooking, or send a link to a recipe and I'll add it to the kitchen, in English.</p>
        <button type="button" data-chat-suggest="Check this recipe: are the proportions right?">Check this recipe</button>
        <button type="button" data-chat-suggest="What can I cook tonight in 30 minutes?">Something quick tonight</button>
      </div>`;
  if (atBottom || busy()) list.scrollTop = list.scrollHeight;
  const err = document.getElementById('k-chat-error');
  if (err) err.textContent = chat.error ?? '';
  const meta = document.getElementById('k-chat-quota');
  if (meta) meta.textContent = chat.quota ? `${chat.quota.left} left today` : '';
  const send = document.getElementById('k-chat-send') as HTMLButtonElement | null;
  if (send) send.disabled = busy() || chat.quota?.left === 0;
  paintAbout();
}

function paintAbout(): void {
  const el = document.getElementById('k-chat-about');
  if (!el) return;
  const r = chat.host?.currentRecipe();
  el.hidden = !r;
  if (r) el.innerHTML = `<label><input type="checkbox" id="k-chat-about-on" ${chat.aboutRecipe ? 'checked' : ''} /> About “${escapeHtml(r.title)}”</label>`;
}

function shellHtml(): string {
  return `
    <button type="button" class="k-chat-fab${chat.open ? ' hidden' : ''}" id="k-chat-fab" aria-label="Open kitchen chat">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/></svg>
      <span>Ask the kitchen</span>
    </button>
    <aside class="k-chat${chat.open ? ' open' : ''}" id="k-chat" aria-label="Kitchen chat" ${chat.open ? '' : 'hidden'}>
      <header class="k-chat-head">
        <strong>Kitchen <em>AI</em></strong>
        <span class="k-chat-quota" id="k-chat-quota"></span>
        <button type="button" class="k-link" id="k-chat-new">New chat</button>
        <button type="button" class="k-chat-close" id="k-chat-close" aria-label="Close">×</button>
      </header>
      <div class="k-chat-list" id="k-chat-list" aria-live="polite"></div>
      <form class="k-chat-form" id="k-chat-form">
        <div class="k-chat-about" id="k-chat-about" hidden></div>
        <p class="k-chat-error" id="k-chat-error" role="alert"></p>
        <div class="k-chat-compose">
          <textarea id="k-chat-input" rows="2" maxlength="6000" placeholder="Paste a recipe link, or ask…"></textarea>
          <button type="submit" class="k-button small" id="k-chat-send">Send</button>
        </div>
      </form>
    </aside>`;
}

function setOpen(open: boolean): void {
  chat.open = open;
  document.getElementById('k-chat-fab')?.classList.toggle('hidden', open);
  const panel = document.getElementById('k-chat');
  if (panel) {
    panel.hidden = !open;
    panel.classList.toggle('open', open);
  }
  document.body.classList.toggle('k-chat-open', open);
  if (open) {
    void ensureThread().then(() => (document.getElementById('k-chat-input') as HTMLTextAreaElement | null)?.focus());
  }
}

async function load(id: string): Promise<void> {
  const t = await chatApi.get(id);
  chat.threadId = t.thread.id;
  chat.quota = t.quota;
  // Tell the page about actions it hasn't seen (to refresh the open recipe).
  const fresh = !chat.messages.length;
  chat.messages = t.messages;
  for (const m of t.messages) for (const [i, a] of (m.actions ?? []).entries()) {
    const key = `${m.id}:${i}`;
    if (chat.seenActions.has(key)) continue;
    chat.seenActions.add(key);
    if (!fresh && a.kind !== 'read') chat.host?.changed(a.recipeId ?? null);
  }
  paintMessages();
  schedulePoll();
}

async function ensureThread(): Promise<void> {
  if (chat.threadId) return;
  try {
    const saved = localStorage.getItem(THREAD_KEY);
    if (saved) {
      try {
        await load(saved);
        return;
      } catch {
        localStorage.removeItem(THREAD_KEY);
      }
    }
    const { threads, quota } = await chatApi.threads();
    chat.quota = quota;
    if (threads[0]) await load(threads[0].id);
    else paintMessages();
    if (chat.threadId) localStorage.setItem(THREAD_KEY, chat.threadId);
  } catch (e) {
    chat.error = e instanceof Error ? e.message : 'Chat is unavailable';
    paintMessages();
  }
}

function schedulePoll(): void {
  clearTimeout(chat.poll as ReturnType<typeof setTimeout>);
  if (!chat.messages.some((m) => m.status === 'pending') || !chat.threadId) return;
  chat.poll = setTimeout(() => {
    if (chat.threadId) void load(chat.threadId).catch(() => schedulePoll());
  }, 1500);
}

async function send(text: string): Promise<void> {
  if (!text.trim() || busy()) return;
  chat.error = null;
  chat.sending = true;
  paintMessages();
  try {
    if (!chat.threadId) {
      const t = await chatApi.create();
      chat.threadId = t.id;
      localStorage.setItem(THREAD_KEY, t.id);
    }
    const r = chat.host?.currentRecipe();
    const res = await chatApi.send(chat.threadId, text.trim(), r && chat.aboutRecipe ? r.id : null);
    chat.messages.push(res.user, res.assistant);
    chat.quota = res.quota;
    const input = document.getElementById('k-chat-input') as HTMLTextAreaElement | null;
    if (input) input.value = '';
  } catch (e) {
    chat.error = e instanceof Error ? e.message : 'Could not send';
  } finally {
    chat.sending = false;
    paintMessages();
    schedulePoll();
  }
}

function wire(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#k-chat-fab')) return setOpen(true);
    if (t.closest('#k-chat-close')) return setOpen(false);
    if (t.closest('#k-chat-new')) {
      chat.threadId = null;
      chat.messages = [];
      chat.error = null;
      localStorage.removeItem(THREAD_KEY);
      paintMessages();
      (document.getElementById('k-chat-input') as HTMLTextAreaElement | null)?.focus();
      return;
    }
    const suggest = t.closest<HTMLElement>('[data-chat-suggest]');
    if (suggest) return void send(suggest.dataset.chatSuggest!);
    const nav = t.closest<HTMLAnchorElement>('a[data-chat-nav]');
    if (nav && !(e as MouseEvent).metaKey && !(e as MouseEvent).ctrlKey) {
      e.preventDefault();
      chat.host?.navigate(nav.getAttribute('href')!);
      if (window.matchMedia('(max-width: 720px)').matches) setOpen(false);
    }
  });
  root.addEventListener('change', (e) => {
    if ((e.target as HTMLElement).id === 'k-chat-about-on') chat.aboutRecipe = (e.target as HTMLInputElement).checked;
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    void send((document.getElementById('k-chat-input') as HTMLTextAreaElement).value);
  });
  root.addEventListener('keydown', (e) => {
    const k = e as KeyboardEvent;
    if ((k.target as HTMLElement).id === 'k-chat-input' && k.key === 'Enter' && !k.shiftKey && !k.isComposing) {
      k.preventDefault();
      void send((k.target as HTMLTextAreaElement).value);
    }
    if (k.key === 'Escape' && chat.open) setOpen(false);
  });
}

/** Mount once, for users with the 'kitchen-ai' permission. */
export function mountChat(host: ChatHost): void {
  if (document.getElementById('k-chat-root')) return;
  chat.host = host;
  const root = document.createElement('div');
  root.id = 'k-chat-root';
  root.innerHTML = shellHtml();
  document.body.appendChild(root);
  wire(root);
  paintMessages();
}

/** Signed out: remove the panel and forget the conversation on this device. */
export function unmountChat(): void {
  clearTimeout(chat.poll as ReturnType<typeof setTimeout>);
  document.getElementById('k-chat-root')?.remove();
  document.body.classList.remove('k-chat-open');
  localStorage.removeItem(THREAD_KEY);
  Object.assign(chat, { host: null, open: false, threadId: null, messages: [], quota: null, error: null, sending: false });
  chat.seenActions.clear();
}

/** The page re-rendered; `navigated` = another page/recipe was opened. */
export function chatPageChanged(navigated = false): void {
  if (navigated) chat.aboutRecipe = true;
  paintAbout();
}
