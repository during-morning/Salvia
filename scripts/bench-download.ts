// npm run bench:download — only loopback traffic, deterministic test data.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { downloadFile } from '../packages/media/src/segment.ts';

const dir = await mkdtemp(join(tmpdir(), 'salvia-bench-'));
const data = Buffer.alloc(32 * 1024 * 1024);
for (let i = 0; i < data.length; i++) data[i] = i % 251;
let requests = 0;
const server = createServer((req, res) => {
  requests++;
  const range = req.url === '/range' && req.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
  const from = range ? Number(range[1]) : 0;
  const to = range ? Number(range[2]) : data.length - 1;
  setTimeout(() => {
    if (range) res.setHeader('Content-Range', `bytes ${from}-${to}/${data.length}`);
    res.writeHead(range ? 206 : 200, { 'Content-Length': to - from + 1 });
    res.end(data.subarray(from, to + 1));
  }, 35);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw Error('No test port');
  for (const mode of ['range', 'stream']) {
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      requests = 0;
      const file = join(dir, 'test.bin');
      const start = performance.now();
      await downloadFile(`http://127.0.0.1:${addr.port}/${mode}`, file, {
        signal: AbortSignal.timeout(30000), connections: 16,
      });
      if (i) times.push(Math.round(performance.now() - start));
      if (!(await readFile(file)).equals(data)) throw Error('Download mismatch');
      await rm(file);
    }
    const medianMs = times.sort((a, b) => a - b)[2]!;
    console.log({ mode, requests, medianMs, MiBps: +(32000 / medianMs).toFixed(1), times });
  }
} finally {
  server.close();
  await rm(dir, { recursive: true, force: true });
}
