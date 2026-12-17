import { cycle, station } from './settler.mjs';
import { createApp, database } from '../server.mjs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { randomBytes, createPublicKey, verify, generateKeyPairSync } from 'node:crypto';
const DB = database(':memory:');
const initial = { ...JSON.parse(station), slot: randomBytes(8).toString('hex') };
const env = { DB, FIBER_STATION: JSON.stringify(initial) };
const server = createApp(env);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
try {
  const [artist, creator, promoter] = [0, 1, 2].map(() => randomBytes(32).toString('hex'));
  async function call(key, path, body, status = 200) {
    const r = await fetch(base + '/api/' + path, {
      headers: { 'x-relay-key': key, 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json();
    assert.equal(r.status, status, JSON.stringify(data));
    return data;
  }
  const draft = {
    title: 'Test',
    artist: 'Artist',
    a: 'Chorus',
    b: 'Hook',
    brief: 'Dance on the first downbeat',
    rights: true,
    creator: '4',
    promoter: '1',
    sample: true,
    art: 0,
    days: 1,
    spots: 1,
  };
  const path = 'campaigns/' + (await call(artist, 'campaigns', draft)).id;
  await call(artist, 'settle', { op: 'pull' }, 403);
  await call(artist, path + '/fund', { source: 'test' }, 503);
  await cycle(base);
  await call(artist, path + '/fund', { source: 'test' });
  env.FIBER_STATION = JSON.stringify({ ...initial, draining: true });
  const drained = await call(artist, 'health');
  assert.equal(drained.online, false);
  assert.equal(drained.unsettled, 1);
  env.FIBER_STATION = JSON.stringify({ ...initial, slot: '0101010101010101' });
  assert.equal(await cycle(base), 0);
  env.FIBER_STATION = JSON.stringify(initial);
  await call(artist, path + '/fund', { source: 'test' }, 409);
  await call(artist, path + '/publish', {}, 409);
  await cycle(base);
  assert.equal((await call(artist, path)).campaign.phase, 'funded');
  await call(artist, path + '/publish', {});
  const ref = (await call(promoter, path + '/refer', {})).code;
  await call(creator, path + '/submit', { ref, concept: 'A', example: true, rights: true });
  const entry = (await call(artist, path)).entries[0].id;
  await call(artist, path + '/review', { status: 'approved', checked: true, entry });
  for (const role of [creator, promoter, creator]) await call(role, path + '/claim', { entry });
  assert.equal((await call(creator, 'me')).wallet.balance, 0);
  assert.equal(await cycle(base), 2);
  assert.equal(await cycle(base), 0);
  for (const [role, amount] of [
    [creator, 4e8],
    [promoter, 1e8],
  ]) {
    const { wallet } = await call(role, 'me');
    assert.equal(wallet.balance, amount);
    const { receipt, payload, signature, publicKey } = await call(role, 'receipts/' + wallet.history[0].hash);
    assert.equal(receipt.amount, amount);
    assert(
      verify(
        'sha256',
        Buffer.from(payload),
        { key: createPublicKey({ key: publicKey, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64')
      )
    );
  }
  const next = 'campaigns/' + (await call(creator, 'campaigns', { ...draft, promoter: '0' })).id;
  await call(creator, next + '/fund', { source: 'wallet' });
  assert.equal((await call(creator, 'me')).wallet.balance, 0);
  await cycle(base);
  assert.equal((await call(creator, next)).campaign.phase, 'funded');
  const previousPayment = (await call(promoter, 'me')).wallet.history[0].hash;
  const fresh = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' });
  env.FIBER_STATION = JSON.stringify({
    ...initial,
    publicKey: fresh,
    slot: randomBytes(8).toString('hex'),
    previous: [initial],
  });
  assert.equal((await call(artist, 'health')).online, false);
  await assert.rejects(cycle(base), /403/);
  assert.deepEqual((await call(promoter, 'receipts/' + previousPayment)).publicKey, initial.publicKey);
  console.log('Station pause, job isolation, key retirement and historical receipts passed.');
  console.log(
    'Funding, role-specific payouts, reuse, receipt signatures, stopped worker and duplicate attempts all passed.'
  );
} finally {
  server.close();
  DB.close();
}
