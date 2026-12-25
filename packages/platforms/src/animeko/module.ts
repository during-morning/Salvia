import { load } from 'cheerio';
import { JSONPath } from 'jsonpath-plus';
import { getText, type Context, type PickItem, type SalviaModule } from '@salvia/core';
import { ANIME_SOURCES, type AnimeOffers } from '@salvia/anime';
import sources from './sources.json' with { type: 'json' };

interface Source {
  id: string;
  name: string;
  mode: string;
  tier: number;
  url: string;
  names?: string;
  links?: string;
  template?: string;
  base?: string;
  firstWord?: boolean;
}
interface Hit { title: string; url: string; source: string }

function pageUrl(raw: string, base: string) {
  if (!raw || raw.startsWith('#')) return;
  try {
    const u = new URL(raw, base);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
  } catch { /* ignore malformed entries */ }
}

/** Only parse title and landing page. Subscriptions cannot inject JavaScript into the app. */
export function animekoHits(s: Source, text: string): Hit[] {
  const hits = new Map<string, Hit>();
  const add = (name: string, value?: string) => {
    const title = name?.replace(/\s+/g, ' ').trim();
    if (!title || !value) return;
    const href = s.template ? s.template.replace('{value}', encodeURIComponent(value)) : value;
    const url = pageUrl(href, s.base || s.url);
    if (url && !hits.has(url)) hits.set(url, { title, url, source: s.name });
  };
  if (s.mode === 'json-path-indexed') {
    const json = JSON.parse(text);
    const get = (path: string) => JSONPath({ json, path, eval: false }) as unknown[];
    const names = get(s.names!);
    const values = get(s.links!);
    names.forEach((name, i) => { if (typeof name === 'string' && values[i] != null) add(name, String(values[i])); });
  } else if (s.mode === 'rss') {
    const $ = load(text, { xml: true });
    $('item').each((_, item) => {
      const row = $(item);
      const link = [row.find('guid').text(), row.find('link').text()].find((v) => /^https?:\/\//.test(v));
      add(row.find('title').text(), link);
    });
  } else {
    const $ = load(text);
    const links = $(s.links || s.names!);
    $(s.names!).each((i, el) => {
      const title = $(el).text().trim() || $(el).attr('title') || '';
      add(title, links.eq(i).attr('href'));
    });
  }
  return [...hits.values()].slice(0, 20);
}

async function query(s: Source, q: string, signal: AbortSignal) {
  const keyword = s.firstWord ? q.trim().split(/\s+/)[0]! : q.trim();
  const url = s.url.replaceAll('{keyword}', encodeURIComponent(keyword));
  const text = await getText(url, { signal, timeout: 5000, retries: 0 });
  return animekoHits(s, text);
}

async function search(ctx: Context, keyword: string, id?: string): Promise<AnimeOffers> {
  const selected = sources.filter((s) => id ? s.id === id : s.tier <= 2);
  if (!selected.length) throw new Error('未知 Animeko 数据源，请用 @animeko 查看。');
  const replies = await Promise.allSettled(selected.map((s) => query(s, keyword, ctx.signal)));
  const groups = replies.flatMap((r) => r.status === 'fulfilled' && r.value.length ? [r.value] : []);
  const items: PickItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    for (const group of groups) {
      const hit = group[i];
      if (!hit || seen.has(hit.url)) continue;
      seen.add(hit.url);
      items.push({
        id: 'page:' + items.length, title: hit.title, url: hit.url, meta: hit.source,
        cells: [hit.title, hit.source], external: true, pick: () => ctx.status(hit.url, 'idle'),
      });
    }
  }
  const summary = `Animeko · ${items.length} 个结果，${groups.length}/${selected.length} 个来源有结果`;
  return { items, summary };
}

export const animekoModule: SalviaModule = {
  id: 'animeko',
  setup(api) {
    api.command({
      name: 'animeko', usage: '@animeko（列出内置番剧搜索源）',
      run(_, ctx) {
        ctx.status(`Animeko · ${sources.length} 个搜索源，使用 @anime:animeko 关键词 搜索`, 'idle');
        ctx.items(sources.map((s) => ({ id: s.id, title: s.name, meta: '@anime:animeko:' + s.id + ' 关键词' })));
      },
    });
    api.provide(ANIME_SOURCES, {
      id: 'animeko', name: 'Animeko', aliases: sources.map((s) => 'animeko:' + s.id),
      async offers(title, ctx) {
        const keyword = title.names.find(Boolean) || ctx.intent.input;
        if (ctx.intent.platform) return search(ctx, keyword, ctx.intent.platform.split(':')[1]?.toLowerCase());
        // Avoid sending every ordinary Bangumi query to many extra sites.
        return { items: [{ id: 'search', title: '用 Animeko 搜索 ' + keyword, pick: async () => {
          ctx.status('搜索 Animeko 数据源');
          const result = await search(ctx, keyword);
          ctx.items(result.items);
          ctx.status(result.summary!, result.items.length ? 'idle' : 'error');
        } }] };
      },
    });
  },
};
