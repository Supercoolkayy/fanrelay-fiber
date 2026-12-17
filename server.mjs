import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import worker from './dist/server/index.js';

export function database(filename) {
  const store = new DatabaseSync(filename);
  store.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL');
  if (!store.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campaigns'").get()) {
    store.exec(readFileSync(new URL('./drizzle/0001_songs.sql', import.meta.url), 'utf8'));
  }
  if (!store.prepare("SELECT name FROM sqlite_master WHERE type='view' AND name='wallet_ledger'").get()) {
    store.exec(
      'BEGIN IMMEDIATE;\n' +
        readFileSync(new URL('./drizzle/0002_wallet.sql', import.meta.url), 'utf8') +
        '\nCOMMIT;'
    );
  }
  if (!store.prepare("SELECT name FROM sqlite_master WHERE type='view' AND name='fiber_queue'").get()) {
    store.exec(
      'BEGIN IMMEDIATE;\n' +
        readFileSync(new URL('./drizzle/0003_fiber.sql', import.meta.url), 'utf8') +
        '\nCOMMIT;'
    );
  }
  return {
    close: () => store.close(),
    prepare(sql) {
      const query = store.prepare(sql);
      return {
        bind(...params) {
          return {
            first: () => query.get(...params) ?? null,
            all: () => ({ results: query.all(...params) }),
            run: () => ({ meta: query.run(...params) }),
          };
        },
      };
    },
  };
}
export function createApp(env) {
  return createServer(async (request, response) => {
    try {
      const body = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 12500) {
          response.writeHead(413).end();
          return;
        }
        body.push(chunk);
      }
      const url = 'http://localhost' + request.url;
      const headers = new Headers(request.headers);
      headers.set('cf-connecting-ip', request.socket.remoteAddress);
      const result = await worker.fetch(
        new Request(url, {
          method: request.method,
          headers,
          body: length ? Buffer.concat(body) : undefined,
        }),
        env
      );
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      response.writeHead(500).end();
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  mkdirSync('data', { recursive: true });
  const port = Number(process.env.PORT || 4190);
  const env = {
    DB: database(process.env.RELAY_DB || 'data/campaigns.db'),
    FIBER_NETWORK: process.env.FIBER_NETWORK,
    FIBER_STATION: process.env.FIBER_STATION,
    FIBER_RPC_URL: process.env.FIBER_RPC_URL,
    FIBER_AUTH: process.env.FIBER_AUTH,
    WALLET_RPC_URL: process.env.WALLET_RPC_URL,
    WALLET_AUTH: process.env.WALLET_AUTH,
  };
  createApp(env).listen(port, '127.0.0.1', () => console.log('FanRelay Fiber http://127.0.0.1:' + port));
}
