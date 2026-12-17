// Visual walkthrough of "Our taste" + "Our recipes": edits the shared taste
// profile, adds an own recipe with two photos, checks the detail page
// (gallery, byline, "More like this") and the "Our taste" sort.
// WRITES REAL DATA — run against a dev stack only.
//   BASE_URL=http://localhost:5173 node scripts/shots-ours.mjs /tmp/shots path/to/photo.jpg
import { chromium } from 'playwright';
const base = process.env.BASE_URL || 'http://localhost:5173';
const [out, photo] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];
const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
p.on('pageerror', (e) => errors.push(String(e)));
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await p.goto(`${base}/recipes?view=taste`);
await p.fill('input[name=username]', process.env.SHOT_USER || 'lehenshtein');
await p.fill('input[name=password]', process.env.SHOT_PASSWORD || 'admin');
await p.click('button[type=submit]');
await p.waitForSelector('#k-taste-form');
// set: Asian -> Less, soup -> Love, loved/avoid ingredients, add Georgian
await p.click('[data-level-key="group:asian"] [data-level="-1"]');
await p.click('[data-level-key="soup"] [data-level="2"]');
await p.selectOption('#k-taste-add-cuisine', 'Georgian').catch(() => p.selectOption('#k-taste-add-cuisine', { index: 1 }));
await p.fill('#k-taste-loved', 'dill, sour cream, buckwheat');
await p.fill('#k-taste-avoid', 'coriander');
await p.fill('textarea[name=notes]', 'Hearty, homely food. Not too spicy.');
await p.click('#k-taste-save');
await p.waitForFunction(() => document.getElementById('k-taste-status')?.textContent?.startsWith('Saved'));
await p.screenshot({ path: `${out}/6-taste.png`, fullPage: true });

await p.click('[data-view=ours]');
await p.waitForSelector('text=Add a recipe');
await p.click('text=Add a recipe');
await p.waitForSelector('#k-own-form');
await p.setInputFiles('#k-photo-input', [photo, photo]);
await p.waitForFunction(() => document.querySelectorAll('.k-thumb img').length === 2, null, { timeout: 15000 });
await p.fill('#k-own-title', 'Mama’s Green Borscht');
await p.fill('#k-own-cuisine', 'Ukrainian');
await p.click('[data-own-cat=soup]');
await p.fill('#k-own-servings', '6');
await p.fill('#k-own-prep', '20');
await p.fill('#k-own-ingredients', '500 g sorrel\n4 potatoes\n1 carrot\n4 eggs, boiled\n2 tbsp sour cream\nFresh dill');
await p.fill('#k-own-steps', 'Simmer the potatoes and carrot for 20 minutes.\nAdd the sorrel and cook 5 minutes.\nServe with egg, dill and sour cream.');
await p.screenshot({ path: `${out}/7-editor.png`, fullPage: true });
await p.click('#k-own-save');
await p.waitForSelector('.k-recipe h1');
await p.waitForSelector('#k-similar .k-card, #k-similar .k-empty', { timeout: 15000 });
await p.waitForTimeout(1500);
console.log('title:', await p.textContent('.k-recipe h1'), '| byline:', await p.textContent('.k-byline'), '| gallery:', await p.locator('.k-gallery-thumb').count(), '| similar:', await p.locator('#k-similar .k-card').count());
await p.screenshot({ path: `${out}/8-own-detail.png`, fullPage: true });
await p.click('[data-view=ours]');
await p.waitForSelector('.k-card');
await p.screenshot({ path: `${out}/9-ours.png` });
await p.click('[data-view=browse]');
await p.waitForSelector('#k-results .k-card');
console.log('browse top (Our taste):', (await p.locator('#k-results .k-card-title').allTextContents()).slice(0, 6));
console.log('errors:', errors);
await browser.close();
