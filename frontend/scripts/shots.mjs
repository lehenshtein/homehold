// Visual smoke test for /recipes: logs in, walks every view, checks the
// type-ahead keeps focus, servings scale, favourites save, then writes
// screenshots (desktop + mobile) and prints any console/page errors.
//   npx playwright install chromium   (once)
//   BASE_URL=http://localhost:5173 node scripts/shots.mjs /tmp/shots [ai]
// Passing 'ai' spends one real AI pick of that account.
import { chromium } from 'playwright';
const base = process.env.BASE_URL || 'http://localhost:5173';
const out = process.argv[2];
const browser = await chromium.launch();
const errors = [];
async function page(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return p;
}
const p = await page({ width: 1440, height: 1000 });
await p.goto(`${base}/recipes`);
await p.fill('input[name=username]', process.env.SHOT_USER || 'lehenshtein');
await p.fill('input[name=password]', process.env.SHOT_PASSWORD || 'admin');
await p.click('button[type=submit]');
await p.waitForSelector('.k-tier .k-card img', { timeout: 15000 });
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/1-today.png` });
await p.screenshot({ path: `${out}/1-today-full.png`, fullPage: true });

await p.click('[data-view=browse]');
await p.waitForSelector('#k-results .k-card');
await p.click('#k-toggle-filters');
await p.click('[data-chip=category][data-value=soup]');
await p.waitForTimeout(800);
await p.fill('#k-search', 'chicken');
await p.waitForTimeout(1200);
const focused = await p.evaluate(() => document.activeElement?.id);
await p.screenshot({ path: `${out}/2-browse.png` });
console.log('search keeps focus:', focused === 'k-search', 'results:', await p.locator('#k-results .k-card').count());

await p.click('#k-results .k-card-link');
await p.waitForSelector('.k-recipe h1');
await p.waitForTimeout(1200);
await p.screenshot({ path: `${out}/3-detail.png` });
const before = await p.locator('.k-ing-amount').first().textContent();
await p.click('[data-serv="1"]'); await p.click('[data-serv="1"]');
const after = await p.locator('.k-ing-amount').first().textContent();
console.log('servings scale:', before, '->', after, 'serv=', await p.locator('#k-serv').textContent());
await p.click('.k-heart.big');
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/3-detail-full.png`, fullPage: true });

await p.click('[data-view=favorites]');
await p.waitForTimeout(1200);
console.log('favourites:', await p.locator('.k-card').count());

if (process.argv[3] === 'ai') {
  await p.click('[data-view=ai]');
  await p.waitForSelector('#k-prompt');
  await p.fill('#k-prompt', 'Something warming for a cold evening with lentils, under an hour');
  await p.click('#k-ask button[type=submit]');
  await p.waitForSelector('.k-thinking');
  await p.screenshot({ path: `${out}/4-ai-thinking.png` });
  await p.waitForSelector('.k-answer.latest .k-card', { timeout: 240000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/4-ai.png`, fullPage: true });
  console.log('quota text:', await p.locator('.k-quota').textContent());
}

const m = await page({ width: 390, height: 844 });
await m.goto(`${base}/`);
await m.evaluate((t) => localStorage.setItem('homehold_token', t), await p.evaluate(() => localStorage.getItem('homehold_token')));
await m.goto(`${base}/recipes`);
await m.waitForSelector('.k-tier .k-card img');
await m.waitForTimeout(1200);
await m.screenshot({ path: `${out}/5-mobile.png` });
console.log('errors:', errors);
await browser.close();
