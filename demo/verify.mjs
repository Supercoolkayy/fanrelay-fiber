import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const load = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const records = JSON.parse(load('receipts.json'));
const payments = [['fund', 5], ['creator', 4], ['promoter', 1], ['reuse', 4]];
assert.equal(records.length, payments.length);

// Verify the application signatures locally. The station itself witnessed the Fiber node states.
const key = createPublicKey({ key: records[0].publicKey, format: 'jwk' });
const hashes = new Set();
for (const [index, record] of records.entries()) {
  const [kind, amount] = payments[index];
  assert.deepEqual(record.publicKey, records[0].publicKey);
  assert(verify('sha256', Buffer.from(record.payload), { key, dsaEncoding: 'ieee-p1363' },
    Buffer.from(record.signature, 'base64')), 'Bad signature for ' + kind);
  const receipt = JSON.parse(record.payload);
  assert.deepEqual(receipt, record.receipt);
  assert.equal(receipt.genesis, records[0].receipt.genesis);
  assert.equal(receipt.kind, kind);
  assert.equal(receipt.amount, amount * 100_000_000);
  assert.equal(receipt.network, 'Fibd');
  assert.equal(receipt.payer, 'Success');
  assert.equal(receipt.receiver, 'Paid');
  assert.match(receipt.hash, /^0x[a-f0-9]{64}$/);
  assert(!hashes.has(receipt.hash), 'Repeated payment');
  hashes.add(receipt.hash);
  console.log(kind, amount, 'test CKB', receipt.hash);
}
assert.match(load('results.csv'), /"approved","referral","4","1","paid","paid","fiber-devnet"/);
console.log('Four signed transfers and both campaign payouts checked.');
