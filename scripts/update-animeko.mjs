// Package search fields only. No playback scripts, authentication headers or cookies.
import { writeFile } from 'node:fs/promises';

const records = [];
for (const file of ['css1', 'bt1']) {
  const res = await fetch('https://sub.creamycake.org/v1/' + file + '.json', { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error(file + ': HTTP ' + res.status);
  const feed = await res.json();
  if (feed.schemaVersion !== 2 || !feed.mediaSources?.length) throw Error('Unexpected Animeko feed');
  for (const { id, factoryId, arguments: arg } of feed.mediaSources) {
    const c = arg.searchConfig;
    const base = { id, name: arg.name, tier: arg.tier ?? 1 };
    if (factoryId === 'rss') {
      records.push({ ...base, mode: 'rss', url: c.searchUrl });
    } else if (factoryId === 'web-selector') {
      const mode = c.subjectFormatId;
      const selectors = { a: c.selectorSubjectFormatA, indexed: c.selectorSubjectFormatIndexed, 'json-path-indexed': c.selectorSubjectFormatJsonPathIndexed }[mode];
      if (!selectors) throw Error('Unknown selector: ' + id);
      records.push({ ...base, mode, url: c.searchUrl, base: c.rawBaseUrl || undefined, firstWord: c.searchUseOnlyFirstWord,
        names: selectors.selectLists || selectors.selectNames, links: selectors.selectLinks, template: selectors.linkTemplate });
    } else if (factoryId === 'json-api' && c.search.request.method === 'GET') {
      const s = c.search;
      records.push({ ...base, mode: 'json-path-indexed', url: s.request.url.replace('{page}', '1').replace('{pageSize}', String(s.pageSize)),
        names: s.selectItems + s.selectName.slice(1), links: s.selectItems + s.selectId.slice(1), template: s.subjectUrlTemplate.replace('{id}', '{value}') });
    } else {
      console.log('Skipping source requiring custom requests: ' + id);
    }
  }
}
if (records.some((r) => !r.url.includes('{keyword}') || !/^https?:/.test(r.url))) throw Error('Unexpected search URL');
const path = new URL('../packages/platforms/src/animeko/sources.json', import.meta.url);
await writeFile(path, JSON.stringify(records, null, 2) + '\n');
console.log('Packaged', records.length, 'Animeko search sources');
