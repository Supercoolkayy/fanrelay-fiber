import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rpc, nodes } from './channels.mjs';

const proof = JSON.parse(await readFile('assets/proof.json', 'utf8'));
assert.equal(proof.network, 'Fibd');
assert.equal(
  proof.genesis,
  (await rpc(18314, 'get_header_by_number', '0x0')).hash,
  'This proof belongs to a different local chain. Record a new run.'
);
const channels = (await rpc(nodes.pool, 'list_channels', {})).channels;
for (const role of ['artist', 'creator', 'promoter', 'wallet']) {
  const expected = proof.channels[role];
  assert.equal((await rpc(nodes[role], 'node_info')).pubkey, expected.pubkey);
  assert.ok(channels.some((c) => c.channel_outpoint === expected.outpoint && c.pubkey === expected.pubkey));
}
assert.equal(new Set(proof.payments.map((p) => p.hash)).size, 3);
assert.deepEqual(
  proof.payments.map((p) => [p.from, p.to, p.amount]),
  [
    ['artist', 'pool', 5],
    ['pool', 'wallet', 4],
    ['pool', 'wallet', 1],
  ]
);
for (const p of proof.payments) {
  const args = { payment_hash: p.hash };
  const [sender, receiver] = await Promise.all([
    rpc(nodes[p.from], 'get_payment', args),
    rpc(nodes[p.to], 'get_invoice', args),
  ]);
  assert.equal(sender.payment_hash, p.hash);
  assert.equal(receiver.invoice.data.payment_hash, p.hash);
  assert.equal(receiver.invoice.currency, 'Fibd');
  assert.equal(Number(receiver.invoice.amount), p.amount * 1e8);
  assert.equal(sender.status, 'Success');
  assert.equal(receiver.status, 'Paid');
  assert.equal(p.status, sender.status);
  assert.equal(p.received, receiver.status);
  console.log(p.label, p.amount + ' test CKB', sender.status, receiver.status);
}
