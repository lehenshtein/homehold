import { describe, expect, it } from 'vitest';
import { formatAlbum, formatDailyPost, formatDayHeading, PostItem } from '../../src/apps/recipe/lib/telegram-format';

// The morning post is pinned byte-for-byte. If you change the format on
// purpose, review the diff and run `npx vitest run -u`.
const items: PostItem[] = [
  { id: 'a1', tier: 'easy', title: 'Shakshuka', totalMinutes: 25, calories: 312, cuisine: 'Tunisian', image: 'https://img/1.jpg' },
  { id: 'a2', tier: 'easy', title: 'Mac & Cheese <Deluxe>', totalMinutes: 20, calories: null, cuisine: 'American', image: 'https://img/2.jpg' },
  { id: 'a3', tier: 'easy', title: 'Greek Salad', totalMinutes: null, calories: 180, cuisine: null, image: null },
  { id: 'b1', tier: 'medium', title: 'Beef Stroganoff', totalMinutes: 50, calories: 610, cuisine: 'Russian', image: 'https://img/4.jpg' },
  { id: 'b2', tier: 'medium', title: 'Fish Pie', totalMinutes: 75, calories: 540, cuisine: 'British', image: 'https://img/5.jpg' },
  { id: 'b3', tier: 'medium', title: 'Ratatouille', totalMinutes: 60, calories: 220, cuisine: 'French', image: 'https://img/6.jpg' },
  { id: 'c1', tier: 'adventurous', title: 'Doro Wat', totalMinutes: 150, calories: 480, cuisine: 'Ethiopian', image: 'https://img/7.jpg' },
  { id: 'c2', tier: 'adventurous', title: 'Massaman Curry', totalMinutes: 120, calories: 700, cuisine: 'Thai', image: 'https://img/8.jpg' },
  { id: 'c3', tier: 'adventurous', title: 'Ceviche', totalMinutes: 40, calories: 260, cuisine: 'Peruvian', image: 'https://img/9.jpg' },
];

describe('Telegram morning post', () => {
  it('text post is stable', () => {
    expect(formatDailyPost('2026-12-17', items, 'https://homehold.website/')).toMatchSnapshot();
  });

  it('escapes HTML in titles and stays under Telegram limits', () => {
    const post = formatDailyPost('2026-12-17', items, 'https://homehold.website');
    expect(post).toContain('Mac &amp; Cheese &lt;Deluxe&gt;');
    expect(post.length).toBeLessThan(4096);
  });

  it('album skips items without photos and keeps numbering', () => {
    const album = formatAlbum(items);
    expect(album).toHaveLength(8);
    expect(album[2].caption).toBe('4. Beef Stroganoff');
  });

  it('formats the heading', () => {
    expect(formatDayHeading('2026-12-17')).toBe('Thursday, 17 December');
  });
});
