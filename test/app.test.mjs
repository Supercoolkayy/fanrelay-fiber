import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from '../server.mjs';
import worker from '../dist/server/index.js';
import { createServer } from 'node:http';
import { once } from 'node:events';
const brief = {
  creator: '4',
  promoter: '1',
  title: 'Test song',
  artist: 'Demo',
  brief: 'Film a dance.',
  a: 'Dance',
  b: 'Flip',
  art: 0,
  spots: 1,
  days: 1,
  listed: true,
  rights: true,
  song: 'https://open.spotify.com/track/abc',
  sound: 'https://vt.tiktok.com/ZSpUTHYWA/',
};
const post = (n, ref) => ({
  url: 'https://www.tiktok.com/@user/video/7350010000' + n + '?share=1',
  concept: 'B',
  rights: true,
  ref,
});
function setup(t, config = {}) {
  const DB = database(':memory:');
  t.after(() => DB.close());
  const query = async (member, path, body, status = 200) => {
    const req = new Request('https://localhost/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-relay-key': member.repeat(64), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await worker.fetch(req, { DB, ...config });
    const data = await result.json();
    assert.equal(result.status, status, JSON.stringify(data));
    return data;
  };
  return { query, DB };
}
async function launch(query, overrides = {}) {
  const { id } = await query('a', 'campaigns', { ...brief, ...overrides });
  const path = 'campaigns/' + id;
  await query('a', path + '/fund', {});
  await query('a', path + '/publish', {});
  return path;
}
test('draft privacy, funding gate, unlisted sharing, pause and recovery', async (t) => {
  const { query } = setup(t);
  const path = 'campaigns/' + (await query('a', 'campaigns', { ...brief, listed: false })).id;
  await query('d', path, null, 404);
  await query('a', path + '/publish', {}, 409);
  await query('c', path + '/fund', {}, 403);
  await query('a', path + '/fund', {});
  await query('a', path + '/publish', {});
  assert.equal((await query('e', 'feed')).campaigns.length, 0);
  assert.equal((await query('c', path)).campaign.owner, undefined);
  await query('a', path + '/pause', {});
  await query('c', path + '/submit', post(1), 409);
  await query('a', path + '/resume', {});
  await query('c', path + '/submit', post(1));
});
test('referral attribution, video uniqueness, authorization, caps and idempotent payouts', async (t) => {
  const { query, DB } = setup(t);
  const path = await launch(query);
  assert.equal((await query('b', 'feed')).campaigns.length, 1);
  const { code } = await query('b', path + '/refer', {});
  assert.equal((await query('b', path + '/refer', {})).code, code);
  await query('a', path + '/submit', post(0), 403);
  await query('b', path + '/submit', post(0, code), 400);
  await query('c', path + '/submit', post(1, code));
  await query('c', path + '/submit', post(2), 409);
  await query('d', path + '/submit', { ...post(1), url: post(1).url.replace('@user', '@someone') }, 409);
  await query('d', path + '/submit', post(2));
  const entry = (await query('c', 'me')).entries[0].id;
  const other = (await query('d', 'me')).entries[0].id;
  assert.equal((await query('b', 'me')).entries[0].url, undefined);
  assert.equal((await query('f', path)).entries.length, 0);
  const approve = { status: 'approved', entry, checked: true };
  await query('b', path + '/claim', { entry }, 409);
  await query('b', path + '/review', approve, 403);
  await query('a', path + '/review', approve);
  await query('a', path + '/review', { ...approve, entry: other }, 409);
  await query('a', path + '/claim', { entry }, 403);
  await Promise.all(['c', 'b', 'c', 'b'].map((role) => query(role, path + '/claim', { entry })));
  assert.equal(DB.prepare('SELECT count(*) AS n FROM claims').bind().first().n, 2);
  const result = (await query('a', path)).entries.find((e) => e.id === entry);
  assert.equal(result.creator_state, 'paid');
  assert.equal(result.promoter_state, 'paid');
  assert.equal((await query('b', 'feed')).campaigns.length, 0);
});
test('safe links, exact pricing and review feedback with replacement entry', async (t) => {
  const { query } = setup(t);
  for (const patch of [
    { creator: '0.000000001' },
    { promoter: '-1' },
    { sound: 'https://tiktok.com.example.org/music' },
    { rights: false },
    { spots: 4, creator: '10000' },
  ])
    await query('a', 'campaigns', { ...brief, ...patch }, 400);
  const path = await launch(query, { promoter: '0', creator: '0.00000001' });
  await query('b', path + '/refer', {}, 400);
  await query('c', path + '/submit', post(4));
  const { entries, campaign } = await query('a', path);
  assert.equal(campaign.budget, 1);
  await query('a', path + '/review', { status: 'rejected', entry: entries[0].id, feedback: 'Wrong sound' });
  assert.equal((await query('c', 'me')).entries[0].feedback, 'Wrong sound');
  await query('c', path + '/submit', post(5));
  assert.equal((await query('c', 'me')).entries.length, 2);
});
test('Fiber rejects wrong invoices and reconciles uncertainty without resending', async (t) => {
  const h = (n) => '0x' + n.repeat(64);
  const invoice = (n, amount) => ({
    currency: 'Fibd',
    amount: '0x' + (amount * 1e8).toString(16),
    data: { attrs: [], payment_hash: h(n) },
  });
  let sends = 0,
    paid = false;
  const node = createServer(async (req, res) => {
    let raw = '';
    for await (const b of req) raw += b;
    const {
      id,
      method,
      params: [p],
    } = JSON.parse(raw);
    if (method === 'send_payment') {
      sends++;
      res.writeHead(503).end();
      return;
    }
    const result = {
      new_invoice: { invoice: invoice('a', 5), invoice_address: 'fibd' + 'a'.repeat(45) },
      get_invoice: { invoice: invoice('a', 5), status: paid ? 'Paid' : 'Open' },
      parse_invoice: { invoice: invoice('c', p.invoice?.endsWith('1') ? 1 : 4) },
      get_payment: { payment_hash: h('c'), status: 'Success' },
    }[method];
    res.end(JSON.stringify({ id, result }));
  });
  node.listen(0, '127.0.0.1');
  await once(node, 'listening');
  t.after(() => node.close());
  const { query } = setup(t, {
    FIBER_NETWORK: 'fibd',
    FIBER_RPC_URL: 'http://127.0.0.1:' + node.address().port,
  });
  const path = 'campaigns/' + (await query('a', 'campaigns', brief)).id;
  await query('a', path + '/fund', {});
  await query('a', path + '/check', {});
  await query('a', path + '/publish', {}, 409);
  paid = true;
  await query('a', path + '/check', {});
  await query('a', path + '/publish', {});
  await query('c', path + '/submit', post(7));
  const entry = (await query('a', path)).entries[0].id;
  await query('a', path + '/review', { entry, status: 'approved', checked: true });
  await query('c', path + '/claim', { entry, invoice: 'fibd' + '1'.repeat(30) }, 400);
  const body = { entry, invoice: 'fibd' + '4'.repeat(30) };
  assert.equal((await query('c', path + '/claim', body)).state, 'sending');
  assert.equal((await query('c', path + '/sync', { entry })).state, 'paid');
  assert.equal((await query('c', path + '/claim', body)).state, 'paid');
  assert.equal(sends, 1);
});

test('wallet balance belongs to its profile and cannot fund two drafts concurrently', async (t) => {
  const { query, DB: store } = setup(t);
  const path = await launch(query, { song: '' });
  const { code } = await query('b', path + '/refer', {});
  await query('c', path + '/submit', post(4, code));
  const entry = (await query('a', path)).entries[0].id;
  await query('a', path + '/review', { entry, status: 'approved', checked: true });
  const receive = (user) => query(user, path + '/claim', { entry, destination: 'wallet' });
  await Promise.all([receive('b'), receive('c'), receive('c')]);
  const balance = async (member) => (await query(member, 'me')).wallet.balance;
  assert.equal(await balance('b'), 1e8);
  assert.equal(await balance('c'), 4e8);
  assert.equal(await balance('a'), 0);
  assert.equal(await balance('d'), 0);
  const campaigns = await Promise.all([0, 1].map(() => query('c', 'campaigns', { ...brief, promoter: '0' })));
  const results = await Promise.allSettled(
    campaigns.map(async ({ id }) => {
      const res = await worker.fetch(
        new Request('https://localhost/api/campaigns/' + id + '/fund', {
          method: 'POST',
          headers: { 'x-relay-key': 'c'.repeat(64), 'content-type': 'application/json' },
          body: JSON.stringify({ source: 'wallet' }),
        }),
        { DB: store }
      );
      return res.status;
    })
  );
  assert.deepEqual(results.map((r) => r.value).sort(), [200, 409]);
  assert.equal(await balance('c'), 0);
  assert.equal(await balance('b'), 1e8);
  await query('c', 'wallet/withdraw', { amount: '1' }, 403);
});

test('walkthrough supports seeking, suffix ranges and invalid offsets', async () => {
  const get = (range, method = 'GET') =>
    worker.fetch(
      new Request('https://localhost/assets/walkthrough.mp4', { method, headers: range ? { range } : {} }),
      {}
    );
  const full = await get();
  const bytes = new Uint8Array(await full.arrayBuffer());
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  const head = await get(null, 'HEAD');
  assert.equal(head.headers.get('content-length'), String(bytes.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  for (const [range, start, end] of [
    ['bytes=4-19', 4, 19],
    ['bytes=-15', bytes.length - 15, bytes.length - 1],
    ['bytes=53-', 53, bytes.length - 1],
  ]) {
    const response = await get(range);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + bytes.length);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes.slice(start, end + 1));
  }
  const invalid = await get('bytes=' + bytes.length + '-');
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + bytes.length);
});

test('approving a direct submission does not create a promoter liability', async (t) => {
  const { query } = setup(t);
  const path = await launch(query, { promoter: '0' });
  await query('b', path + '/refer', {}, 400);
  await query('c', path + '/submit', post(61));
  const {
    entries: [entry],
  } = await query('a', path);
  await query('a', path + '/review', { entry: entry.id, status: 'approved', checked: true });
  await query('c', path + '/claim', { entry: entry.id });
  const creator = await query('c', 'me');
  assert.equal(creator.wallet.balance, 400000000);
  assert.equal(creator.entries[0].referred, false);
  assert.equal((await query('b', 'me')).entries.length, 0);
});
