import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isPrivateAddress, robotsAllows, robotsRules, UrlRefused } from '../../src/apps/recipe/chat/net';

describe('public-address guard', () => {
  it('knows private and special ranges', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.1.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '185.202.239.8', '2a00:1450:4001::200e', '172.32.0.1']) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('refuses non-web, credentialed, odd-port and internal links', async () => {
    for (const u of ['file:///etc/passwd', 'ftp://example.com/x', 'http://user:pw@example.com/', 'http://example.com:8080/', 'http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'not a url']) {
      await expect(assertPublicUrl(u), u).rejects.toBeInstanceOf(UrlRefused);
    }
  });
});

describe('robots.txt', () => {
  const txt = `
User-agent: *
Disallow: /recipe/text/
Allow: /recipe/text/open

User-agent: ClaudeBot
Disallow: /secret
`;
  it('uses the group naming a Claude agent over *', () => {
    const rules = robotsRules(txt);
    expect(robotsAllows(rules, '/secret/page')).toBe(false);
    expect(robotsAllows(rules, '/recipe/text/1')).toBe(true); // * group not used
  });

  it('falls back to *, longest match wins, Allow breaks ties', () => {
    const rules = robotsRules('User-agent: *\nDisallow: /recipe/text/\nAllow: /recipe/text/open\nDisallow: /*.pdf$');
    expect(robotsAllows(rules, '/recipe/915/rom-baba')).toBe(true);
    expect(robotsAllows(rules, '/recipe/text/1')).toBe(false);
    expect(robotsAllows(rules, '/recipe/text/open')).toBe(true);
    expect(robotsAllows(rules, '/files/a.pdf')).toBe(false);
    expect(robotsAllows(rules, '/files/a.pdf?x=1')).toBe(true);
  });

  it('a blanket block stops everything; empty Disallow allows all', () => {
    expect(robotsAllows(robotsRules('User-agent: *\nDisallow: /'), '/anything')).toBe(false);
    expect(robotsAllows(robotsRules('User-agent: *\nDisallow:'), '/anything')).toBe(true);
    expect(robotsAllows(robotsRules('User-agent: anthropic-ai\nDisallow: /\n\nUser-agent: *\nAllow: /'), '/x')).toBe(false);
  });
});

import { startOfDay } from '../../src/apps/recipe/lib/day';
describe('chat day boundary', () => {
  it('is Kyiv midnight regardless of server timezone', () => {
    // 23:30 UTC on 17 Dec = 01:30 on 18 Dec in Kyiv -> 18 Dec 00:00 Kyiv = 17 Dec 22:00 UTC
    expect(startOfDay(new Date('2026-12-17T23:30:00Z'), 'Europe/Kyiv').toISOString()).toBe('2026-12-17T22:00:00.000Z');
    // summer time (UTC+3)
    expect(startOfDay(new Date('2026-07-01T10:00:00Z'), 'Europe/Kyiv').toISOString()).toBe('2026-06-30T21:00:00.000Z');
  });
});
