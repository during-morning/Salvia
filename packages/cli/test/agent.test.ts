import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { parseRequest, UsageError } from '../src/agent.ts';
import { perform, selectFormat } from '../src/actions.ts';

const home = mkdtempSync(join(tmpdir(), 'salvia-agent-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const entry = fileURLToPath(new URL('../bin/salvia.mjs', import.meta.url));
const cli = async (...args: string[]) => {
  const result = await promisify(execFile)(process.execPath, [entry, ...args], {
    env: { ...process.env, SALVIA_HOME: home }, timeout: 25000, windowsHide: true,
  }).catch((err: { code: number; stdout: string }) => err);
  return { exit: 'code' in result ? result.code : 0, body: JSON.parse(result.stdout) };
};

describe('agent commands', () => {
  it('preserves quoted inputs, aliases and per-run limits', () => {
    expect(parseRequest('download', ['yt', 'x0123456789', '--connections', '12', '--quality', '720p', '--output', 'my videos']))
      .toMatchObject({ words: ['yt', 'x0123456789'], connections: 12, quality: '720p', output: 'my videos' });
  });
  it.each([['--connections', '0'], ['--connections', '33'], ['--index', '1.5'], ['--quality', '0p'], ['--typo']])(
    'rejects invalid %s %s', (...args) => {
      expect(() => parseRequest('download', ['yt', 'x0123456789', ...args])).toThrow(UsageError);
    },
  );
  it('selects exact available formats and never silently picks a locked item or a whole playlist', () => {
    const items = [
      { id: 'all:best', title: 'all' },
      { id: 'f:1', title: 'a', locked: { reason: 'locked' }, format: { height: 2160, ext: 'mp4', audioOnly: false } },
      { id: 'f:2', title: 'b', format: { height: 1080, ext: 'webm', audioOnly: false } },
      { id: 'f:3', title: 'c', format: { height: 720, ext: 'mp4', audioOnly: false } },
      { id: 'f:4', title: 'd', format: { ext: 'm4a', audioOnly: true } },
    ];
    expect(selectFormat(items)?.id).toBe('f:2');
    expect(selectFormat(items, 'mp4', '720p')?.id).toBe('f:3');
    expect(selectFormat(items, 'f:3')?.id).toBe('f:3');
    expect(selectFormat(items, 'audio')?.id).toBe('f:4');
    expect(selectFormat(items, 'mp4', '1080p')).toBeUndefined();
    expect(selectFormat(items, 'best', '2160p')).toBeUndefined();
    expect(selectFormat(items, 'all:best')).toBeUndefined();
  });
  it('requires a matching platform even in demo mode', async () => {
    await expect(perform(parseRequest('download', ['youtube', 'https://www.bilibili.com/video/BV1234567890', '--demo']))).rejects.toThrow(UsageError);
  });
  it('returns an official login destination without claiming a download', async () => {
    const res = await perform(parseRequest('download', ['spotify', 'https://open.spotify.com/track/example']));
    expect(res.action).toMatchObject({ type: 'official_app', site: 'spotify' });
    expect(res.files).toBeUndefined();
  });
  it('refuses remote Apple Music audio, while preserving user-supplied local files', async () => {
    await expect(perform(parseRequest('download', ['apple', '123', '--format', 'mp3']))).resolves.toMatchObject({
      action: { type: 'official_app', site: 'apple', url: 'https://music.apple.com/cn/song/123' },
    });
    const src = join(home, 'sample.m4a');
    writeFileSync(src, Buffer.from([1, 3, 5]));
    const req = parseRequest('download', ['apple', '--local', src, '--output', join(home, 'out')]);
    const result = await perform(req);
    expect(readFileSync(result.files![0]!)).toEqual(readFileSync(src));
    await expect(perform(req)).rejects.toMatchObject({ code: 'EEXIST' });
  });
  it('returns a single JSON value, and signals usage errors with exit code 2', async () => {
    expect(await cli('-search', '--json')).toMatchObject({ exit: 2, body: { code: 2, command: 'search', ok: false, items: [] } });
    expect(await cli('--json', '--search', 'youtube', 'two words', '--limit', '1', '--demo'))
      .toMatchObject({ exit: 0, body: { command: 'search', ok: true, items: [{ id: 'demo0' }] } });
    expect(await cli('-download', 'yt', 'x0123456789', '--demo', '--format', 'm4a', '--json'))
      .toMatchObject({ exit: 0, body: { files: [], demo: true, tasks: [{ status: 'done' }] } });
  }, 60000);
});
