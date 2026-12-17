import express, { Response } from 'express';
import prisma from '../../../library/prisma';
import { AuthRequest, requirePermission } from '../../../middleware/Authentication';
import { startOfDay } from '../lib/day';
import { chatDailyLimit, runTurn, STALE_MS } from './engine';

// /chat — the Kitchen AI chat. Needs BOTH 'recipes' and 'kitchen-ai'
// (admins have all permissions; the guest never). Threads are private to
// their owner: every query is scoped by userId, so another account's thread
// id is simply "not found".

const router = express.Router();
router.use(requirePermission('recipes'), requirePermission('kitchen-ai'));

const MAX_MESSAGE = 6000;

async function quota(userId: string) {
  const used = await prisma.chatMessage.count({
    where: { role: 'assistant', status: { not: 'failed' }, createdAt: { gte: startOfDay() }, thread: { userId } },
  });
  const limit = chatDailyLimit();
  return { used, limit, left: Math.max(0, limit - used) };
}

async function ownThread(req: AuthRequest, id: string) {
  return prisma.chatThread.findFirst({ where: { id, userId: req.user!.id } });
}

function view(m: { id: string; role: string; content: string; status: string; progress: string | null; actions: unknown; recipeId: string | null; createdAt: Date }) {
  const stale = m.status === 'pending' && Date.now() - m.createdAt.getTime() > STALE_MS;
  return {
    id: m.id,
    role: m.role,
    content: stale ? 'This answer got lost (the server restarted). Please send it again.' : m.content,
    status: stale ? 'failed' : m.status,
    progress: m.progress,
    actions: m.actions,
    recipeId: m.recipeId,
    createdAt: m.createdAt,
  };
}

router.get('/threads', async (req: AuthRequest, res: Response) => {
  const threads = await prisma.chatThread.findMany({
    where: { userId: req.user!.id },
    orderBy: { updatedAt: 'desc' },
    take: 30,
    select: { id: true, title: true, updatedAt: true },
  });
  return res.status(200).json({ threads, quota: await quota(req.user!.id) });
});

router.post('/threads', async (req: AuthRequest, res: Response) => {
  const thread = await prisma.chatThread.create({ data: { userId: req.user!.id }, select: { id: true, title: true, updatedAt: true } });
  return res.status(201).json(thread);
});

router.get('/threads/:id', async (req: AuthRequest, res: Response) => {
  const thread = await ownThread(req, req.params.id);
  if (!thread) return res.status(404).json({ message: 'Chat not found' });
  const messages = await prisma.chatMessage.findMany({ where: { threadId: thread.id }, orderBy: { createdAt: 'asc' }, take: 200 });
  return res.status(200).json({ thread: { id: thread.id, title: thread.title }, messages: messages.map(view), quota: await quota(req.user!.id) });
});

router.delete('/threads/:id', async (req: AuthRequest, res: Response) => {
  await prisma.chatThread.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  return res.status(200).json({ deleted: true });
});

router.post('/threads/:id/messages', async (req: AuthRequest, res: Response) => {
  const thread = await ownThread(req, req.params.id);
  if (!thread) return res.status(404).json({ message: 'Chat not found' });
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ message: 'Write something first' });
  if (text.length > MAX_MESSAGE) return res.status(400).json({ message: `Please keep it under ${MAX_MESSAGE} characters` });
  const rawRecipe = req.body?.recipeId;
  const recipeId = typeof rawRecipe === 'string' && /^[0-9a-f-]{36}$/i.test(rawRecipe) ? rawRecipe : null;

  const busy = await prisma.chatMessage.findFirst({
    where: { threadId: thread.id, status: 'pending', createdAt: { gt: new Date(Date.now() - STALE_MS) } },
  });
  if (busy) return res.status(409).json({ message: 'Still working on the previous message' });
  const q = await quota(req.user!.id);
  if (q.left <= 0) return res.status(429).json({ message: `That's all ${q.limit} chat messages for today. They reset at midnight.`, quota: q });

  const now = Date.now();
  const [userMsg, assistantMsg] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { threadId: thread.id, role: 'user', content: text, recipeId, createdAt: new Date(now) } }),
    // +1 ms keeps the order stable even within one transaction
    prisma.chatMessage.create({ data: { threadId: thread.id, role: 'assistant', status: 'pending', progress: 'Thinking…', createdAt: new Date(now + 1) } }),
    prisma.chatThread.update({
      where: { id: thread.id },
      data: thread.title === 'New chat' ? { title: text.replace(/\s+/g, ' ').slice(0, 60) } : { updatedAt: new Date() },
    }),
  ]);
  // Runs in the background; the client polls GET /threads/:id.
  void runTurn(assistantMsg.id);
  return res.status(202).json({ user: view(userMsg), assistant: view(assistantMsg), quota: await quota(req.user!.id) });
});

export = router;
