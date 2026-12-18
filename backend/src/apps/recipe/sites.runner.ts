import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { crawlSite, CrawlReport, siteFromRow } from './sources/sites';

// Background crawl runs started from the Kitchen "Sites" page. One at a
// time per process; progress goes to the CrawlSite row, which the page polls.

let running: string | null = null;

export function currentRun(): string | null {
  return running;
}

/** Runs the crawl in the background, writing progress to the row. */
export function startRun(row: Prisma.CrawlSiteGetPayload<object>): void {
  running = row.id;
  let last = 0;
  const save = (data: Prisma.CrawlSiteUpdateInput) => prisma.crawlSite.update({ where: { id: row.id }, data }).catch(() => undefined);
  const progress = async (r: CrawlReport) => {
    if (Date.now() - last < 2000) return;
    last = Date.now();
    await save({ runReport: { ...r } as unknown as Prisma.InputJsonValue });
  };
  void (async () => {
    try {
      const report = await crawlSite(siteFromRow(row), (m) => console.log(m), {
        onProgress: progress,
        intervalMs: Number(process.env.SITES_INTERVAL_MS) || undefined,
      });
      await save({ runStatus: 'done', runFinishedAt: new Date(), runReport: { ...report } as unknown as Prisma.InputJsonValue, runError: null });
    } catch (err) {
      await save({ runStatus: 'failed', runFinishedAt: new Date(), runError: (err as Error).message.slice(0, 500) });
    } finally {
      running = null;
    }
  })();
}

/** After a restart nothing is crawling any more. */
export async function failInterruptedRuns(): Promise<number> {
  const { count } = await prisma.crawlSite.updateMany({
    where: { runStatus: 'running' },
    data: { runStatus: 'failed', runFinishedAt: new Date(), runError: 'Interrupted by a server restart. Run it again; already imported recipes are kept.' },
  });
  return count;
}

