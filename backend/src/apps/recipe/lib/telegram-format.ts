import { Tier } from './daily';

// Pure formatting for the morning Telegram post. Kept free of I/O so the
// snapshot tests in test/telegram-format.test.ts pin the exact bytes that
// get sent: any change to how the post looks has to update the snapshot
// on purpose ("posts stay identical").

export interface PostItem {
  id: string;
  tier: Tier;
  title: string;
  totalMinutes: number | null;
  calories: number | null;
  cuisine: string | null;
  image: string | null;
}

const TIER_TITLES: Record<Tier, string> = {
  easy: 'Quick &amp; easy',
  medium: 'Worth the time',
  adventurous: 'Adventurous',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function escapeTg(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatMinutes(min: number | null): string | null {
  if (min === null) return null;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatDayHeading(day: string): string {
  const [y, mo, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return `${WEEKDAYS[date.getUTCDay()]}, ${d} ${MONTHS[mo - 1]}`;
}

export function recipeLink(siteUrl: string, id: string): string {
  return `${siteUrl.replace(/\/$/, '')}/recipes?r=${encodeURIComponent(id)}`;
}

/** HTML-mode text message (Telegram limit 4096 chars). */
export function formatDailyPost(day: string, items: PostItem[], siteUrl: string): string {
  const lines: string[] = [`<b>${formatDayHeading(day)}</b>`, `<i>Nine ideas for the table today.</i>`];
  let n = 1;
  for (const tier of ['easy', 'medium', 'adventurous'] as Tier[]) {
    const group = items.filter((i) => i.tier === tier);
    if (group.length === 0) continue;
    lines.push('', `<b>${TIER_TITLES[tier]}</b>`);
    for (const item of group) {
      const meta = [formatMinutes(item.totalMinutes), item.calories ? `${item.calories} kcal` : null, item.cuisine]
        .filter(Boolean)
        .join(' · ');
      lines.push(`${n}. <a href="${recipeLink(siteUrl, item.id)}">${escapeTg(item.title)}</a>${meta ? ` — ${escapeTg(meta)}` : ''}`);
      n++;
    }
  }
  lines.push('', `<a href="${siteUrl.replace(/\/$/, '')}/recipes">Open today’s menu →</a>`);
  return lines.join('\n');
}

/** sendMediaGroup payload: up to 9 photos with a tiny numbered caption each. */
export function formatAlbum(items: PostItem[], siteUrl = ''): Array<{ type: 'photo'; media: string; caption: string }> {
  // Local copies are site-relative (/api/uploads/...); Telegram needs absolute URLs.
  const abs = (u: string) => (u.startsWith('/') ? `${siteUrl.replace(/\/$/, '')}${u}` : u);
  return items
    .map((item, i) => ({ item, n: i + 1 }))
    .filter(({ item }) => !!item.image)
    .slice(0, 10)
    .map(({ item, n }) => ({ type: 'photo' as const, media: abs(item.image!), caption: `${n}. ${item.title}` }));
}

export const WELCOME_TEXT = [
  '<b>Homehold Recipes</b>',
  'Every morning you’ll get nine dishes: three quick, three that take a bit more time, and three adventurous ones.',
  '',
  '/today — today’s menu again',
  '/stop — unsubscribe',
].join('\n');

export const GOODBYE_TEXT = 'Unsubscribed. Send /start any time to get the morning menu again.';
