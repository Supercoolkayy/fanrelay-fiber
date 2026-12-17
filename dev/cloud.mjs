/** Single-host, private native test CKB station. No mainnet or inbound service. */
import { randomBytes, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { rpc } from './channels.mjs';

process.umask(0o077);
const script = (name) => fileURLToPath(new URL('./' + name, import.meta.url));
const data = resolve('data/contest');
const install = resolve(process.env.FANRELAY_BIN || '/opt/fanrelay');
const read = (f) => readFileSync(f, 'utf8');
const write = (f, text) => writeFileSync(f, text, { mode: 0o600, flag: 'wx' });
const config = [
  ['fanrelay', 19427],
  ['artist', 19437],
  ['wallet', 19467],
];
const program = (name) => resolve(install, name + (process.platform === 'win32' ? '.exe' : ''));
const run = process.argv[2];

function initialize() {
  // Refuse to create a second identity or overwrite a partially set up host.
  assert(!existsSync(data), 'A station directory already exists');
  const fixtures = resolve(install, 'tests').replaceAll('\\', '/');
  const original = read(fixtures + '/nodes/deployer/dev.toml');
  const keys = [...original.matchAll(/private key: ([a-f0-9]{64})/g)].map((m) => m[1]);
  assert.equal(keys.length, 2);
  assert(original.includes('5_198_735_037_00000000') && original.includes('[params]'));
  let spec = original
    .replaceAll('../../deploy/contracts', fixtures + '/deploy/contracts')
    .replace('5_198_735_037_00000000', '5_198_135_037_00000000');
  for (const i of [1, 2, 3]) {
    const fixture = fixtures + '/nodes/' + i + '/ckb/';
    const address = read(fixture + 'wallet').trim();
    const args = execFileSync(process.execPath, [script('lock-args.mjs'), address], {
      encoding: 'utf8',
    }).trim();
    assert(/^0x[0-9a-f]{40}$/.test(args));
    spec = spec.replace(
      '[params]',
      `[[genesis.issued_cells]]
capacity = 200_000_00000000
lock.code_hash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
lock.args = "${args}"
lock.hash_type = "type"

[params]`
    );
    if (i === 3) keys.push(read(fixture + 'plain_key').trim());
  }
  mkdirSync(data, { recursive: true, mode: 0o700 });
  write(data + '/password', randomBytes(32).toString('hex'));
  write(data + '/slot', randomBytes(8).toString('hex'));
  const chain = data + '/chain';
  mkdirSync(chain);
  execFileSync(program('ckb'), [
    'init',
    '-C',
    chain,
    '-c',
    'dev',
    '--ba-arg',
    '0xc8328aabcd9b9e8e64fbc566c4385c3bdeb219d7',
  ]);
  writeFileSync(chain + '/specs/dev.toml', spec);
  const path = chain + '/ckb.toml';
  const cfg = read(path)
    .replaceAll('8114', '19314')
    .replaceAll('8115', '19315')
    .replaceAll('"Debug"', '"Debug", "IntegrationTest"')
    .replaceAll('/ip4/0.0.0.0/tcp/19315', '/ip4/127.0.0.1/tcp/19315');
  assert(
    /^modules\s*=.*"IntegrationTest"/m.test(cfg) &&
      cfg.includes('"127.0.0.1:19314"') &&
      cfg.includes('"/ip4/127.0.0.1/tcp/19315"')
  );
  writeFileSync(path, cfg);
  for (const [i, [name, port]] of config.entries()) {
    const dir = data + '/' + name;
    mkdirSync(dir + '/ckb', { recursive: true });
    write(dir + '/ckb/key', keys[i] + '\n');
    write(dir + '/dev.toml', spec);
    write(
      dir + '/config.yml',
      `fiber:
  chain: dev.toml
  listening_addr: "/ip4/127.0.0.1/tcp/${port + 1}"
  announce_listening_addr: true
  announce_private_addr: true
  announced_node_name: "${name}"
  open_channel_auto_accept_min_ckb_funding_amount: 10000000000
  auto_accept_channel_ckb_funding_amount: 5000000000000
rpc:
  listening_addr: "127.0.0.1:${port}"
  enabled_modules: [channel, payment, graph, info, invoice, peer]
ckb:
  rpc_url: "http://127.0.0.1:19314"
  tx_tracing_polling_interval_ms: 300
services: [fiber, rpc, ckb]
`
    );
  }
  write(data + '/initialized', 'devnet');
}

const children = new Set();
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  const timeout = setTimeout(() => process.exit(1), 20000);
  await Promise.all([...children].map((c) => new Promise((done) => c.once('exit', done))));
  clearTimeout(timeout);
  process.exit(code);
}
function child(file, args, env = {}) {
  const proc = spawn(file, args, {
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  children.add(proc);
  proc.on('error', () => stop(1));
  proc.on('exit', () => {
    children.delete(proc);
    if (!stopping) stop(1);
  });
}
async function ready(port, method) {
  for (let i = 0; i < 100; i++) {
    try {
      await rpc(port, method);
      return;
    } catch {
      await wait(500);
    }
  }
  throw Error('Station startup timeout on ' + port);
}
async function start() {
  assert.equal(read(data + '/initialized'), 'devnet');
  process.on('SIGTERM', () => stop(0));
  process.on('SIGINT', () => stop(0));
  child(program('ckb'), ['run', '-C', data + '/chain', '--indexer']);
  await ready(19314, 'get_tip_header');
  for (const [name, port] of config) {
    child(program('fnn'), ['-d', data + '/' + name], { FIBER_SECRET_KEY_PASSWORD: read(data + '/password') });
    await ready(port, 'node_info');
  }
  await wait(2800);
  await import('./contest-channels.mjs');
  const publicKey = JSON.parse(read(data + '/verify.json'));
  assert.deepEqual(createPublicKey(read(data + '/signer.pem')).export({ format: 'jwk' }), publicKey);
  const { genesis } = JSON.parse(read(data + '/identity.json'));
  const slot = read(data + '/slot');
  assert(/^[a-f0-9]{16}$/.test(slot));
  if (run === 'smoke') {
    await import('./contest-test.mjs');
    console.log('Isolated verification complete.');
    return stop(0);
  }
  const info = JSON.stringify({ genesis, publicKey, slot });
  writeFileSync(data + '/station.tmp', info);
  renameSync(data + '/station.tmp', data + '/station.json');
  child(process.execPath, [script('settler.mjs'), '--service']);
}
if (run === 'init') initialize();
else if (run === 'service' || run === 'smoke') {
  try {
    await start();
  } catch (error) {
    console.error(
      'Station initialization failed',
      error.name,
      error.code || '',
      error.message
        .split('\n')[0]
        .replace(/[a-zA-Z0-9+/_-]{26,}/g, '[redacted]')
        .slice(0, 135)
    );
    await stop(1);
  }
} else throw Error('Use init, smoke or service.');
