import { describe, expect, it } from 'vitest';
import { recipeFacts, renderOgPage } from '../../src/apps/recipe/og';

describe('link preview page', () => {
  it('absolutises paths and escapes text', () => {
    const html = renderOgPage({ title: 'Fish "&" <Chips>', description: 'Crisp', image: '/api/uploads/r-1.jpg', url: '/recipes?r=x' });
    expect(html).toContain('<meta property="og:title" content="Fish &quot;&amp;&quot; &lt;Chips&gt;" />');
    expect(html).toContain('<meta property="og:image" content="https://homehold.test/api/uploads/r-1.jpg" />');
    expect(html).toContain('<meta property="og:url" content="https://homehold.test/recipes?r=x" />');
    expect(html).toContain('summary_large_image');
  });

  it('keeps absolute image urls', () => {
    expect(renderOgPage({ title: 't', description: 'd', image: 'https://img.test/1.jpg', url: '/recipes' }))
      .toContain('content="https://img.test/1.jpg"');
  });

  it('summarises a recipe in one line, skipping unknowns', () => {
    expect(recipeFacts({ cuisine: 'Ukrainian', totalMinutes: 45, difficulty: 'hard', calories: 520 }))
      .toBe('Ukrainian · 45 min · adventurous · 520 kcal per serving');
    expect(recipeFacts({ cuisine: null, totalMinutes: null, difficulty: 'easy', calories: null })).toBe('easy');
  });
});
