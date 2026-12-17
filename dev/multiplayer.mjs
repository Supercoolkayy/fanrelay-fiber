import { chromium } from '@playwright/test';
import { createApp, database } from '../server.mjs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const DB = database(':memory:');
const server = createApp({ DB });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
async function device(width) {
  const p = await browser.newPage({
    viewport: { width, height: 830 },
    hasTouch: width < 600,
    isMobile: width < 600,
  });
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()]);
  });
  return p;
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).first().click();
const readLink = (p) => p.locator('#app .copy input').inputValue();
try {
  const [artist, promoter, creator] = await Promise.all([device(1200), device(375), device(390)]);
  await artist.goto(origin + '/new');
  for (const [name, value] of Object.entries({
    title: 'One sound',
    artist: 'Indie',
    sound: 'https://vt.tiktok.com/ZSpUTHYWA/',
    brief: 'Show us a dance.',
    a: 'Footwork',
    b: 'City transition',
    spots: '1',
  }))
    await artist.locator('[name="' + name + '"]').fill(value);
  await artist.locator('[name=rights]').check();
  await click(artist, 'Save campaign');
  await click(artist, 'Fund with demo CKB');
  await click(artist, 'Publish campaign');
  const link = await readLink(artist);
  await promoter.goto(link);
  await click(promoter, 'Promote · 1 CKB');
  await click(promoter, 'Get my promoter link');
  const via = await readLink(promoter);
  assert(via.startsWith(link + '?via='));
  await creator.goto(via);
  await creator.reload();
  await creator.getByText(/joined through a promoter/).waitFor();
  await creator.locator('[name=url]').fill('https://www.tiktok.com/@demo_fixture/video/7600000000012345678');
  await creator.locator('[name=rights]').check();
  await click(creator, 'Submit video');
  await creator.getByText('In review', { exact: true }).waitFor();
  await artist.reload();
  await click(artist, 'Approve');
  await artist.locator('dialog [name=rights]').check();
  await click(artist, 'Confirm approval');
  await artist.getByText('Creator · Ready to claim').waitFor();
  await Promise.all([creator, promoter].map((p) => p.goto(origin + '/rewards')));
  await Promise.all([click(creator, 'Add 4 CKB to wallet'), click(promoter, 'Add 1 CKB to wallet')]);
  await creator.getByText('Received 4 CKB').waitFor();
  await promoter.getByText('Received 1 CKB').waitFor();
  await artist.reload();
  await artist.getByText('Creator · Paid').waitFor();
  await artist.getByText('Promoter · Paid').waitFor();
  const [dl] = await Promise.all([artist.waitForEvent('download'), click(artist, 'Export results')]);
  assert.match(await readFile(await dl.path(), 'utf8'), /"approved","referral","4","1","paid","paid"/);
  await creator.goto(origin + '/wallet');
  await creator.getByRole('link', { name: 'Fund a campaign' }).click();
  await creator.locator('#create').waitFor();
  assert.equal(await creator.locator('[name=creator]').inputValue(), '4');
  for (const [name, value] of Object.entries({
    title: 'Second sound',
    artist: 'Test',
    sound: 'https://vt.tiktok.com/ZSpUTHYWA/',
    brief: 'Show a new dance.',
    a: 'Spin',
    b: 'Jump',
  })) {
    await creator.locator('[name="' + name + '"]').fill(value);
  }
  await creator.locator('[name=rights]').check();
  await click(creator, 'Save campaign');
  await click(creator, 'Use 4 CKB from wallet');
  await click(creator, 'Confirm funding');
  await creator.getByRole('button', { name: 'Publish campaign' }).waitFor();
  await creator.goto(origin + '/wallet');
  await creator.locator('.wallet-balance h2').waitFor();
  assert.equal(await creator.locator('.wallet-balance h2').innerText(), '0 CKB');
  await promoter.goto(origin + '/wallet');
  await promoter.locator('.wallet-balance h2').waitFor();
  assert.equal(await promoter.locator('.wallet-balance h2').innerText(), '1 CKB');
  assert.deepEqual(errors, []);
  console.log(
    'Three isolated devices passed one-link creation, unlisted sharing, attribution on refresh, review, concurrent claims, CSV reconciliation and wallet reuse.'
  );
} catch (e) {
  console.log(errors);
  throw e;
} finally {
  await browser.close();
  server.close();
  DB.close();
}
