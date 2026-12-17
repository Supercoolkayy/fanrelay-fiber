import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { rpc } from './channels.mjs';

const folder = 'data/contest/';
const production = 'https://fanrelay-fiber.abdulkareemoyeneye.chatgpt.site';
const source = JSON.parse(readFileSync(folder + 'identity.json', 'utf8'));
const key = createPrivateKey(readFileSync(folder + 'signer.pem'));
const ports = { pool: 19427, artist: 19437, wallet: 19467 };
const limits = {
  fund: ['artist', 'pool'],
  reuse: ['wallet', 'pool'],
  creator: ['pool', 'wallet'],
  promoter: ['pool', 'wallet'],
};
const store = new DatabaseSync(folder + 'payments.db');
store.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS journal(ticket TEXT PRIMARY KEY,kind TEXT,amount INTEGER,hash TEXT UNIQUE,invoice TEXT,sent INTEGER DEFAULT 0,acked INTEGER DEFAULT 0);`);
const pub = JSON.parse(readFileSync(folder + 'verify.json', 'utf8'));
export const station = JSON.stringify({ publicKey: pub, genesis: source.genesis });
function requireValue(value) {
  if (!value) throw new Error('Invalid station state');
}
async function confirmStation() {
  const genesis = (await rpc(19314, 'get_header_by_number', '0x0')).hash;
  requireValue(genesis === source.genesis);
  requireValue((await rpc(ports.pool, 'node_info')).pubkey === source.pool);
  const channels = (await rpc(ports.pool, 'list_channels', {})).channels;
  for (const role of ['wallet', 'artist']) {
    const expected = source.channels[role];
    const info = await rpc(ports[role], 'node_info');
    requireValue(info.pubkey === expected.pubkey);
    const channel = channels.find(
      (c) => c.pubkey === expected.pubkey && c.channel_outpoint === expected.outpoint
    );
    requireValue(channel?.state?.state_name === 'ChannelReady');
    if (!(await rpc(ports[role], 'list_peers', {})).peers.length) {
      const address = (await rpc(ports.pool, 'node_info')).addresses.find((a) =>
        a.startsWith('/ip4/127.0.0.1/')
      );
      if (address) await rpc(ports[role], 'connect_peer', { address });
      throw new Error('Restoring local channel.');
    }
  }
}
async function post(base, message) {
  requireValue(base === production || /^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(base));
  const body = JSON.stringify({ ...message, genesis: source.genesis, at: Date.now() });
  const signature = sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const r = await fetch(base + '/api/settle', {
    method: 'POST',
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
    headers: { 'content-type': 'application/json', 'x-fanrelay-signature': signature },
  });
  if (!r.ok) throw new Error('Station returned HTTP ' + r.status);
  return r.json();
}
const find = (ticket) => store.prepare('SELECT * FROM journal WHERE ticket=?').get(ticket);
async function fulfill(base, { ticket, kind, amount }) {
  requireValue(
    /^job-(?:[a-f0-9]{16}-)?[a-f0-9]{32}$/.test(ticket) &&
      Object.hasOwn(limits, kind) &&
      Number.isSafeInteger(amount) &&
      amount >= 1 &&
      amount <= 5000000000
  );
  const [payer, payee] = limits[kind];
  const from = ports[payer],
    to = ports[payee];
  let row = find(ticket);
  if (!row) {
    const invoice = await rpc(to, 'new_invoice', {
      amount: '0x' + amount.toString(16),
      currency: 'Fibd',
      expiry: '0xe10',
      description: 'FanRelay ' + ticket,
    });
    const hash = invoice.invoice.data.payment_hash;
    requireValue(
      invoice.invoice_address.startsWith('fibd') &&
        invoice.invoice.currency === 'Fibd' &&
        Number(invoice.invoice.amount) === amount
    );
    store
      .prepare('INSERT OR IGNORE INTO journal(ticket,kind,amount,hash,invoice) VALUES(?,?,?,?,?)')
      .run(ticket, kind, amount, hash, invoice.invoice_address);
    row = find(ticket);
  }
  requireValue(row.kind === kind && row.amount === amount);
  const args = { payment_hash: row.hash };
  if (!row.sent) {
    const parsed = (await rpc(from, 'parse_invoice', { invoice: row.invoice })).invoice;
    requireValue(
      parsed.currency === 'Fibd' && Number(parsed.amount) === amount && parsed.data.payment_hash === row.hash
    );
    if (store.prepare('UPDATE journal SET sent=1 WHERE ticket=? AND sent=0').run(ticket).changes) {
      // Persist before sending. A lost response can only trigger a status lookup.
      await rpc(from, 'send_payment', { invoice: row.invoice, max_fee_amount: '0x0' });
    }
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const payment = await rpc(from, 'get_payment', args);
    const incoming = await rpc(to, 'get_invoice', args);
    requireValue(
      payment.payment_hash === row.hash &&
        incoming.invoice.data.payment_hash === row.hash &&
        incoming.invoice.currency === 'Fibd' &&
        Number(incoming.invoice.amount) === amount
    );
    if (payment.status === 'Success' && incoming.status === 'Paid') {
      const ack = await post(base, {
        op: 'receipt',
        network: 'Fibd',
        ticket,
        kind,
        amount,
        hash: row.hash,
        payer: payment.status,
        receiver: incoming.status,
        channel: source.channels[payer === 'pool' ? payee : payer].outpoint,
      });
      requireValue(ack.accepted === row.hash);
      store.prepare('UPDATE journal SET acked=1 WHERE ticket=?').run(ticket);
      console.log(new Date().toISOString(), kind, amount / 1e8, row.hash);
      return;
    }
    if (payment.status === 'Failed') throw new Error('Failed payment needs review.');
    await wait(150);
  }
}
export async function cycle(base = production, heartbeat = true) {
  await confirmStation();
  const result = await post(base, { op: 'pull', heartbeat });
  requireValue(Array.isArray(result.jobs) && result.jobs.length <= 12);
  for (const job of result.jobs) {
    try {
      await fulfill(base, job);
    } catch (error) {
      console.warn('Held for reconciliation', job.ticket?.slice(0, 12), error.name);
    }
  }
  return result.jobs.length;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const deadline = process.argv[2] === '--service' ? Infinity : Date.parse(process.argv[2]);
  let beat = 0,
    failures = 0;
  while (Date.now() < deadline) {
    try {
      const ping = Date.now() - beat > 25000;
      const count = await cycle(production, ping);
      if (ping) beat = Date.now();
      if (failures || !beat) console.log('Connected.');
      failures = 0;
      await wait(count ? 600 : 2100);
    } catch (err) {
      if (!(failures++ % 10)) console.warn(new Date().toISOString(), 'Paused', err.message?.slice(0, 100));
      await wait(6000);
    }
  }
}
