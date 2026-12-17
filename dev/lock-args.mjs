import assert from 'node:assert/strict';
const addr = process.argv[2];
assert.ok(addr.startsWith('ckt1'));
const bits = Array.from(addr.slice(4, -6), (c) => {
  const n = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c);
  assert.ok(n >= 0);
  return n.toString(2).padStart(5, '0');
}).join('');
const payload = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
assert.equal(payload.length, 54);
console.log('0x' + payload.subarray(-20).toString('hex'));
