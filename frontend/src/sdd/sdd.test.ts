import { describe, expect, it } from 'vitest';
import { CHECKLIST, HABITS, INSIGHTS, MINIMAL_CARD, UI, type T } from './content';
import { inline, progressText, renderSdd, TOTAL_ITEMS } from './view';
import { readChecks, readLang } from './state';

function allTexts(): Array<[where: string, t: T]> {
  const out: Array<[string, T]> = [];
  for (const [k, t] of Object.entries(UI)) out.push([`UI.${k}`, t]);
  INSIGHTS.forEach((i, n) => out.push([`insight ${n} title`, i.title], [`insight ${n} body`, i.body]));
  HABITS.forEach(([a, b], n) => out.push([`habit ${n} old`, a], [`habit ${n} new`, b]));
  out.push(['minimal card', MINIMAL_CARD]);
  for (const g of CHECKLIST) {
    out.push([`group ${g.id}`, g.title]);
    for (const i of g.items) out.push([`${i.id} title`, i.title], [`${i.id} why`, i.why], [`${i.id} example`, i.example]);
  }
  return out;
}

describe('sdd content', () => {
  it('has every text in both languages', () => {
    for (const [where, t] of allTexts()) {
      expect(t.uk.trim(), `${where} uk`).not.toBe('');
      expect(t.en.trim(), `${where} en`).not.toBe('');
    }
  });

  it('keeps inline code spans in step across languages', () => {
    const spans = (s: string) => (s.match(/`/g) ?? []).length;
    for (const [where, t] of allTexts()) expect(spans(t.uk), where).toBe(spans(t.en));
  });

  it('gives each checklist item a unique id under its group letter', () => {
    const ids = CHECKLIST.flatMap((g) => g.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of CHECKLIST) g.items.forEach((i, n) => expect(i.id).toBe(`${g.id}${n + 1}`));
    expect(TOTAL_ITEMS).toBe(ids.length);
  });

  it('keeps the minimal card at nine lines in both languages', () => {
    expect(MINIMAL_CARD.uk.split('\n')).toHaveLength(9);
    expect(MINIMAL_CARD.en.split('\n')).toHaveLength(9);
  });
});

describe('sdd view', () => {
  it('escapes text and turns backticks into code', () => {
    expect(inline('a `<b>` & c')).toBe('a <code>&lt;b&gt;</code> &amp; c');
  });

  it('formats progress per language', () => {
    expect(progressText('uk', 2, 26)).toBe('2 з 26');
    expect(progressText('en', 2, 26)).toBe('2 of 26');
  });

  it('renders the chosen language and the saved checks', () => {
    const html = renderSdd('en', new Set(['A1', 'G2']));
    expect(html).toContain(UI.title.en);
    expect(html).not.toContain(UI.title.uk);
    expect(html).toContain(`2 of ${TOTAL_ITEMS}`);
    expect(html).toContain('data-check="A1" checked');
    expect(html).toContain('data-check="A2" ');
    expect(html).not.toContain('data-check="A2" checked');
    expect(html).toContain('aria-pressed="true">EN');
  });

  it('escapes code blocks', () => {
    const html = renderSdd('uk', new Set());
    expect(html).toContain('src/apps/&lt;domain&gt;/');
    expect(html).not.toContain('<domain>');
    expect(html).toContain('data-reset disabled');
  });
});

describe('sdd saved state', () => {
  it('reads the language from the URL first, then storage, else Ukrainian', () => {
    expect(readLang('?lang=en', 'uk')).toBe('en');
    expect(readLang('', 'en')).toBe('en');
    expect(readLang('?lang=de', null)).toBe('uk');
    expect(readLang('', 'xx')).toBe('uk');
  });

  it('keeps only known checklist ids from storage', () => {
    expect([...readChecks('["A1","Z9","B2"]')]).toEqual(['A1', 'B2']);
    expect(readChecks('not json').size).toBe(0);
    expect(readChecks(null).size).toBe(0);
    expect(readChecks('{"A1":true}').size).toBe(0);
  });
});
