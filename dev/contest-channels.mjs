import { rpc, until } from './channels.mjs';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
const dir = 'data/contest/';
const node = await rpc(19427, 'node_info');
const channels = {};
for (const [role, port] of [
  ['artist', 19437],
  ['wallet', 19467],
]) {
  const other = await rpc(port, 'node_info');
  const ready = async () =>
    (await rpc(19427, 'list_channels', {})).channels.find(
      (c) => c.pubkey === other.pubkey && c.state.state_name === 'ChannelReady'
    );
  let c = await ready();
  if (!c) {
    if (!(await rpc(port, 'list_peers', {})).peers.length)
      await rpc(port, 'connect_peer', { address: node.addresses[0] });
    await until(async () => (await rpc(port, 'list_peers', {})).peers.length);
    if (!(await rpc(port, 'list_channels', {})).channels.length) {
      await rpc(port, 'open_channel', {
        pubkey: node.pubkey,
        funding_amount: '0x' + (50000 * 1e8).toString(16),
        public: false,
      });
    }
    c = await until(async () => {
      await rpc(19314, 'generate_block');
      return ready();
    }, 95);
    await wait(1200);
  }
  channels[role] = { pubkey: other.pubkey, outpoint: c.channel_outpoint };
  console.log(role, c.state.state_name);
}
const genesis = (await rpc(19314, 'get_header_by_number', '0x0')).hash;
const spec = { genesis, pool: node.pubkey, channels };
if (existsSync(dir + 'identity.json') && JSON.stringify(spec) !== readFileSync(dir + 'identity.json', 'utf8'))
  throw new Error('Network identity changed.');
writeFileSync(dir + 'identity.json', JSON.stringify(spec));
if (!existsSync(dir + 'signer.pem')) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  writeFileSync(dir + 'signer.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
    flag: 'wx',
  });
  writeFileSync(dir + 'verify.json', JSON.stringify(publicKey.export({ format: 'jwk' })), { flag: 'wx' });
}
console.log('Local test-only channel identity checked.');
