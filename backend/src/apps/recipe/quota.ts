import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { dayString, nextMidnight } from './lib/day';

// AI suggestions are limited to AI_DAILY_LIMIT (default 3) per user per
// day, enforced by the database rather than a read-then-write check: each
// request must claim a free (userId, day, slot) row with slot in
// 1..limit, and the unique index makes a 4th claim impossible even when
// requests race. A failed AI call releases its slot (see releaseSlot), so
// infrastructure errors don't burn the user's allowance.

export function aiDailyLimit(): number {
  const n = Number(process.env.AI_DAILY_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : 3;
}

export interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  resetsAt: string;
}

export async function getQuota(userId: string, now = new Date()): Promise<QuotaInfo> {
  const limit = aiDailyLimit();
  const used = await prisma.aiRequest.count({ where: { userId, day: dayString(now) } });
  return { limit, used: Math.min(used, limit), remaining: Math.max(0, limit - used), resetsAt: nextMidnight(now).toISOString() };
}

/** Returns the new AiRequest id, or null if today's allowance is used up. */
export async function claimSlot(userId: string, prompt: string, now = new Date()): Promise<string | null> {
  const day = dayString(now);
  const limit = aiDailyLimit();
  for (let slot = 1; slot <= limit; slot++) {
    try {
      const row = await prisma.aiRequest.create({ data: { userId, day, slot, prompt } });
      return row.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
      throw err;
    }
  }
  return null;
}

export async function releaseSlot(requestId: string): Promise<void> {
  await prisma.aiRequest.delete({ where: { id: requestId } }).catch(() => undefined);
}
