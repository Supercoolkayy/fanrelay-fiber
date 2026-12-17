import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createApp, database } from '../server.mjs';
import { cycle, station } from './settler.mjs';

// Keep a separate ledger for each private chain and station identity.
const identity = JSON.parse(station);
const DB = database('data/contest/preview-' + identity.genesis.slice(2, 18) + '.db');
const server = createApp({ DB, FIBER_STATION: station });
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());
try {
  server.listen(Number(process.env.PORT || 4191), '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  await cycle(base);
  console.log('FanRelay on your private Fiber devnet:', base);
  console.log('Use the same browser profile throughout the run. Press Ctrl+C to stop.');
  while (!stop.signal.aborted) {
    await wait(1200);
    if (stop.signal.aborted) break;
    try {
      await cycle(base);
    } catch (error) {
      console.warn('Waiting for the local Fiber nodes.', error.message);
      await wait(4000);
    }
  }
} finally {
  await new Promise((done) => server.close(done));
  DB.close();
}
