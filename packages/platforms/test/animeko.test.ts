import { describe, expect, it } from 'vitest';
import { animekoHits } from '../src/animeko/module.ts';
import sources from '../src/animeko/sources.json' with { type: 'json' };

const find = (id: string) => sources.find((s) => s.id === id)!;

describe('packaged Animeko search', () => {
  it('ships distinct public search descriptors without credentials', () => {
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
    expect(sources.every((s) => s.url.includes('{keyword}'))).toBe(true);
    expect(JSON.stringify(sources)).not.toMatch(/bearer|apikey|authorization|cookie/i);
  });

  it('pairs names and links in HTML, rejecting JavaScript links', () => {
    const s = { ...find('xifan-dongman'), names: '.name', links: '.go' };
    expect(animekoHits(s, '<div class="name">Example</div><a class="go" href="/details/1"></a>')).toMatchObject([
      { title: 'Example', url: new URL('/details/1', s.url).href },
    ]);
    expect(animekoHits(s, '<div class="name">Example</div><a class="go" href="javascript:test()"></a>')).toEqual([]);
  });

  it('decodes web selectors, JSON selectors and RSS', () => {
    const a = { ...find('dida-yingshi'), names: 'h4 > a' };
    expect(animekoHits(a, '<h4><a href="/one">Result</a></h4>')[0]?.title).toBe('Result');
    const s = find('2k-dongman');
    expect(animekoHits(s, '{"list":[{"name":"Series","id":123}]}')).toMatchObject([{ title: 'Series', url: new URL('/voddetail/123.html', s.url).href }]);
    const feed = '<rss><channel><item><title>Test &amp; Co</title><link>https://example.org/title</link></item></channel></rss>';
    expect(animekoHits(find('animegarden'), feed)).toMatchObject([{ title: 'Test & Co', url: 'https://example.org/title' }]);
  });
});
