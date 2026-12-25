import { getJson, type Item } from '@salvia/core';

// Public catalog metadata only. Never expose preview or stream URLs in agent output.
interface CatalogEntry {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  trackViewUrl?: string;
}

export function catalogItems(results: CatalogEntry[], country: string): Item[] {
  return results.flatMap((t) => {
    if (!t.trackId || !t.trackName) return [];
    const url = t.trackViewUrl?.startsWith('https://music.apple.com/')
      ? t.trackViewUrl
      : 'https://music.apple.com/' + country + '/song/' + t.trackId;
    return [{
      id: String(t.trackId),
      title: t.trackName,
      url,
      meta: [t.artistName, t.collectionName].filter(Boolean).join(' · '),
      artist: t.artistName,
      album: t.collectionName,
      durationMs: t.trackTimeMillis,
    }];
  });
}

export function appleLookup(target: string, country?: string) {
  if (/^\d+$/.test(target)) return { id: target, country: country ?? 'cn' };
  const url = new URL(target);
  if (url.protocol !== 'https:' || !['music.apple.com', 'itunes.apple.com'].includes(url.hostname)) {
    throw new Error('请提供 Apple Music 歌曲或专辑链接。');
  }
  const id = url.searchParams.get('i') ?? url.pathname.match(/\/(?:song|album)\/(?:[^/]+\/)?(?:id)?(\d+)\/?$/)?.[1];
  if (!id || !/^\d+$/.test(id)) throw new Error('无法识别歌曲或专辑编号。');
  return { id, country: country ?? url.pathname.match(/^\/([a-z]{2})\//i)?.[1] ?? 'cn' };
}

export async function appleCatalog(input: string, lookup: boolean, limit: number, country?: string) {
  const query = lookup ? appleLookup(input, country) : { term: input, country: country ?? 'cn' };
  const result = await getJson<{ results: CatalogEntry[] }>('https://itunes.apple.com/' + (lookup ? 'lookup' : 'search'), {
    query: { ...query, entity: 'song', limit },
    timeout: 12000, retries: 1,
  });
  return catalogItems(result.results, query.country).slice(0, limit);
}
