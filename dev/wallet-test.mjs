import { nodes, rpc, until } from './channels.mjs';
import { database } from '../server.mjs';
import { randomBytes } from 'node:crypto';
import worker from '../dist/server/index.js';
import assert from 'node:assert/strict';

const DB = database(':memory:');
const env = {
  DB,
  FIBER_NETWORK: 'fibd',
  FIBER_RPC_URL: 'http://127.0.0.1:' + nodes.pool,
  WALLET_RPC_URL: 'http://127.0.0.1:' + nodes.wallet,
};
const artist = randomBytes(32).toString('hex'),
  creator = randomBytes(32).toString('hex');
async function call(user, path, body, expected = 200) {
  const response = await worker.fetch(
    new Request('http://localhost/api/' + path, {
      headers: { 'X-Relay-Key': user, 'Content-Type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    }),
    env
  );
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data;
}
const draft = {
  creator: '4',
  promoter: '0',
  title: 'Original sound',
  artist: 'Larkim',
  sound: 'https://www.tiktok.com/@boy_larkim/video/7704026948477111570',
  art: 0,
  rights: true,
  days: 1,
  spots: 1,
  a: 'Dance',
  b: 'Footwork',
  brief: 'Test the hook.',
};
async function ready(user, path) {
  return until(async () => {
    await call(user, path + '/check', {});
    const result = await call(user, path);
    return result.campaign.phase === 'funded' && result.campaign;
  });
}
const info = await rpc(nodes.wallet, 'node_info');
async function connected() {
  return (await rpc(nodes.creator, 'list_channels', {})).channels.some(
    (c) => c.pubkey === info.pubkey && c.state.state_name === 'ChannelReady'
  );
}
if (!(await connected())) {
  await rpc(nodes.creator, 'connect_peer', { address: info.addresses[0] });
  await until(async () => (await rpc(nodes.creator, 'list_peers', {})).peers.length >= 2);
  await rpc(nodes.creator, 'open_channel', {
    pubkey: info.pubkey,
    funding_amount: '0x174876e800',
    public: false,
  });
  await until(async () => {
    await rpc(18314, 'generate_block');
    return connected();
  });
}
const path = 'campaigns/' + (await call(artist, 'campaigns', draft)).id;
await call(artist, path + '/fund', {});
const { campaign } = await call(artist, path);
await rpc(nodes.artist, 'send_payment', { invoice: campaign.invoice, max_fee_amount: '0xf4240' });
await ready(artist, path);
await call(artist, path + '/publish', {});
await call(creator, path + '/submit', {
  concept: 'A',
  url: 'https://www.tiktok.com/@demo_fixture/video/7600000000012345678',
  rights: true,
});
const entry = (await call(artist, path)).entries[0].id;
await call(artist, path + '/review', { entry, status: 'approved', checked: true });
await call(creator, path + '/claim', { entry, destination: 'wallet' });
await until(async () => (await call(creator, path + '/sync', { entry })).state === 'paid');
await call(creator, path + '/claim', { entry, destination: 'wallet' });
const balance = async () => (await call(creator, 'me')).wallet.balance;
assert.equal(await balance(), 4e8);
console.log('Verified embedded 4 CKB credit, including duplicate claim.');
const invoice = await rpc(nodes.creator, 'new_invoice', {
  amount: '0x' + (1e8).toString(16),
  currency: 'Fibd',
  expiry: '0xe10',
  description: 'Test withdrawal',
});
const hash = invoice.invoice.data.payment_hash;
await call(creator, 'wallet/withdraw', { amount: '2', invoice: invoice.invoice_address }, 400);
await call(creator, 'wallet/withdraw', { amount: '1', invoice: invoice.invoice_address });
await call(creator, 'wallet/withdraw', { amount: '1', invoice: invoice.invoice_address }, 409);
await until(async () => (await call(creator, 'wallet/sync', { hash })).state === 'paid');
assert.equal((await rpc(nodes.creator, 'get_invoice', { payment_hash: hash })).status, 'Paid');
assert.equal(await balance(), 3e8);
console.log('Verified 1 CKB received on external node, wrong amount and repeated withdrawal refused.');
const second = 'campaigns/' + (await call(creator, 'campaigns', { ...draft, creator: '3' })).id;
await call(creator, second + '/fund', { source: 'wallet' });
assert.equal(await balance(), 0);
const funded = await ready(creator, second);
assert.equal(funded.wallet_state, 'paid');
assert.equal((await rpc(nodes.pool, 'get_invoice', { payment_hash: funded.deposit_hash })).status, 'Paid');
assert.equal(await balance(), 0);
console.log('Verified 3 CKB reuse for a new campaign. Remaining balance 0 CKB.');
DB.close();
