import { setTimeout as wait } from 'node:timers/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const nodes = { pool: 18427, artist: 18437, creator: 18447, promoter: 18457, wallet: 18467 };
export async function rpc(port, method, ...params) {
  const response = await fetch('http://127.0.0.1:' + port, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (data.error) throw new Error(method + ' ' + data.error.message);
  return data.result;
}
export async function until(check, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const result = await check();
    if (result) return result;
    await wait(550);
  }
  throw new Error('Timed out waiting for the local Fiber network.');
}
export async function openChannels() {
  const channels = {};
  const pool = await rpc(nodes.pool, 'node_info');
  for (const role of ['artist', 'creator', 'promoter', 'wallet']) {
    const port = nodes[role];
    const other = await rpc(port, 'node_info');
    const ready = async () =>
      (await rpc(nodes.pool, 'list_channels', {})).channels.find(
        (c) => c.pubkey === other.pubkey && c.state.state_name === 'ChannelReady'
      );
    let channel = await ready();
    if (!channel) {
      await rpc(port, 'connect_peer', { address: pool.addresses[0] });
      await until(async () => (await rpc(port, 'list_peers', {})).peers.length);
      await rpc(port, 'open_channel', { pubkey: pool.pubkey, funding_amount: '0x174876e800', public: false });
      channel = await until(async () => {
        await rpc(18314, 'generate_block');
        return ready();
      });
      await wait(850);
    }
    channels[role] = { pubkey: other.pubkey, outpoint: channel.channel_outpoint };
  }
  return channels;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  console.log(await openChannels());
