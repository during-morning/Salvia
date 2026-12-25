import { parseArgs } from 'node:util';
import pkg from '../../../package.json' with { type: 'json' };
import type { Item, Task } from '@salvia/core';

const commands = ['search', 'formats', 'download', 'platforms'] as const;
type Command = typeof commands[number];
export interface Request {
  command: Command;
  words: string[];
  format?: string;
  quality?: string;
  index?: number;
  limit?: number;
  output?: string;
  connections?: number;
  country?: string;
  local?: string;
  all: boolean;
  clean: boolean;
  login: boolean;
  demo: boolean;
  json: boolean;
}

export interface Result {
  action?: { type: 'login' | 'official_app' | 'verification'; site: string; url?: string; retry?: string[] };
  items?: Item[];
  tasks?: Task[];
  files?: string[];
  message?: string;
}

export class UsageError extends Error {
  constructor(message: string, readonly items?: Item[]) { super(message); }
}

const help = `Salvia ${pkg.version}  |  直接运行 salvia 进入交互模式

  salvia -platforms                         查看可用平台
  salvia -search [平台] <关键词>             搜索，默认视频
  salvia -search animeko <番剧名>            直接搜索 Animeko 数据源
  salvia -formats [平台] <链接或编号>        列出可选格式
  salvia -download [平台] <链接或编号>       下载单个视频，默认最佳画质
  salvia -download novel <书名> --index 1    选定一本小说，默认 EPUB
  salvia -download apple <链接或编号> --format json  导出歌曲或专辑信息
  salvia -download apple --local <音频文件> --format mp3  转换本地文件
  salvia web [--port 8080]                  启动网页
  salvia '@help'                            查看原有 @ 命令及 --pick 用法

选项
  --json              单个 JSON 对象，适合脚本与 AI Agent
  --limit N           限制搜索结果（1–200）
  --index N           选择合集中的第 N 项或第 N 本书，从 1 开始
  --format VALUE      best、mp4、webm、audio、m4a、mp3、flac、格式 ID、epub、txt
  --quality 1080p     精确选择视频高度，可搭配 --format mp4
  --output DIR        仅本次使用的保存目录
  --connections N     每个视频流的分片连接数（1–32）
  --country cn        Apple Music 目录地区
  --login             视频确需登录时打开支持的登录页，成功后重试一次
  --clean             导出小说时应用净化规则，保留原始缓存
  --all               显示需要登录等不可用的项目
  --demo              使用模拟结果，不会下载真实文件
  --version           版本号

命令也可以写成 search、--search 等形式。退出码 0 成功，1 执行失败，2 参数或选项错误。`;

function numberArg(raw: string | undefined, name: string, max: number) {
  if (raw === undefined) return;
  if (!/^\d+$/.test(raw) || +raw < 1 || +raw > max) throw new UsageError(`--${name} 需要 1 到 ${max} 之间的整数。`);
  return +raw;
}

export function parseRequest(command: Command, args: string[]): Request {
  const str = { type: 'string' } as const;
  const flag = { type: 'boolean', default: false } as const;
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: {
      json: flag, all: flag, demo: flag, login: flag, clean: flag, output: str, format: str, quality: str,
      limit: str, index: str, connections: str, country: str, local: str,
    } });
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const { values: v, positionals: words } = parsed;
  if (command === 'platforms' && words.length) throw new UsageError('用法：salvia -platforms [--json]');
  if (command !== 'platforms' && !words.join(' ').trim()) throw new UsageError('缺少平台、关键词或链接。用 salvia --help 查看示例。');
  if (v.country !== undefined && !/^[a-z]{2}$/i.test(v.country)) throw new UsageError('--country 需要两位地区代码。');
  if (v.quality && !/^(best|[1-9]\d{1,3}p?)$/i.test(v.quality)) throw new UsageError('--quality 需要 best 或画质高度，例如 1080p。');
  for (const [name, value] of Object.entries(v)) {
    if (typeof value === 'string' && !value.trim()) throw new UsageError('--' + name + ' 不能为空。');
    if (value && ['format', 'quality', 'connections', 'output', 'local', 'clean', 'login'].includes(name) && command !== 'download') {
      throw new UsageError('--' + name + ' 仅用于 -download。');
    }
  }
  if (v.limit && command !== 'search') throw new UsageError('--limit 仅用于 -search。');
  if (v.index && command !== 'download' && command !== 'formats') throw new UsageError('--index 仅用于 -download 或 -formats。');
  const demo = v.demo || process.env.SALVIA_DEMO === '1';
  if (demo && (v.local || v.login)) throw new UsageError('--demo 不处理本地文件或登录。');
  return {
    command, words, json: v.json, all: v.all, demo, output: v.output, local: v.local, login: v.login, clean: v.clean,
    format: v.format, quality: v.quality?.toLowerCase(), country: v.country?.toLowerCase(),
    limit: numberArg(v.limit, 'limit', 200), index: numberArg(v.index, 'index', 100000),
    connections: numberArg(v.connections, 'connections', 32),
  };
}

function write(text: string, err = false) {
  return new Promise<void>((resolve, reject) => {
    (err ? process.stderr : process.stdout).write(text + '\n', (e) => e ? reject(e) : resolve());
  });
}

/** No Ink, browser, platform initialization or database for help/version. */
export async function handleAgent(argv: string[]): Promise<number | undefined> {
  const json = argv.includes('--json');
  const args = argv[0] === '--json' ? argv.slice(1) : argv.slice();
  const verb = args.shift() ?? '';
  const command = commands.find((c) => [c, '-' + c, '--' + c].includes(verb));
  const version = ['--version', '-V', '-version'].includes(verb);
  if (version || ['-h', '--help', 'help'].includes(verb) || (command && (args.includes('--help') || args.includes('-h')))) {
    await write(json ? JSON.stringify({ ok: true, version: pkg.version, commands, help: version ? undefined : help }) : version ? pkg.version : help);
    return 0;
  }
  if (!command) {
    if (!json || (verb && !verb.startsWith('-')) || ['-p', '--pick', '--all', '--demo'].includes(verb)) return undefined;
    await write(JSON.stringify({ ok: false, command: verb, code: 2, message: '缺少有效命令。请用 --help 查看用法。', items: [], tasks: [], files: [], demo: false }));
    return 2;
  }
  let result: Result = {};
  let code = 0;
  try {
    const request = parseRequest(command, argv[0] === '--json' ? ['--json', ...args] : args);
    result = await (await import('./actions.ts')).perform(request);
    if (result.action || result.tasks?.some((t) => t.status !== 'done')) code = 1;
  } catch (err) {
    code = err instanceof UsageError ? 2 : 1;
    result = { message: err instanceof Error ? err.message : String(err), items: err instanceof UsageError ? err.items : undefined };
  }
  const { items = [], tasks = [], files = [], message = '' } = result;
  if (json) {
    await write(JSON.stringify({ ok: code === 0, command, code, message, items, tasks, files, action: result.action, demo: args.includes('--demo') || process.env.SALVIA_DEMO === '1' }));
  } else {
    if (message) await write(message, !!code);
    if (items.length) await write(items.map((it, i) =>
      [String(i + 1) + '.', it.title, it.meta, it.locked ? '[不可用]' : '', it.id, it.url].filter(Boolean).join('  ')).join('\n'));
    for (const file of files) await write(file);
  }
  return code;
}
