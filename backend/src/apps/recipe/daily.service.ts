import prisma from '../../library/prisma';
import { Candidate, pickDaily, Tier } from './lib/daily';
import { dayString, shiftDay } from './lib/day';
import { PostItem } from './lib/telegram-format';
import { scoringContext } from './taste.service';

const RECENT_DAYS = 21;

/** Drop a day's picks so the next request re-picks (e.g. after editing the taste profile). */
export async function resetDailyPicks(day: string = dayString()): Promise<number> {
  return (await prisma.dailyPick.deleteMany({ where: { day } })).count;
}

/**
 * The day's nine, created on first request and then fixed: the site, the
 * Telegram post and any later /today all show the same set.
 */
export async function ensureDailyPicks(day: string = dayString()): Promise<PostItem[]> {
  const existing = await prisma.dailyPick.count({ where: { day } });
  if (existing === 0) {
    const ctx = await scoringContext();
    const candidates: Candidate[] = (
      await prisma.recipe.findMany({
        // AI answers are personal; our own recipes are already known —
        // the daily nine is for discovering new dishes *like* them.
        where: { source: { notIn: ['ai', 'own'] } },
        select: {
          id: true, title: true, difficulty: true, exotic: true, totalMinutes: true, categories: true, cuisine: true, image: true,
          calories: true, ingredients: true,
        },
      })
    )
      // "Never" cuisines/types, avoided ingredients and dishes like a "Not for
      // us" one never reach the menu.
      .filter((r) => !ctx.excluded(r))
      .map((r) => ({
        id: r.id,
      difficulty: r.difficulty,
      exotic: r.exotic,
      totalMinutes: r.totalMinutes,
      categories: r.categories,
      cuisine: r.cuisine,
      hasImage: !!r.image,
      hasCalories: r.calories !== null,
      affinity: ctx.score(r),
    }));

    const recent = await prisma.dailyPick.findMany({
      where: { day: { gte: shiftDay(day, -RECENT_DAYS), lt: day } },
      select: { recipeId: true },
    });
    const picks = pickDaily(day, candidates, new Set(recent.map((r) => r.recipeId)));
    if (picks.length > 0) {
      // skipDuplicates: two processes racing on the first request of the
      // day both compute the same deterministic picks; one insert wins.
      await prisma.dailyPick.createMany({
        data: picks.map((p) => ({ day, slot: p.slot, tier: p.tier, recipeId: p.recipeId })),
        skipDuplicates: true,
      });
    }
  }
  return loadDaily(day);
}

export async function loadDaily(day: string): Promise<PostItem[]> {
  const rows = await prisma.dailyPick.findMany({
    where: { day },
    orderBy: { slot: 'asc' },
    include: { recipe: { select: { id: true, title: true, totalMinutes: true, calories: true, cuisine: true, image: true } } },
  });
  return rows.map((r) => ({
    id: r.recipe.id,
    tier: r.tier as Tier,
    title: r.recipe.title,
    totalMinutes: r.recipe.totalMinutes,
    calories: r.recipe.calories,
    cuisine: r.recipe.cuisine,
    image: r.recipe.image,
  }));
}
