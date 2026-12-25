import { resolve, join, parse } from 'node:path';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { appleCatalog, createSession, installAll } from '@salvia/app';
import { loadConfig, parseTarget, registry, resolvePlatform, type Item, type Session } from '@salvia/core';
import { toAudio, type AudioFormat } from '@salvia/media';
import { UsageError, type Request, type Result } from './agent.ts';
import { waitTasks } from './script.ts';

function splitTarget(words: string[]) {
  const [head = '', ...rest] = words;
  const name = head.toLowerCase();
  const platform = resolvePlatform('video', name) ?? resolvePlatform('music', name)
    ?? (['video', 'music', 'novel', 'anime', 'douyin'].includes(name) || /^animeko(?::[\w-]+)?$/.test(name) ? name : undefined);
  return { platform, input: (platform ? rest : words).join(' ').trim() };
}

function platforms(): Result {
  const items: (Item & { actions: string[]; aliases?: string[] })[] = [
    { id: 'video', title: '视频', meta: '搜索', actions: ['search'] },
    { id: 'music', title: '音乐', meta: '搜索', actions: ['search'] },
    { id: 'novel', title: '小说', meta: '搜索、EPUB、TXT', actions: ['search', 'formats', 'download'] },
    { id: 'anime', title: '番剧', meta: '搜索', actions: ['search'] },
    { id: 'animeko', title: 'Animeko', meta: '番剧来源搜索', actions: ['search'] },
    { id: 'douyin', title: '抖音', meta: '视频链接、格式、下载', actions: ['formats', 'download'] },
  ];
  for (const p of registry.platforms) {
    if (items.some((item) => item.id === p.id) || p.id === 'all') continue;
    items.push({
      id: p.id, title: p.name, aliases: p.aliases,
      actions: p.type === 'video' || p.id === 'apple' ? ['search', 'formats', 'download'] : ['search'],
      meta: p.type === 'video' ? '搜索、格式、下载' : p.id === 'apple' ? '搜索、目录 JSON、本地音频转换' : '音乐搜索',
    });
  }
  return { items };
}

export function selectFormat(items: Item[], format = 'best', quality = 'best'): Item | undefined {
  const height = quality === 'best' ? undefined : parseInt(quality, 10);
  return items.find((item) => {
    const f = item.format;
    if (!f || item.locked || item.disabled || (height && height !== f.height)) return false;
    if (format === 'best') return !f.audioOnly;
    if (format === 'audio') return f.audioOnly;
    return item.id === format || f.ext === format.toLowerCase();
  });
}

function rows(session: Session, all: boolean) {
  const view = session.view();
  if (view.status.tone === 'error') throw new Error(view.status.text);
  return view.items.filter((it) => all || !it.locked);
}

async function localAudio(source: string, directory: string, format = 'original'): Promise<Result> {
  const input = resolve(source);
  const { name, ext } = parse(input);
  if (!/^\.(mp3|m4a|aac|flac|aiff?|wav|ogg|opus)$/i.test(ext) || !(await stat(input)).isFile()) {
    throw new UsageError('请提供本地无 DRM 音频文件。');
  }
  if (!['original', 'mp3', 'm4a', 'flac', 'opus', 'ogg'].includes(format)) throw new UsageError('不支持的音频格式。');
  const out = join(directory, name + (format === 'original' ? ext : '.' + format));
  await mkdir(directory, { recursive: true });
  if (format === 'original' || ext.toLowerCase() === '.' + format) {
    await copyFile(input, out, constants.COPYFILE_EXCL);
  } else {
    const temp = await mkdtemp(join(directory, '.salvia-'));
    try {
      const converted = join(temp, 'converted.' + format);
      await toAudio(input, converted, format as AudioFormat);
      await copyFile(converted, out, constants.COPYFILE_EXCL);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  return { files: [out] };
}

async function apple(req: Request, input: string): Promise<Result> {
  if (req.index || req.quality || req.connections) throw new UsageError('Apple Music 目录不支持视频或序号参数。');
  const dir = req.output ? resolve(req.output) : loadConfig().downloadDir;
  if (req.local) {
    if (input) throw new UsageError('--local 只接受一个本地文件。');
    return localAudio(req.local, dir, req.format);
  }
  if (!input) throw new UsageError('请输入要搜索的歌名、Apple Music 链接或编号。');
  if (req.command === 'search') {
    const items = await appleCatalog(input, false, req.limit ?? 25, req.country);
    return { items, message: 'Apple Music 目录及官方链接' };
  }
  if (req.command === 'formats') return { items: [{ id: 'json', title: '曲目或专辑信息（无音频）' }] };
  if (req.format !== 'json') {
    const parsed = parseTarget(input, 'apple');
    if (parsed?.site !== 'apple') throw new UsageError('需要 Apple Music 歌曲或专辑链接，或歌曲编号。');
    const url = /^\d+$/.test(input) ? 'https://music.apple.com/' + (req.country ?? 'cn') + '/song/' + input : parsed.input;
    if (!url.startsWith('https://')) throw new UsageError('请使用 HTTPS 链接。');
    return {
      action: { type: 'official_app', site: 'apple', url },
      message: '请在 Apple Music 官方应用登录，用有权限的账号离线保存。Salvia 可用 --format json 导出曲目信息，或用 --local 转换自己的无 DRM 文件。',
      items: [{ id: 'apple', title: 'Apple Music', url }],
    };
  }
  const items = await appleCatalog(input, true, 200, req.country);
  if (!items.length) throw new Error('该地区目录中没有找到歌曲。');
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'apple-' + items[0]!.id + '.json');
  await writeFile(file, JSON.stringify(items, null, 2) + '\n', { flag: 'wx' });
  return { files: [file], message: '已导出曲目信息，不含音频。' };
}

async function loginPrompt(req: Request, session: Session, site: string, reason: string): Promise<Result> {
  const id = registry.loginId(site);
  if (!id || /人机验证/.test(reason)) return { action: { type: 'verification', site }, message: reason };
  if (!req.login) {
    return {
      message: reason + '。请由用户在浏览器登录。重新执行下载时添加 --login，或先运行 salvia \'@login ' + id + '\'。',
      action: { type: 'login', site: id, retry: ['@login ' + id] },
    };
  }
  await session.input('@login ' + id);
  if (session.view().status.tone !== 'ok') throw new Error(session.view().status.text);
  return perform({ ...req, login: false });
}

export async function perform(req: Request): Promise<Result> {
  installAll();
  if (req.command === 'platforms') return platforms();
  const { platform: explicit, input } = splitTarget(req.words);
  const platform = explicit ?? (req.command !== 'search' && parseTarget(input)?.site === 'apple' ? 'apple' : undefined);
  if (req.clean && platform !== 'novel') throw new UsageError('--clean 仅用于小说导出。');
  if (req.local && platform !== 'apple') throw new UsageError('--local 用法：salvia -download apple --local <本地音频文件>');
  if (req.country && platform !== 'apple') throw new UsageError('--country 仅用于 Apple Music。');
  if (platform === 'apple' && !req.demo) return apple(req, input);
  if (!input) throw new UsageError('请在平台名后输入关键词、链接或编号。');
  if (req.command === 'download' && !req.demo) {
    const target = parseTarget(input, platform);
    if (target?.kind === 'music' && target.site && /^https:\/\//.test(target.input)
      && (!platform || platform === 'music' || platform === target.site || (platform === 'qq-music' && target.site === 'qq'))) {
      return {
        action: { type: 'official_app', site: target.site, url: target.input },
        message: '请在音乐平台官方应用中登录，根据账号权限离线保存。',
        items: [{ id: target.site, title: '官方链接', url: target.input }],
      };
    }
  }
  const session = createSession(req.demo);
  session.setDownloadOptions({ directory: req.output ? resolve(req.output) : undefined, connections: req.connections, cleanNovel: req.clean || undefined });
  try {
    if (req.command === 'search') {
      if (platform === 'douyin') throw new UsageError('抖音仅支持链接解析。');
      const target = !platform ? 'video' : platform.startsWith('animeko') ? 'anime:' + platform : resolvePlatform('video', platform) ? 'video:' + platform :
        resolvePlatform('music', platform) ? 'music:' + platform : platform;
      await session.input('@' + target + ' ' + input);
      const items = rows(session, req.all).filter((it) => !it.id.startsWith('all:')).slice(0, req.limit);
      return { items, message: '返回 ' + items.length + ' 项' };
    }

    let selected: Item | undefined;
    if (platform === 'novel' && !req.demo) {
      if (req.connections || req.quality) throw new UsageError('小说不支持视频参数。');
      if (!req.index) throw new UsageError('请先 -search novel 搜索，再用 --index N 指定书目。');
      await session.input('@novel ' + input);
      const book = rows(session, false)[req.index - 1];
      if (!book) throw new UsageError('书目序号超出范围。');
      await session.pick(book.id);
      const formats = rows(session, false).filter((it) => ['epub', 'txt'].includes(it.id));
      if (req.command === 'formats') return { items: formats };
      selected = formats.find((it) => it.id === (req.format ?? 'epub'));
      if (!selected) throw new UsageError('小说格式可选 epub 或 txt。', formats);
    } else {
      const target = parseTarget(input, platform === 'video' ? undefined : platform);
      if (!target?.site || target.kind !== 'video' || !['youtube', 'bilibili', 'douyin'].includes(target.site)
        || (platform && platform !== 'video' && target.site !== platform)) {
        throw new UsageError('需要与平台相符的视频链接或编号。用 -platforms 查看支持的操作。');
      }
      await session.input('@parse:' + target.site + ' ' + input);
      const status = session.view().status;
      if (status.tone === 'error' && /登录|人机验证/.test(status.text)) {
        return await loginPrompt(req, session, target.site, status.text);
      }
      let items = rows(session, req.all);
      const entries = items.filter((it) => it.id.startsWith('e:') || it.id.startsWith('dy:'));
      if (entries.length) {
        if (!req.index && req.command === 'formats') return { items: entries, message: '请用 --index N 选择一项。' };
        const item = req.index ? entries[req.index - 1] : undefined;
        if (!item || item.locked || item.disabled) throw new UsageError('请用 --index N 指定一个可用的合集项目。', entries);
        await session.pick(item.id);
        items = rows(session, req.all);
      } else if (req.index) throw new UsageError('当前链接未返回可选择的合集，请移除 --index。');
      const formats = items.filter((it) => it.format || it.locked);
      selected = selectFormat(formats, req.format, req.quality);
      const locked = session.view().items.find((it) => it.locked && (
        it.id === req.format || (req.quality && req.quality !== 'best' && it.title.includes(String(parseInt(req.quality, 10)))) ||
        !formats.some((f) => f.format)
      ));
      if (!selected && locked?.locked && req.command === 'download' && !req.demo) {
        return await loginPrompt(req, session, locked.locked.site ?? target.site, locked.locked.reason);
      }
      if (!formats.length) throw new Error('该链接没有可用的视频格式。');
      if (req.command === 'formats') return { items: formats, message: session.view().status.text };
      if (!selected) throw new UsageError('没有符合条件的可用格式。请从返回的格式中选择。', formats);
    }

    await session.pick(selected.id);
    rows(session, false);
    if (!session.queue.list().length) throw new Error('没有生成下载任务。');
    const tasks = await waitTasks(session, () => session.queue.list(), req.json);
    const failed = tasks.find((t) => t.status !== 'done');
    return {
      tasks,
      files: tasks.flatMap((t) => t.outputPath && t.kind !== 'demo' ? [t.outputPath] : []),
      message: failed ? failed.error ?? failed.status : req.demo ? '已完成模拟下载，未写入文件。' : '下载完成',
    };
  } finally {
    session.dispose();
  }
}
