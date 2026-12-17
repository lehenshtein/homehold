import { describe, expect, it } from 'vitest';
import { formatAlbum } from '../../src/apps/recipe/lib/telegram-format';

describe('telegram album with local pictures', () => {
  it('absolutises site-relative images and keeps remote ones', () => {
    const items = [
      { id: '1', title: 'A', image: '/api/uploads/r-abc.jpg' },
      { id: '2', title: 'B', image: 'https://cdn.example.com/b.jpg' },
      { id: '3', title: 'C', image: null },
    ] as never[];
    expect(formatAlbum(items, 'https://homehold.website/').map((m) => m.media)).toEqual([
      'https://homehold.website/api/uploads/r-abc.jpg',
      'https://cdn.example.com/b.jpg',
    ]);
  });
});
