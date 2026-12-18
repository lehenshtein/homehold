import express, { Response } from 'express';
import { randomBytes, randomUUID } from 'crypto';
import prisma from '../../library/prisma';
import { AuthRequest, hasPermission, requirePermission } from '../../middleware/Authentication';
import { parseIngredientLine } from './lib/ingredients';
import { formatItemAmount, mergeIngredients } from './lib/shopping';
import { escapeTg } from './lib/telegram-format';
import { Ingredient } from './lib/types';
import { siteUrl, tg } from './telegram';

// /shopping — Kitchen shopping lists ("menu" of recipes × servings → one
// merged list of products). Behind 'recipes'. A list is visible to its
// creator; lists made by a 'kitchen-ai' account are shared with the other
// 'kitchen-ai' accounts (the household). Merging is a plain script
// (lib/shopping.ts), no AI.

const router = express.Router();
router.use(requirePermission('recipes'));

const MAX_LISTS = 50;
const MAX_RECIPES = 30;
const MAX_ITEMS = 300;

function household(req: AuthRequest): boolean {
  return hasPermission(req.user!, 'kitchen-ai');
}

function visible(req: AuthRequest) {
  return household(req) ? { OR: [{ userId: req.user!.id }, { household: true }] } : { userId: req.user!.id };
}

async function findList(req: AuthRequest, id: string) {
  return prisma.shoppingList.findFirst({ where: { id, ...visible(req) } });
}

async function full(id: string) {
  const list = await prisma.shoppingList.findUniqueOrThrow({
    where: { id },
    include: {
      user: { select: { username: true } },
      recipes: { orderBy: { createdAt: 'asc' }, include: { recipe: { select: { id: true, title: true, image: true, servings: true } } } },
      items: { orderBy: { position: 'asc' } },
    },
  });
  return {
    id: list.id,
    name: list.name,
    status: list.status,
    household: list.household,
    owner: list.user.username,
    createdAt: list.createdAt,
    doneAt: list.doneAt,
    recipes: list.recipes.map((r) => ({ recipeId: r.recipeId, title: r.recipe.title, image: r.recipe.image, servings: r.servings, baseServings: r.recipe.servings })),
    items: list.items.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity, unit: i.unit, note: i.note, recipes: i.recipes, checked: i.checked, removed: i.removed, custom: i.custom })),
  };
}

/** Re-merges the list's computed items from its recipes, keeping ticks/removals by key. */
async function remerge(listId: string): Promise<void> {
  const [entries, existing] = await Promise.all([
    prisma.shoppingListRecipe.findMany({ where: { listId }, orderBy: { createdAt: 'asc' }, include: { recipe: { select: { title: true, servings: true, ingredients: true } } } }),
    prisma.shoppingItem.findMany({ where: { listId } }),
  ]);
  const merged = mergeIngredients(
    entries.map((e) => ({ title: e.recipe.title, servings: e.servings, baseServings: e.recipe.servings, ingredients: (e.recipe.ingredients as unknown as Ingredient[]) ?? [] })),
  ).slice(0, MAX_ITEMS);
  const byKey = new Map(existing.map((i) => [i.key, i]));
  const keep = new Set(merged.map((m) => m.key));
  await prisma.$transaction([
    prisma.shoppingItem.deleteMany({ where: { listId, custom: false, key: { notIn: [...keep] } } }),
    ...merged.map((m, position) => {
      const data = { name: m.name, quantity: m.quantity, unit: m.unit, note: m.note, recipes: m.recipes, position };
      return byKey.has(m.key)
        ? prisma.shoppingItem.update({ where: { id: byKey.get(m.key)!.id }, data })
        : prisma.shoppingItem.create({ data: { ...data, listId, key: m.key } });
    }),
    // custom items go after the recipe ones, in the order they were added
    ...existing.filter((i) => i.custom).map((i, n) => prisma.shoppingItem.update({ where: { id: i.id }, data: { position: merged.length + n } })),
  ]);
  await prisma.shoppingList.update({ where: { id: listId }, data: { updatedAt: new Date() } });
}

function defaultName(): string {
  return `Shopping ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: process.env.RECIPES_TZ || 'Europe/Kyiv' })}`;
}

function servingsArg(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null;
}

/** Telegram HTML, split under the 4096-char message limit. */
function formatShoppingMessages(list: Awaited<ReturnType<typeof full>>, site: string): string[] {
  const head = [
    `🛒 <b>${escapeTg(list.name)}</b>`,
    list.recipes.length ? `For: ${list.recipes.map((r) => `${escapeTg(r.title)} (${r.servings})`).join(', ')}` : '',
    '',
  ].filter((x, i) => x || i === 2);
  const lines = list.items
    .filter((i) => !i.removed)
    .map((i) => {
      const amount = formatItemAmount(i);
      const text = `${amount ? `${escapeTg(amount)} ` : ''}${escapeTg(i.name)}${i.note ? ` <i>(${escapeTg(i.note)})</i>` : ''}`;
      return i.checked ? `✅ <s>${text}</s>` : `▫️ ${text}`;
    });
  const foot = ['', `<a href="${site}/recipes?view=shopping&amp;id=${list.id}">Open the list</a>`];
  const out: string[] = [];
  let cur = head.join('\n');
  for (const line of [...(lines.length ? lines : ['(empty)']), ...foot]) {
    if (cur.length + line.length + 1 > 3900) {
      out.push(cur);
      cur = line;
    } else cur += `\n${line}`;
  }
  out.push(cur);
  return out;
}

let botName: string | null = process.env.TELEGRAM_BOT_USERNAME || null;
async function botUsername(): Promise<string | null> {
  if (botName) return botName;
  try {
    botName = (await tg<{ username: string }>('getMe', {}, 10_000)).username;
  } catch {
    return null;
  }
  return botName;
}

// ---------- Telegram link (literal paths above '/:id') ----------

router.get('/telegram', async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { telegramChatId: true, telegramLinkCode: true } });
  if (user.telegramChatId) return res.status(200).json({ linked: true });
  const code = user.telegramLinkCode ?? randomBytes(9).toString('base64url');
  if (!user.telegramLinkCode) await prisma.user.update({ where: { id: req.user!.id }, data: { telegramLinkCode: code } });
  const bot = await botUsername();
  return res.status(200).json({ linked: false, code, link: bot ? `https://t.me/${bot}?start=link-${code}` : null });
});

router.delete('/telegram', async (req: AuthRequest, res: Response) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { telegramChatId: null, telegramLinkCode: null } });
  return res.status(200).json({ linked: false });
});

// ---------- lists ----------

router.get('/', async (req: AuthRequest, res: Response) => {
  const lists = await prisma.shoppingList.findMany({
    where: visible(req),
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    include: { user: { select: { username: true } }, recipes: { include: { recipe: { select: { title: true } } } }, items: { select: { checked: true, removed: true } } },
  });
  return res.status(200).json({
    lists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      status: l.status,
      owner: l.user.username,
      createdAt: l.createdAt,
      doneAt: l.doneAt,
      recipes: l.recipes.map((r) => ({ title: r.recipe.title, servings: r.servings })),
      items: l.items.filter((i) => !i.removed).length,
      checked: l.items.filter((i) => !i.removed && i.checked).length,
    })),
  });
});

router.post('/', async (req: AuthRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : defaultName();
  if ((await prisma.shoppingList.count({ where: { userId: req.user!.id } })) >= MAX_LISTS) {
    return res.status(400).json({ message: `At most ${MAX_LISTS} lists; delete some old ones first` });
  }
  const list = await prisma.shoppingList.create({ data: { userId: req.user!.id, name, household: household(req) } });
  const recipeId = typeof req.body?.recipeId === 'string' ? req.body.recipeId : null;
  if (recipeId) {
    const recipe = await prisma.recipe.findUnique({ where: { id: recipeId }, select: { id: true, servings: true } });
    if (recipe) {
      await prisma.shoppingListRecipe.create({ data: { listId: list.id, recipeId, servings: servingsArg(req.body.servings) ?? recipe.servings ?? 4 } });
      await remerge(list.id);
    }
  }
  return res.status(201).json(await full(list.id));
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  return res.status(200).json(await full(list.id));
});

router.patch('/:id', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const data: { name?: string; status?: string; doneAt?: Date | null } = {};
  if (req.body?.name !== undefined) {
    if (typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.length > 80) return res.status(400).json({ message: 'Name: 1–80 characters' });
    data.name = req.body.name.trim();
  }
  if (req.body?.status !== undefined) {
    if (req.body.status !== 'active' && req.body.status !== 'done') return res.status(400).json({ message: "status is 'active' or 'done'" });
    data.status = req.body.status;
    data.doneAt = req.body.status === 'done' ? new Date() : null;
  }
  await prisma.shoppingList.update({ where: { id: list.id }, data });
  return res.status(200).json(await full(list.id));
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  await prisma.shoppingList.delete({ where: { id: list.id } });
  return res.status(200).json({ deleted: true });
});

// ---------- recipes on a list ----------

router.post('/:id/recipes', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const recipe = typeof req.body?.recipeId === 'string' ? await prisma.recipe.findUnique({ where: { id: req.body.recipeId }, select: { id: true, servings: true } }) : null;
  if (!recipe) return res.status(400).json({ message: 'recipeId: no such recipe' });
  const servings = req.body.servings === undefined ? recipe.servings ?? 4 : servingsArg(req.body.servings);
  if (!servings) return res.status(400).json({ message: 'servings: 1–100' });
  const existing = await prisma.shoppingListRecipe.findUnique({ where: { listId_recipeId: { listId: list.id, recipeId: recipe.id } } });
  if (!existing && (await prisma.shoppingListRecipe.count({ where: { listId: list.id } })) >= MAX_RECIPES) return res.status(400).json({ message: `At most ${MAX_RECIPES} recipes per list` });
  // adding the same recipe again adds its servings (e.g. 4 + 2 = 6)
  await prisma.shoppingListRecipe.upsert({
    where: { listId_recipeId: { listId: list.id, recipeId: recipe.id } },
    create: { listId: list.id, recipeId: recipe.id, servings },
    update: { servings: Math.min(100, (existing?.servings ?? 0) + servings) },
  });
  if (list.status === 'done') await prisma.shoppingList.update({ where: { id: list.id }, data: { status: 'active', doneAt: null } });
  await remerge(list.id);
  return res.status(200).json(await full(list.id));
});

router.patch('/:id/recipes/:recipeId', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const servings = servingsArg(req.body?.servings);
  if (!servings) return res.status(400).json({ message: 'servings: 1–100' });
  const { count } = await prisma.shoppingListRecipe.updateMany({ where: { listId: list.id, recipeId: req.params.recipeId }, data: { servings } });
  if (!count) return res.status(404).json({ message: 'That recipe is not on the list' });
  await remerge(list.id);
  return res.status(200).json(await full(list.id));
});

router.delete('/:id/recipes/:recipeId', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  await prisma.shoppingListRecipe.deleteMany({ where: { listId: list.id, recipeId: req.params.recipeId } });
  await remerge(list.id);
  return res.status(200).json(await full(list.id));
});

// ---------- items ----------

router.post('/:id/items', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 200) : '';
  if (!text) return res.status(400).json({ message: 'Write what to buy' });
  if ((await prisma.shoppingItem.count({ where: { listId: list.id } })) >= MAX_ITEMS) return res.status(400).json({ message: 'The list is full' });
  const ing = parseIngredientLine(text);
  const position = await prisma.shoppingItem.count({ where: { listId: list.id } });
  await prisma.shoppingItem.create({ data: { listId: list.id, key: `custom:${randomUUID()}`, name: ing.name || text, quantity: ing.quantity, unit: ing.unit, note: ing.note, custom: true, position } });
  return res.status(201).json(await full(list.id));
});

router.patch('/:id/items/:itemId', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const data: { checked?: boolean; removed?: boolean } = {};
  if (typeof req.body?.checked === 'boolean') data.checked = req.body.checked;
  if (typeof req.body?.removed === 'boolean') data.removed = req.body.removed;
  const { count } = await prisma.shoppingItem.updateMany({ where: { id: req.params.itemId, listId: list.id }, data });
  if (!count) return res.status(404).json({ message: 'No such item' });
  return res.status(200).json(await full(list.id));
});

/** Custom items go for good; recipe items are hidden so a re-merge doesn't bring them back. */
router.delete('/:id/items/:itemId', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const item = await prisma.shoppingItem.findFirst({ where: { id: req.params.itemId, listId: list.id } });
  if (!item) return res.status(404).json({ message: 'No such item' });
  if (item.custom) await prisma.shoppingItem.delete({ where: { id: item.id } });
  else await prisma.shoppingItem.update({ where: { id: item.id }, data: { removed: true } });
  return res.status(200).json(await full(list.id));
});

// ---------- Telegram ----------

router.post('/:id/telegram', async (req: AuthRequest, res: Response) => {
  const list = await findList(req, req.params.id);
  if (!list) return res.status(404).json({ message: 'List not found' });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { telegramChatId: true } });
  if (!user.telegramChatId) return res.status(409).json({ message: 'Connect Telegram first', needLink: true });
  try {
    for (const text of formatShoppingMessages(await full(list.id), siteUrl())) {
      await tg('sendMessage', { chat_id: user.telegramChatId, text, parse_mode: 'HTML', disable_web_page_preview: true });
    }
  } catch (err) {
    return res.status(502).json({ message: `Telegram refused: ${(err as Error).message}` });
  }
  return res.status(200).json({ sent: true });
});

export = router;
