import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { installAll } from '@salvia/app';
import { loadConfig } from '@salvia/core';
import { runFfmpeg } from '@salvia/media';
import { videoSource } from '@salvia/video';
import { perform } from '../src/actions.ts';
import { parseRequest } from '../src/agent.ts';

it('asks for a supported login when the requested resolution is locked', async () => {
  installAll();
  const list = vi.spyOn(videoSource('bilibili')!, 'list').mockResolvedValue({
    title: 'Sample', current: 0,
    entries: [{ id: 'test-login-required', title: 'Example', async resolve() {
      return { title: 'Example', duration: 1, headers: {}, formats: [],
        locked: [{ label: '1080P', reason: '登录后可下载', site: 'bili' }] };
    } }],
  });
  try {
    const result = await perform(parseRequest('download', ['bilibili', 'BV1234567890', '--quality', '1080p', '--json']));
    expect(result.action).toMatchObject({ type: 'login', site: 'bilibili' });
    expect(result.files).toBeUndefined();
  } finally {
    list.mockRestore();
  }
});

it('resolves, downloads and muxes a local fixture through the non-interactive video commands', async () => {
  installAll();
  const previousDirectory = loadConfig().downloadDir;
  const dir = await mkdtemp(join(tmpdir(), 'salvia-agent-video-'));
  const streams = new Map<string, Buffer>();
  const ranges: string[] = [];
  const server = createServer((req, res) => {
    const data = streams.get(req.url!)!;
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
    if (!range) return res.writeHead(400).end();
    const start = Number(range[1]);
    const end = Number(range[2]);
    ranges.push(req.url!);
    res.writeHead(206, { 'content-range': `bytes ${start}-${end}/${data.length}` });
    res.end(data.subarray(start, end + 1));
  });
  try {
    const video = join(dir, 'test.mp4');
    const audio = join(dir, 'test.m4a');
    await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
    await runFfmpeg(['-f', 'lavfi', '-i', 'anullsrc=cl=stereo', '-t', '1', '-c:a', 'aac', audio]);
    streams.set('/video', await readFile(video));
    streams.set('/audio', await readFile(audio));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('no port');
    const stream = (path: string, codec: string) => ({
      url: 'http://127.0.0.1:' + address.port + path, codec, backups: [], bandwidth: 10000, size: streams.get(path)!.length,
    });
    vi.spyOn(videoSource('youtube')!, 'list').mockResolvedValue({
      title: 'Sample', current: 0,
      entries: [{ id: 'test-agent-local', title: 'Sample', async resolve() {
        return { title: 'Sample', duration: 1, headers: {}, formats: [
          { id: 'test', label: '120p', ext: 'mp4', height: 120, video: stream('/video', 'avc1'), audio: stream('/audio', 'aac') },
        ] };
      } }],
    });
    const words = ['youtube', 'x0123456789'];
    const formats = await perform(parseRequest('formats', words));
    expect(formats.items).toMatchObject([{ id: 'f:test', format: { height: 120, ext: 'mp4' } }]);
    expect(ranges).toHaveLength(0);
    const result = await perform(parseRequest('download', [...words, '--quality', '120p', '--format', 'mp4', '--connections', '2', '--output', dir]));
    expect(result.tasks).toMatchObject([{ status: 'done' }]);
    expect(result.files).toEqual([join(dir, 'Sample.mp4')]);
    expect(ranges.sort()).toEqual(['/audio', '/video']);
    expect(loadConfig().downloadDir).toBe(previousDirectory);
    await runFfmpeg(['-i', result.files![0]!, '-map', '0:v', '-map', '0:a', '-f', 'null', '-']);
    const local = await perform(parseRequest('download', ['apple', '--local', audio, '--output', dir, '--format', 'mp3']));
    expect((await readFile(local.files![0]!)).length).toBeGreaterThan(1000);
  } finally {
    vi.restoreAllMocks();
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
