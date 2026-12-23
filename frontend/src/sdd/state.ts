import { CHECKLIST, type Lang } from './content';

// Saved state of /sdd: the language (URL ?lang= wins, then localStorage)
// and the checked checklist items (localStorage, ids only).

export const LANG_KEY = 'homehold_sdd_lang';
export const CHECKS_KEY = 'homehold_sdd_checks';

const KNOWN_IDS = new Set(CHECKLIST.flatMap((g) => g.items.map((i) => i.id)));

const isLang = (v: unknown): v is Lang => v === 'uk' || v === 'en';

export function readLang(search: string, stored: string | null): Lang {
  const fromUrl = new URLSearchParams(search).get('lang');
  if (isLang(fromUrl)) return fromUrl;
  return isLang(stored) ? stored : 'uk';
}

export function readChecks(stored: string | null): Set<string> {
  try {
    const ids: unknown = JSON.parse(stored ?? '[]');
    if (!Array.isArray(ids)) return new Set();
    return new Set(ids.filter((id): id is string => typeof id === 'string' && KNOWN_IDS.has(id)));
  } catch {
    return new Set();
  }
}
