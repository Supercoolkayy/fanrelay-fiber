import { chromium } from '@playwright/test';
import { createApp, database } from '../server.mjs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const DB = database(':memory:');
const pilot = process.env.PILOT === '1' && !process.env.PREVIEW_ORIGIN;
const station = pilot ? await import('./settler.mjs') : null;
const server = createApp({ DB, FIBER_STATION: station?.station });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = process.env.PREVIEW_ORIGIN || 'http://127.0.0.1:' + server.address().port;
let stopped = false;
async function serve() {
  while (!stopped) {
    await station.cycle(origin);
    await new Promise((done) => setTimeout(done, 900));
  }
}
const loop = pilot ? serve() : null;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
await mkdir('outputs', { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 880 } });
const p = await ctx.newPage();
p.setDefaultTimeout(24000);
p.on('pageerror', (e) => errors.push(e.message));
p.on('response', (r) => {
  if (r.status() >= 400) errors.push([r.status(), r.url()]);
});
const button = (name) => p.getByRole('button', { name, exact: true }).first().click();
async function inspect(name) {
  await p.evaluate(() => document.fonts.ready);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    true,
    name + ' overflow'
  );
  await p.screenshot({ path: 'outputs/' + name + '.jpg', quality: 80 });
}
async function open(path) {
  await p.goto(origin + path);
  await p.locator('#mast .brand').waitFor();
  await p.locator('#app[aria-busy]').waitFor({ state: 'detached' });
  assert(!(await p.getByText('Couldn’t open this page').count()));
}
try {
  await p.goto(origin);
  await p.evaluate(() => sessionStorage.setItem('fr-rehearsal', 'invalid partial data'));
  await open('/');
  await inspect('desktop');
  assert.equal(await p.evaluate(() => sessionStorage.getItem('fr-rehearsal')), null);
  await p.getByLabel('Play preview').first().click();
  await p.locator('iframe.apple').waitFor();
  assert.match(await p.locator('iframe.apple').getAttribute('src'), /6803048080/);
  await button('Close');
  for (const width of [390, 320, 768]) {
    await p.setViewportSize({ width, height: 844 });
    await open('/');
    await inspect('home-' + width);
    await open('/new');
    await inspect('new-' + width);
    await open('/c/sample-0');
    await inspect('challenge-' + width);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  for (const path of ['studio', 'guide', 'rewards', 'discover']) {
    await open('/' + path);
    await inspect(path);
  }
  if (!process.env.SKIP_VIDEO) {
    await open('/demo');
    await p.locator('#evidence code').first().waitFor();
    await p.locator('video').evaluate((el) => el.play());
    await p.waitForFunction(() => document.querySelector('video').currentTime > 0.4);
    await inspect('proof');
  }
  await open('/c/sample-0');
  await button('Try the full campaign');
  await button('Get my promoter link');
  await button('Join through my link');
  await p.getByText(/joined through a promoter/).waitFor();
  await button('Send sample entry');
  await button('Review as artist');
  await p.locator('[data-do=approve]').scrollIntoViewIfNeeded();
  await inspect('review');
  await button('Approve');
  await p.locator('dialog [name=rights]').check();
  await button('Confirm approval');
  await button('Collect creator fee');
  await button('Add 4 CKB to wallet');
  await button('Collect promoter bonus');
  await button('Add 1 CKB to wallet');
  await p.getByText('Received 1 CKB').waitFor();
  await inspect('walkthrough');
  await open('/wallet');
  assert.equal(await p.locator('.wallet-balance h2').innerText(), '1 CKB');
  await inspect('wallet');
  if (pilot || process.env.EXPECT_RECEIPTS) {
    await p.locator('.activity summary').first().click();
    await button('Verify receipt');
    await p.getByText('FanRelay signature verified').waitFor();
    await inspect('signature');
    await button('Close');
  }
  await button('Exit');
  await p.locator('.hero').waitFor();
  if (pilot || process.env.EXPECT_RECEIPTS) {
    await open('/demo');
    for (const w of [320, 390, 1200]) {
      await p.setViewportSize({ width: w, height: 844 });
      await inspect('verified-' + w);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    for (const label of ['Verify funding', 'Verify creator fee', 'Verify bonus']) {
      await button(label);
      await p.getByText('FanRelay signature verified').waitFor();
      await button('Close');
    }
    await p.locator('.run-totals summary').click();
    await inspect('totals');
  }
  await open('/rewards');
  await p.getByText('Choose a challenge to start earning').waitFor();
  await open('/new?release=2');
  assert.equal(await p.locator('[name=artist]').inputValue(), 'Pyung Nash & Skylar DM');
  await open('/new?release=sound');
  assert.match(await p.locator('[name=sound]').inputValue(), /7704026948477111570/);
  await p.locator('[name=brief]').fill('Save my artist brief.');
  await button('Choose a song');
  await p.locator('[data-index="4"]').click();
  assert.equal(await p.locator('[name=artist]').inputValue(), 'Davido');
  assert.equal(await p.locator('[name=brief]').inputValue(), 'Save my artist brief.');
  assert.match(await p.locator('[name=song]').inputValue(), /1243164657/);
  assert.match(await p.locator('[name=sound]').inputValue(), /242497358117384192/);
  await open('/new?release=4');
  await p.locator('[name=a]').fill('My custom first idea');
  await p.locator('[name=spots]').fill('2');
  await button('Choose a song');
  await p.locator('[data-index="5"]').click();
  assert.equal(await p.locator('[name=artist]').inputValue(), 'Rema & Selena Gomez');
  assert.equal(await p.locator('[name=a]').inputValue(), 'My custom first idea');
  assert.equal(await p.locator('[name=b]').inputValue(), 'Location switch');
  assert.match(await p.locator('[name=brief]').inputValue(), /busy scene/);
  assert.equal(await p.locator('[name=spots]').inputValue(), '2');
  await open('/c/sample-5');
  await button('Get QR code');
  const canvas = p.locator('dialog canvas');
  await canvas.waitFor();
  assert(await canvas.evaluate((el) => el.width === el.height && el.width > 1000));
  const [poster] = await Promise.all([p.waitForEvent('download'), button('Download PNG')]);
  assert.equal(poster.suggestedFilename(), 'fanrelay-campaign.png');
  await button('Close');
  await p.getByRole('link', { name: 'Open TikTok sound' }).waitFor();
  await p.getByRole('link', { name: 'Use this song' }).click();
  await p.locator('#create').waitFor();
  assert.match(await p.locator('[name=sound]').inputValue(), /7133394674944837634/);
  await open('/discover');
  await p.locator('#search').fill('Davido');
  assert.equal(await p.locator('.sound-row').count(), 2);
  await inspect('sounds');
  assert.deepEqual(errors, []);
  console.log(
    'Passed responsive layout, music, all pages, guided referral, approval, both payouts and profile isolation.',
    origin
  );
} catch (e) {
  console.log(errors);
  await p.screenshot({ path: 'outputs/browser-error.png' });
  throw e;
} finally {
  stopped = true;
  await loop;
  await browser.close();
  server.close();
  DB.close();
}
