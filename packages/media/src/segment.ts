import { createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { HttpError, UA, proxiedFetch, settingNumber } from '@salvia/core';

export interface DownloadOptions {
  headers?: Record<string, string>;
  signal: AbortSignal;
  onProgress?: (done: number, total: number | undefined, speed: number) => void;
  /**
   * Largest piece per ranged request; default 10 MiB (keeps YouTube from throttling a single long
   * stream). Pieces are smaller for smaller files, so every connection gets work.
   */
  chunkSize?: number;
  /** Parallel ranged requests; default 16 (sites cap each connection, not the total). */
  connections?: number;
  /** Other URLs serving the same file (CDN mirrors): pieces are spread over all of them. */
  mirrors?: string[];
  /** Known content length, skips probing. */
  size?: number;
}

interface PartMeta {
  size: number;
  chunk: number;
  done: number[];
  /** Bytes already written for unfinished chunks, so a resume continues mid-chunk. */
  partial?: Record<string, number>;
}

/**
 * Download `url` to `dest`. Uses parallel Range requests when the server allows them, writes into
 * `dest.part` and remembers finished chunks in `dest.part.json`, so a paused or failed download
 * resumes where it stopped. Returns the final size.
 */
export async function downloadFile(url: string, dest: string, opts: DownloadOptions): Promise<number> {
  await mkdir(dirname(dest), { recursive: true });
  const headers = { 'user-agent': UA, ...opts.headers };
  const probeResult = opts.size === undefined ? await probe(url, headers, opts.signal) : opts.size;
  const size = typeof probeResult === 'number' ? probeResult : undefined;
  const done = await stat(dest).then((s) => s.size, () => -1);
  if (size !== undefined && done === size) return size;

  const meter = new Meter(opts.onProgress, size);
  try {
    if (typeof probeResult !== 'number') {
      await single(probeResult, dest, opts.signal, meter);
    } else if (probeResult > 0) {
      try {
        await ranged(url, dest, probeResult, headers, opts, meter);
      } catch (err) {
        // A provider's size hint does not imply the server accepts Range requests.
        if (!(err instanceof NoRange) || opts.signal.aborted) throw err;
        meter.reset();
        await single(await proxiedFetch(url, { headers, signal: opts.signal }), dest, opts.signal, meter);
      }
    } else {
      await single(await proxiedFetch(url, { headers, signal: opts.signal }), dest, opts.signal, meter);
    }
  } finally {
    meter.stop();
  }
  return (await stat(dest)).size;
}

class NoRange extends Error {}

/** If Range is ignored the response is already the complete file, so stream it directly. */
async function probe(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<number | Response> {
  const res = await proxiedFetch(url, { headers: { ...headers, range: 'bytes=0-0' }, signal });
  if (res.status === 200) return res;
  await res.body?.cancel();
  if (res.status === 206) {
    const total = Number(res.headers.get('content-range')?.match(/^bytes 0-0\/(\d+)$/i)?.[1]);
    if (Number.isSafeInteger(total) && total > 0) return total;
    return proxiedFetch(url, { headers, signal });
  }
  throw new HttpError(res.status, url);
}

async function single(res: Response, dest: string, signal: AbortSignal, meter: Meter) {
  if (res.status !== 200 || !res.body) throw new HttpError(res.status, res.url);
  const len = Number(res.headers.get('content-length'));
  if (len) meter.total = len;
  const part = `${dest}.part`;
  // A prior partial ranged download no longer describes this stream.
  await rm(`${part}.json`, { force: true });
  const body = Readable.fromWeb(res.body as never);
  body.on('data', (b: Buffer) => meter.add(b.length));
  await pipeline(body, createWriteStream(part), { signal });
  await rename(part, dest);
}

async function ranged(
  url: string,
  dest: string,
  size: number,
  headers: Record<string, string>,
  opts: DownloadOptions,
  meter: Meter,
) {
  const connections = opts.connections ?? (settingNumber('connections') || CONNECTIONS);
  if (!Number.isInteger(connections) || connections < 1 || connections > 64) throw new RangeError('连接数须为 1 到 64。');
  const chunk = chunkFor(size, connections, opts.chunkSize ?? MAX_CHUNK);
  const count = Math.ceil(size / chunk);
  const urls = [url, ...(opts.mirrors ?? []).filter((m) => m && m !== url)];
  const part = `${dest}.part`;
  const metaPath = `${part}.json`;
  const span = (i: number) => Math.min(chunk, size - i * chunk);

  let meta: PartMeta = { size, chunk, done: [] };
  try {
    const saved = JSON.parse(await readFile(metaPath, 'utf8')) as PartMeta;
    const partSize = await stat(part).then((s) => s.size, () => -1);
    if (saved.size === size && Number.isSafeInteger(saved.chunk) && saved.chunk > 0 && saved.chunk === chunk && partSize >= 0 && partSize <= size) {
      saved.done = saved.done.filter((i) => i >= 0 && i < count && i * chunk + span(i) <= partSize);
      saved.partial = Object.fromEntries(Object.entries(saved.partial ?? {}).filter(([i, n]) => +i >= 0 && +i < count && +i * chunk + n <= partSize));
      meta = saved;
    }
  } catch {
    // fresh start
  }
  const finished = new Set(meta.done);
  const got = new Map<number, number>();
  for (const i of finished) meter.add(span(i), true);
  for (const [k, n] of Object.entries(meta.partial ?? {})) {
    const i = Number(k);
    if (finished.has(i) || !(n > 0)) continue;
    got.set(i, Math.min(n, span(i)));
    meter.add(got.get(i)!, true);
  }

  const fh: FileHandle = await open(part, finished.size || got.size ? 'r+' : 'w');
  let saving = Promise.resolve();
  let saveError: unknown;
  let lastSave = 0;
  const persist = (force = false) => {
    if (!force && Date.now() - lastSave < 1000) return;
    lastSave = Date.now();
    meta.done = [...finished];
    meta.partial = Object.fromEntries([...got].filter(([i]) => !finished.has(i)));
    const snapshot = JSON.stringify(meta);
    saving = saving.then(() => writeFile(metaPath, snapshot)).catch((err) => { saveError = err; });
  };

  const stop = new AbortController();
  const signal = AbortSignal.any([opts.signal, stop.signal]);
  let next = 0;
  const worker = async () => {
    while (next < count) {
      signal.throwIfAborted();
      const i = next++;
      if (finished.has(i)) continue;
      await fetchChunk(urls, fh, i, i * chunk, span(i), got, headers, signal, meter, persist);
      finished.add(i);
      got.delete(i);
      persist();
    }
  };

  const workers = Array.from({ length: Math.min(connections, count) }, worker);
  try {
    await Promise.all(workers);
  } catch (err) {
    stop.abort();
    // Let every writer flush its last bytes before snapshotting or closing the shared file.
    await Promise.allSettled(workers);
    persist(true);
    throw err;
  } finally {
    try {
      await saving;
      if (saveError) throw saveError;
    } finally {
      await fh.close();
    }
  }
  await rename(part, dest);
  await rm(metaPath, { force: true });
}

const CONNECTIONS = 16;
const MAX_CHUNK = 10 * 1024 * 1024;
const MIN_CHUNK = 1024 * 1024;
/** Received bytes are written in batches of this size rather than per network packet. */
const WRITE_BATCH = 1024 * 1024;

/**
 * Use 2 MiB pieces when each connection can get one. Keep smaller files parallel
 * and limit long downloads to about four rounds, subject to the site's cap.
 */
export function chunkFor(size: number, connections: number, max: number): number {
  const min = size >= connections * MIN_CHUNK * 2 ? MIN_CHUNK * 2 : MIN_CHUNK;
  return Math.min(max, Math.max(min, Math.ceil(size / (connections * 4))));
}

/**
 * Fetch chunk `i` into place. Bytes that reached the file stay valid, so retries and resumes
 * continue from `got[i]` instead of starting the chunk over.
 */
async function fetchChunk(
  urls: string[],
  fh: FileHandle,
  i: number,
  start: number,
  length: number,
  got: Map<number, number>,
  headers: Record<string, string>,
  signal: AbortSignal,
  meter: Meter,
  persist: () => void,
) {
  for (let attempt = 0; ; attempt++) {
    const offset = got.get(i) ?? 0;
    if (offset >= length) return;
    // Pieces rotate over the mirrors; a retry moves on to the next one.
    const url = urls[(i + attempt) % urls.length]!;
    try {
      const range = `bytes=${start + offset}-${start + length - 1}`;
      const res = await proxiedFetch(url, { headers: { ...headers, range }, signal });
      if (res.status !== 206 || !res.body) {
        await res.body?.cancel();
        if (res.status === 200) throw new NoRange();
        throw new HttpError(res.status, url, `分段下载失败 HTTP ${res.status}`);
      }
      const responseRange = res.headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\//i);
      if (!responseRange || Number(responseRange[1]) !== start + offset || Number(responseRange[2]) !== start + length - 1) {
        await res.body.cancel();
        throw new Error('服务器返回的下载分段与请求不符。');
      }
      let written = offset;
      let batch: Uint8Array[] = [];
      let batched = 0;
      const flush = async () => {
        if (!batched) return;
        // Scatter/gather avoids copying an entire batch to a second buffer.
        const { bytesWritten } = await fh.writev(batch, start + written);
        if (bytesWritten !== batched) throw new Error('分段写入不完整。');
        written += bytesWritten;
        batch = [];
        batched = 0;
        got.set(i, written);
        persist();
      };
      try {
        for await (const buf of res.body as AsyncIterable<Uint8Array>) {
          const n = Math.min(buf.length, length - written - batched);
          if (n <= 0) break;
          batch.push(n === buf.length ? buf : buf.subarray(0, n));
          batched += n;
          meter.add(n);
          if (batched >= WRITE_BATCH) await flush();
        }
      } finally {
        // Keep what arrived, even when the connection broke: a retry continues after it.
        await flush();
      }
      if (written < length) throw new Error(`分段不完整 ${written}/${length}`);
      return;
    } catch (err) {
      if (signal.aborted || err instanceof NoRange || attempt >= 3 || (err instanceof HttpError && err.status === 403 && attempt >= 1)) throw err;
      if (urls.length === 1 || attempt > 0) await delay(500 * 2 ** attempt, undefined, { signal });
    }
  }
}

/** Tracks bytes and reports progress with a smoothed speed, at most every 250ms. */
class Meter {
  private bytes = 0;
  private speed = 0;
  private lastBytes = 0;
  private lastAt = Date.now();
  private timer: NodeJS.Timeout;

  constructor(
    private readonly cb: DownloadOptions['onProgress'],
    public total: number | undefined,
  ) {
    this.timer = setInterval(() => this.tick(), 250);
  }

  /** `resumed` bytes count toward progress but not speed. */
  add(n: number, resumed = false): void {
    this.bytes += n;
    if (resumed) this.lastBytes += n;
  }

  reset(): void {
    this.bytes = this.lastBytes = this.speed = 0;
    this.lastAt = Date.now();
  }

  private tick(): void {
    const now = Date.now();
    const inst = ((this.bytes - this.lastBytes) * 1000) / Math.max(1, now - this.lastAt);
    this.speed = this.speed ? this.speed * 0.7 + inst * 0.3 : inst;
    this.lastBytes = this.bytes;
    this.lastAt = now;
    this.cb?.(this.bytes, this.total, Math.max(0, this.speed));
  }

  stop(): void {
    clearInterval(this.timer);
    this.tick();
  }
}
