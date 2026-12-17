import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import prisma from '../../library/prisma';
import { sniffImage, uploadDir } from './own.controller';

// Copies recipe pictures from their source sites into our uploads volume
// and points Recipe.image at the local copy (/api/uploads/r-<hash>.<ext>).
// Hotlinked images break in browsers for reasons we can't see from the
// server (Cloudflare hotlink/bot rules, region blocks, adblock lists), are
// slower, and let third parties see every visit. The original URL is kept in
// imageSource; a dead picture (404/410/not an image) becomes null so the UI
// shows its typographic plate instead of a broken icon.

const MAX_BYTES = 6 * 1024 * 1024;
const UA = 'HomeholdRecipes/1.0 (personal recipe catalog; low volume)';

export type LocalizeResult = 'ok' | 'dead' | 'retry';

export async function downloadImage(url: string): Promise<{ ext: string; body: Buffer } | 'dead' | 'retry'> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  } catch {
    return 'retry';
  }
  if (res.status === 404 || res.status === 410 || res.status === 403) return 'dead';
  if (!res.ok) return 'retry';
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) return 'dead';
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) return 'dead';
  const ext = sniffImage(body);
  return ext ? { ext, body } : 'dead';
}

export async function localizeOne(r: { id: string; image: string | null }): Promise<LocalizeResult> {
  const remote = r.image;
  if (!remote || !/^https?:\/\//i.test(remote)) return 'ok';
  const got = await downloadImage(remote);
  if (got === 'retry') return 'retry';
  if (got === 'dead') {
    await prisma.recipe.update({ where: { id: r.id }, data: { image: null, imageSource: remote } });
    return 'dead';
  }
  const file = `r-${createHash('sha1').update(remote).digest('hex').slice(0, 20)}.${got.ext}`;
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(path.join(uploadDir(), file), got.body);
  await prisma.recipe.update({ where: { id: r.id }, data: { image: `/api/uploads/${file}`, imageSource: remote } });
  return 'ok';
}

export async function localizeImages(limit = 300, log: (m: string) => void = () => undefined): Promise<Record<LocalizeResult, number>> {
  const todo = await prisma.recipe.findMany({
    where: { image: { startsWith: 'http' }, source: { not: 'own' } },
    select: { id: true, image: true },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  const out: Record<LocalizeResult, number> = { ok: 0, dead: 0, retry: 0 };
  const lastHit = new Map<string, number>();
  for (const r of todo) {
    // a second between requests to the same host
    const host = new URL(r.image!).host;
    const wait = (lastHit.get(host) ?? 0) + 1000 - Date.now();
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    lastHit.set(host, Date.now());
    const result = await localizeOne(r);
    out[result]++;
    if (result !== 'ok') log(`[images] ${result}: ${r.image}`);
  }
  log(`[images] ${JSON.stringify(out)} of ${todo.length}`);
  return out;
}
