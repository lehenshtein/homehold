import { Cron } from 'croner';
import { crawlSites } from './sources/sites';
import { localizeImages } from './images';
import { enrichBatch } from './ai/enrich';
import { ensureDailyPicks } from './daily.service';
import { scrapeMealDb } from './importer';
import { recipesTz } from './lib/day';
import { broadcastDaily, startPolling } from './telegram';

// In-process jobs (one backend container, so no double-firing). All times
// are RECIPES_TZ wall-clock. Controlled by RECIPES_JOBS=true so local dev
// and tests never scrape, call the AI or message Telegram by accident.
//
//   DAILY_CRON   (default 09:00)  pick the nine + Telegram broadcast
//   ENRICH_CRON  (default 03:15)  AI-enrich up to ENRICH_DAILY_LIMIT recipes
//   SCRAPE_CRON  (default Mon 03:00) refresh TheMealDB catalog

export function startRecipeJobs(): void {
  if (process.env.TELEGRAM_POLLING === 'true') startPolling();
  if (process.env.RECIPES_JOBS !== 'true') return;
  const timezone = recipesTz();
  const opts = { timezone, protect: true, catch: (e: unknown) => console.error('[jobs]', e) };

  new Cron(process.env.SCRAPE_CRON || '0 3 * * 1', opts, async () => {
    await scrapeMealDb();
  });
  // Curated Slavic sites (sources/sites.ts): only new posts are fetched.
  new Cron(process.env.SITES_CRON || '0 4 * * 0', opts, async () => {
    const reports = await crawlSites(() => undefined);
    console.log(`[jobs] sites ${JSON.stringify(reports.map((r) => [r.site, r.imported]))}`);
  });
  // New recipes from Monday's/Sunday's imports get local pictures overnight.
  new Cron(process.env.IMAGES_CRON || '45 4 * * *', opts, async () => {
    console.log(`[jobs] images ${JSON.stringify(await localizeImages(Number(process.env.IMAGES_DAILY_LIMIT) || 1500))}`);
  });
  new Cron(process.env.ENRICH_CRON || '15 3 * * *', opts, async () => {
    const n = await enrichBatch(Number(process.env.ENRICH_DAILY_LIMIT) || 160);
    console.log(`[jobs] enriched ${n}`);
  });
  new Cron(process.env.DAILY_CRON || '0 9 * * *', opts, async () => {
    await ensureDailyPicks();
    const report = await broadcastDaily();
    console.log(`[jobs] daily broadcast ${JSON.stringify(report)}`);
  });
  console.log(`[jobs] recipe jobs scheduled (${timezone})`);
}
