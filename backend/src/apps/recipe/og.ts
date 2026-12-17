import { Request, Response } from 'express';
import prisma from '../../library/prisma';
import { siteUrl } from './telegram';

// Link previews (Telegram, WhatsApp, Slack, ...) for /recipes. Those bots
// don't run JS, so the SPA's index.html shows them nothing. The frontend
// nginx (frontend/nginx.conf, `$is_preview_bot`) sends only preview bots
// here; people still get the app. Public on purpose: it reveals a recipe's
// title, one-line facts and cover photo to whoever has its link, and the
// cover is already public by URL (/api/uploads/...).

export const KITCHEN_CARD = {
  title: 'Homehold Kitchen',
  description: 'Nine recipes a day: three easy, three medium, three adventurous. Picture-first, no ads, no life stories.',
  image: '/og-kitchen.jpg',
};

export interface OgCard {
  title: string;
  description: string;
  image: string;
  url: string;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function absolute(path: string): string {
  return /^https?:\/\//.test(path) ? path : `${siteUrl().replace(/\/$/, '')}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function recipeFacts(r: {
  cuisine: string | null; totalMinutes: number | null; difficulty: string; calories: number | null;
}): string {
  const level = r.difficulty === 'hard' ? 'adventurous' : r.difficulty;
  return [r.cuisine, r.totalMinutes ? `${r.totalMinutes} min` : null, level, r.calories ? `${r.calories} kcal per serving` : null]
    .filter(Boolean)
    .join(' · ');
}

export function renderOgPage(card: OgCard): string {
  const t = esc(card.title), d = esc(card.description), img = esc(absolute(card.image)), url = esc(absolute(card.url));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${t}</title>
<meta name="description" content="${d}" />
<meta property="og:site_name" content="Homehold Kitchen" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${img}" />
<meta property="og:url" content="${url}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="canonical" href="${url}" />
</head>
<body><h1>${t}</h1><p>${d}</p><p><a href="${url}">Open in Homehold Kitchen</a></p></body>
</html>
`;
}

export async function recipeCard(id: unknown): Promise<OgCard> {
  const generic = { ...KITCHEN_CARD, url: '/recipes' };
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return generic;
  const r = await prisma.recipe.findUnique({
    where: { id },
    select: { id: true, title: true, image: true, cuisine: true, totalMinutes: true, difficulty: true, calories: true },
  });
  if (!r) return generic;
  return {
    title: `${r.title} · Homehold Kitchen`,
    description: recipeFacts(r) || KITCHEN_CARD.description,
    image: r.image || KITCHEN_CARD.image,
    url: `/recipes?r=${r.id}`,
  };
}

export async function recipesPreview(req: Request, res: Response) {
  const card = await recipeCard(req.query.r).catch(() => ({ ...KITCHEN_CARD, url: '/recipes' }));
  res.set('Cache-Control', 'public, max-age=3600');
  return res.status(200).type('html').send(renderOgPage(card));
}
