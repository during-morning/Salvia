import { isMainThread, workerData } from 'node:worker_threads';
import { handleAgent } from './agent.ts';

// The packaged executable re-runs itself for a few internal jobs (it can't run `node -e`), and
// its bundle is also the script of the book-source worker threads.
if (process.env.SALVIA_INTERNAL === 'fetch') {
  (await import('@salvia/novel')).runInternalFetch();
} else if (!isMainThread && (workerData as { salvia?: string } | undefined)?.salvia === 'novel-worker') {
  (await import('@salvia/novel')).startNovelWorker();
} else {
  try {
    const code = await handleAgent(process.argv.slice(2));
    if (code !== undefined) process.exit(code);
    await (await import('./main.tsx')).main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
