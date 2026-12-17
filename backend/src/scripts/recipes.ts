import 'dotenv/config';
import prisma from '../library/prisma';
import { enrichBatch } from '../apps/recipe/ai/enrich';
import { ensureDailyPicks, resetDailyPicks } from '../apps/recipe/daily.service';
import { scrapeMealDb, upsertRecipe } from '../apps/recipe/importer';
import { dayString } from '../apps/recipe/lib/day';
import { formatDailyPost } from '../apps/recipe/lib/telegram-format';
import { fetchRecipeFromUrl } from '../apps/recipe/sources/jsonld';
import { crawlSites } from '../apps/recipe/sources/sites';
import { localizeImages } from '../apps/recipe/images';
import { broadcastDaily, sendDailyTo, siteUrl } from '../apps/recipe/telegram';

// Operator CLI for the recipes feature. In the container:
//   docker exec homehold-backend node build/scripts/recipes.js <command>
// In dev:  npm run recipes -- <command>
//
//   scrape [--limit N] [--dry-run]   pull TheMealDB into the catalog
//   import <url>                     import one schema.org recipe page
//   sites [--only ID] [--limit N] [--dry-run]  crawl the curated Slavic sites
//                                    (sources/sites.ts; only new URLs)
//   images [--limit N]               copy remote pictures to our uploads
//   enrich [--limit N]               AI-fill time/difficulty/nutrition
//   daily [--day YYYY-MM-DD] [--reset]  pick the nine and print the TG post
//                                    (--reset re-picks, e.g. after taste edits)
//   send <chatId> [--day ...]        send the post to one chat (testing)
//   broadcast                        send to all active subscribers
//   stats                            catalog numbers

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  const day = flag('day') ?? dayString();

  switch (command) {
    case 'scrape':
      await scrapeMealDb(console.log, { limit: Number(flag('limit')) || undefined, dryRun: process.argv.includes('--dry-run') });
      break;
    case 'sites':
      console.table(await crawlSites(console.log, { only: flag('only'), limit: Number(flag('limit')) || undefined, dryRun: process.argv.includes('--dry-run') }));
      break;
    case 'import': {
      const recipe = await fetchRecipeFromUrl(arg);
      if (!recipe) throw new Error('No schema.org Recipe found on that page');
      const { recipe: saved, created } = await upsertRecipe(recipe);
      console.log(`${created ? 'created' : 'updated'} ${saved.id} ${saved.title}`);
      break;
    }
    case 'images':
      console.log(await localizeImages(Number(flag('limit')) || 5000, console.log));
      break;
    case 'enrich':
      console.log(`enriched ${await enrichBatch(Number(flag('limit')) || 40)}`);
      break;
    case 'daily':
      if (process.argv.includes('--reset')) console.log(`reset ${await resetDailyPicks(day)} picks for ${day}`);
      console.log(formatDailyPost(day, await ensureDailyPicks(day), siteUrl()));
      break;
    case 'send':
      await sendDailyTo(arg, day);
      console.log('sent');
      break;
    case 'broadcast':
      console.log(await broadcastDaily(day));
      break;
    case 'stats': {
      const [total, enriched, withCalories, byDifficulty, subscribers] = await Promise.all([
        prisma.recipe.count(),
        prisma.recipe.count({ where: { enrichedAt: { not: null } } }),
        prisma.recipe.count({ where: { calories: { not: null } } }),
        prisma.recipe.groupBy({ by: ['difficulty'], _count: true }),
        prisma.telegramSubscriber.count({ where: { active: true } }),
      ]);
      console.log({ total, enriched, withCalories, byDifficulty: Object.fromEntries(byDifficulty.map((d) => [d.difficulty, d._count])), subscribers });
      break;
    }
    default:
      console.log('usage: recipes <scrape|sites|images|import|enrich|daily|send|broadcast|stats> (see src/scripts/recipes.ts)');
      process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
