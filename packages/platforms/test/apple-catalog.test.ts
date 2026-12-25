import { describe, expect, it } from 'vitest';
import { appleLookup, catalogItems } from '../src/apple/catalog.ts';

describe('Apple Music metadata', () => {
  it('uses a song id inside album links and the storefront of the URL', () => {
    expect(appleLookup('https://music.apple.com/us/album/example/123?i=456')).toEqual({ id: '456', country: 'us' });
    expect(appleLookup('https://music.apple.com/jp/album/example/123')).toEqual({ id: '123', country: 'jp' });
    expect(appleLookup('123', 'de')).toEqual({ id: '123', country: 'de' });
    expect(() => appleLookup('https://example.com/album/123')).toThrow();
  });
  it('omits the collection header and exposes a public song link', () => {
    const items = catalogItems([{}, { trackId: 123, trackName: 'Sample', artistName: 'A' }], 'jp');
    expect(items).toMatchObject([{ id: '123', url: 'https://music.apple.com/jp/song/123', artist: 'A' }]);
  });
});
