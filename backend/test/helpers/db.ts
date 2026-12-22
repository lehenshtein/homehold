import { describe } from 'vitest';
import prisma from '../../src/library/prisma';
import { createToken } from '../../src/library/jwt';
import { generateSalt, hashPassword } from '../../src/library/password';
import { finalizeRecipe, RawRecipe } from '../../src/apps/recipe/lib/normalize';
import { upsertRecipe } from '../../src/apps/recipe/importer';

/** describe() that skips when the test DB isn't running. */
export const describeDb = process.env.TEST_DB_AVAILABLE === '1' ? describe : describe.skip;

export async function resetData() {
  // Order matters for FKs; User last.
  await prisma.$transaction([
    prisma.isoMap.deleteMany(),
    prisma.aiRequest.deleteMany(),
    prisma.recipeFavorite.deleteMany(),
    prisma.recipeDislike.deleteMany(),
    prisma.chatThread.deleteMany(),
    prisma.savedFilter.deleteMany(),
    prisma.shoppingList.deleteMany(),
    prisma.crawlSite.deleteMany(),
    prisma.dailyPick.deleteMany(),
    prisma.recipe.deleteMany(),
    prisma.telegramSubscriber.deleteMany(),
    prisma.tasteProfile.deleteMany(),
    prisma.appState.deleteMany(),
    prisma.note.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}

export async function makeUser(username: string, opts: { role?: string; isGuest?: boolean; permissions?: string[] } = {}) {
  const salt = generateSalt();
  const user = await prisma.user.create({
    data: {
      username,
      salt,
      password: hashPassword('pw', salt),
      role: opts.role ?? 'user',
      isGuest: opts.isGuest ?? false,
      permissions: opts.permissions ?? [],
    },
  });
  return { user, token: createToken(username) };
}

let seq = 0;
export async function makeRecipe(overrides: Partial<RawRecipe> = {}) {
  seq++;
  const raw: RawRecipe = {
    source: 'mealdb',
    sourceId: `t${seq}`,
    title: `Recipe ${seq}`,
    image: `https://img.test/${seq}.jpg`,
    cuisine: 'British',
    ingredients: [{ name: 'Flour', quantity: 200, unit: 'g', note: null }],
    steps: ['Mix.', 'Bake for 20 minutes.'],
    ...overrides,
  };
  return (await upsertRecipe(finalizeRecipe(raw))).recipe;
}

export { prisma };
