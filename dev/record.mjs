import { chromium } from '@playwright/test';
import { createApp, database } from '../server.mjs';
import { nodes, rpc, until, openChannels } from './channels.mjs';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { once } from 'node:events';

const channels = await openChannels();
const genesis = (await rpc(18314, 'get_header_by_number', '0x0')).hash;
const DB = database(':memory:');
const server = createApp({
  DB,
  FIBER_NETWORK: 'fibd',
  FIBER_RPC_URL: 'http://127.0.0.1:' + nodes.pool,
  WALLET_RPC_URL: 'http://127.0.0.1:' + nodes.wallet,
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
await mkdir('outputs', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1240, height: 870 },
  recordVideo: { dir: 'outputs', size: { width: 1000, height: 702 } },
});
const page = await ctx.newPage();
const video = page.video();
page.setDefaultTimeout(10500);
page.on('pageerror', (e) => console.error('Page error', e.message));
page.on('response', async (r) => {
  if (r.status() >= 400 && r.url().includes('/api/'))
    console.error(r.status(), await r.text().catch(() => ''));
});
const keys = Object.fromEntries(
  ['artist', 'creator', 'promoter'].map((role) => [role, randomBytes(32).toString('hex')])
);
const wait = (ms = 1200) => page.waitForTimeout(ms);
const click = async (name) => {
  const b = page.getByRole('button', { name, exact: true }).first();
  await b.scrollIntoViewIfNeeded();
  await wait(450);
  await b.click();
};
const payments = [];
const caption = async (title) => {
  console.log(title);
  await page.evaluate((title) => {
    let label = document.getElementById('recording-caption');
    if (!label) {
      label = document.createElement('div');
      label.id = 'recording-caption';
      document.body.append(label);
    }
    label.style.cssText =
      'position:fixed;z-index:1000;bottom:15px;left:18px;background:#cef97e;color:#131814;font:700 19px DM,sans-serif;box-shadow:0 3px 17px #0008;padding:10px 16px;border-radius:10px;pointer-events:none';
    label.textContent = title;
  }, title);
};
async function visit(role, url, title) {
  await page.evaluate((key) => localStorage.setItem('fr-fiber:v1', key), keys[role]);
  await page.goto(url);
  await page.locator('#mast .brand').waitFor();
  await caption(title);
  await wait(1450);
}
async function receipt(from, to, hash, amount, label) {
  const p = await until(async () => {
    const payment = await rpc(nodes[from], 'get_payment', { payment_hash: hash });
    if (payment.status === 'Failed') throw new Error('Failed payment');
    return payment.status === 'Success' && payment;
  });
  const invoice = await rpc(nodes[to], 'get_invoice', { payment_hash: hash });
  assert.equal(invoice.status, 'Paid');
  assert.equal(Number(invoice.invoice.amount), amount * 1e8);
  assert.equal(invoice.invoice.currency, 'Fibd');
  assert.equal(p.payment_hash, hash);
  payments.push({
    label,
    from,
    to,
    amount,
    hash,
    status: p.status,
    received: invoice.status,
    feeShannons: Number(p.fee || 0),
  });
  console.log(label, p.status, invoice.status, hash);
  await caption(
    label +
      '   /   ' +
      amount +
      ' CKB   /   ' +
      p.status +
      ' → ' +
      invoice.status +
      '   /   ' +
      hash.slice(0, 14) +
      '…'
  );
  await wait(2000);
}
try {
  await page.goto(base);
  await page.locator('.hero').waitFor();
  await caption('FanRelay   /   Embedded Fiber wallet   /   local test CKB');
  await wait(1800);
  await visit('artist', base + '/new', 'Artist   /   Pick one song and two video ideas');
  for (const [name, value] of Object.entries({
    title: 'Original sound',
    artist: 'Larkim',
    sound: 'https://www.tiktok.com/@boy_larkim/video/7704026948477111570',
    brief: 'Use the chorus. Show your best footwork or film a short transition in your city.',
    a: 'Footwork',
    b: 'City transition',
    spots: '1',
  })) {
    await page.locator('[name="' + name + '"]').fill(value);
    await wait(110);
  }
  await page.locator('[name=rights]').check();
  await page.locator('[name=listed]').check();
  await caption('Artist   /   4 CKB creator fee + 1 CKB referral bonus');
  await wait(1400);
  await click('Save campaign');
  await page.waitForURL('**/manage/**');
  const manage = page.url();
  await click('Create Fiber invoice');
  const deposit = await page.locator('#app .copy input').inputValue();
  assert(deposit.startsWith('fibd'));
  await caption('Artist node   /   Paying the 5 CKB funding invoice');
  await wait(1550);
  const paid = await rpc(nodes.artist, 'send_payment', { invoice: deposit, max_fee_amount: '0xf4240' });
  await receipt('artist', 'pool', paid.payment_hash, 5, 'Funding');
  await click('Publish campaign');
  const song = await page.locator('#app .copy input').inputValue();
  await wait(1000);
  await visit('promoter', song, 'Promoter   /   Invite a creator without filming');
  await click('Get my promoter link');
  const via = await page.locator('#app .copy input').inputValue();
  assert(via.includes('?via='));
  await wait(1450);
  await visit('creator', via, 'Creator   /   Join through the promoter link');
  await page.locator('input[value=B]').check();
  await page.locator('[name=url]').fill('https://www.tiktok.com/@demo_fixture/video/7600000000012345678');
  await page.locator('[name=rights]').check();
  await caption('Creator   /   Submit idea B   /   test video URL');
  await wait(1350);
  await click('Submit video');
  await page.getByText('In review', { exact: true }).waitFor();
  await wait();
  await visit('artist', manage, 'Artist   /   Compare ideas and review the entry');
  await page.locator('[data-do=approve]').scrollIntoViewIfNeeded();
  await wait(1450);
  await click('Approve');
  await page.locator('dialog [name=rights]').check();
  await wait(1600);
  await click('Confirm approval');
  await page.getByText('Creator · Ready to claim').waitFor();
  await wait();
  for (const [role, amount, label] of [
    ['creator', 4, 'Creator'],
    ['promoter', 1, 'Promoter'],
  ]) {
    await visit(role, base + '/rewards', label + '   /   Receive ' + amount + ' CKB independently');
    await click('Add ' + amount + ' CKB to wallet');
    await page.getByText('Received ' + amount + ' CKB', { exact: true }).waitFor();
    await page.getByText('Payment receipt').click();
    const hash = await page.locator('details code').first().textContent();
    await receipt('pool', 'wallet', hash, amount, label + ' payout');
    await page.getByRole('link', { name: 'Wallet', exact: true }).click();
    await page.locator('.wallet-balance h2').waitFor();
    assert.equal(await page.locator('.wallet-balance h2').innerText(), amount + ' CKB');
    await caption(label + '   /   ' + amount + ' CKB available   /   no invoice to paste');
    await wait(1850);
  }
  await visit('artist', manage, 'Artist   /   All 5 CKB accounted for');
  await page.getByText('Promoter · Paid').scrollIntoViewIfNeeded();
  await page.getByText('Creator · Paid').waitFor();
  await wait(1800);
  await writeFile(
    'assets/proof.json',
    JSON.stringify(
      { network: 'Fibd', genesis, channels, payments, recorded: new Date().toISOString() },
      null,
      2
    ) + '\n'
  );
  await ctx.close();
  await video.saveAs('outputs/walkthrough.webm');
} catch (error) {
  await page.screenshot({ path: 'outputs/error.png' });
  throw error;
} finally {
  await browser.close();
  server.close();
  DB.close();
}
