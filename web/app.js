import { releases as homeSamples, original } from './releases.js';

const $ = (selector) => document.querySelector(selector);
const app = $('#app'),
  sheet = $('#sheet');
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const showAmount = (amount) => (amount / 1e8).toLocaleString('en-US', { maximumFractionDigits: 8 });
const ckb = (amount) => showAmount(amount) + ' CKB';
const date = (ms) =>
  new Date(ms).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });
const art = (n, cls = '') => `<img class="${cls}" src="/assets/cover${n}.webp" alt="">`;
const link = (path, label, cls = 'btn') => `<a class="${cls}" href="${esc(path)}">${label}</a>`;
const button = (action, label, cls = 'btn', other = '') =>
  `<button type="button" class="${cls}" data-do="${action}" ${other}>${label}</button>`;
const play = (n) => `<button aria-label="Play preview" class="play" data-play="${n}"></button>`;
const logo = `<a class="brand" href="/" aria-label="FanRelay home"><i aria-hidden="true"><b></b><b></b><b></b><b></b></i>FanRelay</a>`;
const profileKey = 'fr-fiber:v1';
const secret = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const tourKey = 'fr-rehearsal';
function readTour() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(tourKey));
    const roles = ['Artist', 'Promoter', 'Creator'];
    if (
      saved &&
      roles.includes(saved.role) &&
      /^[0-9a-f]{18}$/.test(saved.id) &&
      roles.every((role) => /^[0-9a-f]{64}$/.test(saved.keys?.[role]))
    )
      return saved;
  } catch {
    // Discard a damaged tour without changing the user's permanent profile.
  }
  sessionStorage.removeItem(tourKey);
  return null;
}
let tour = readTour();
let myKey = localStorage.getItem(profileKey);
if (!myKey) {
  myKey = secret();
  localStorage.setItem(profileKey, myKey);
}
const key = () => (tour ? tour.keys[tour.role] : myKey);
let network,
  me,
  current,
  timer,
  actionPending = false,
  feed = [],
  search = '',
  filter = 'All',
  view = 'All',
  revision = 0;
const contest = () => network === 'fiber-devnet';
const canTour = () => contest() || network === 'practice';
const mode = () =>
  network === 'practice' ? 'Demo' : network === 'fibd' || contest() ? 'Fiber devnet' : 'Fiber testnet';
const hint = () =>
  contest()
    ? 'Test CKB only · No real money required.'
    : network === 'practice'
      ? 'Demo CKB · In-app use only.'
      : 'Test network · Use test CKB only.';
const route = () => location.pathname.split('/').filter(Boolean);
const examples = homeSamples.map((s, i) => ({
  ...s,
  id: 'sample-' + i,
  art: i % 4,
  sample: 1,
  creator: Number(s.creator) * 1e8,
  promoter: Number(s.promoter) * 1e8,
  spots: 5,
  approved: 0,
}));
const isExample = (c) => c.id.startsWith('sample-');
const badge = (text) => `<span class="badge">${esc(text)}</span>`;
const statuses = {
  live: 'Live',
  draft: 'Draft',
  funded: 'Funded',
  deposit: 'Awaiting funding',
  paused: 'Paused',
  closed: 'Closed',
  rejected: 'Declined',
  approved: 'Approved',
  pending: 'In review',
  sending: 'Processing',
  paid: 'Paid',
};
function phase(c) {
  if (c.phase === 'closed') return 'Closed';
  if (c.expires <= Date.now()) return 'Ended';
  if (c.approved >= c.spots) return 'Full';
  return statuses[c.phase];
}
function urlFor(c, code = '') {
  return location.origin + '/c/' + c.id + (code ? '?via=' + encodeURIComponent(code) : '');
}
const joinUrl = (c) => '/c/' + c.id;
const titleRow = (c, sub = '') =>
  `<div class="title-row">${art(c.art)}<div><h3>${esc(c.title)}</h3><p>${esc(c.artist)}${sub ? ' · ' + esc(sub) : ''}</p></div></div>`;
const field = (label, name, attrs = '', placeholder = '') =>
  `<label>${label}<input name="${name}" ${attrs} placeholder="${esc(placeholder)}"></label>`;
const check = (label) =>
  `<label class="check"><input name="rights" type="checkbox" required><span>${label}</span></label>`;
const heading = (label, title, summary = '') =>
  `<div class="headline"><span class="label">${label}</span><h1>${title}</h1>${summary ? `<p>${summary}</p>` : ''}</div>`;
const empty = (title, body, href, cta) =>
  `<div class="empty"><h3>${title}</h3><p>${body}</p>${href ? link(href, cta, 'btn secondary') : ''}</div>`;
const copyField = (value, label = 'Copy link') =>
  `<div class="copy"><input aria-label="Share link" readonly value="${esc(value)}">${button('copy', label, 'btn secondary')}</div>` +
  (value.startsWith(location.origin + '/c/')
    ? button('poster', 'Get QR code', 'plain qr-action', `data-url="${esc(value)}"`)
    : '');
async function poster(url) {
  const target = new URL(url);
  if (target.origin !== location.origin || !target.pathname.startsWith('/c/'))
    throw new Error('Open a campaign link first.');
  const via = target.searchParams.has('via');
  const { default: qr } = await import('./qr.js');
  const code = qr(0, 'Q');
  code.addData(target.href);
  code.make();
  modal(
    via ? 'Your promoter QR code' : 'Campaign QR code',
    `<div class="poster"><p>${via ? 'Anyone who scans this code joins through your promoter link.' : 'Scan to hear the song, see the brief and join the challenge.'}</p>
    <canvas aria-label="QR code for this challenge"></canvas>
    <p class="fine">Test the code before printing. Keep the white border intact.</p>
    ${button('download-qr', 'Download PNG', 'btn wide')}</div>`
  );
  const canvas = sheet.querySelector('canvas'),
    n = code.getModuleCount(),
    unit = 40;
  canvas.width = canvas.height = (n + 8) * unit;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#080a0b';
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (code.isDark(y, x)) ctx.fillRect((x + 4) * unit, (y + 4) * unit, unit, unit);
  canvas.dataset.name = via ? 'fanrelay-promoter' : 'fanrelay-campaign';
}
const actions = (...items) => `<div class="actions">${items.join('')}</div>`;
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').hidden = false;
  $('#toast').textContent = message;
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 5200);
}
function modal(title, body) {
  sheet.innerHTML = `<div class="row"><h2 id="sheet-title">${title}</h2>${button('dismiss', '×', 'dismiss', 'aria-label="Close"')}</div>${body}`;
  if (!sheet.open) sheet.showModal();
}
async function api(path, body, access = key()) {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Relay-Key': access, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed. Try again.');
  return data;
}
function navigation() {
  const [page] = route();
  const pending = me?.owned.reduce((n, c) => n + c.pending, 0) || 0;
  const ready =
    me?.entries.filter((e) => e.status === 'approved' && !e[e.mine ? 'creator_state' : 'promoter_state'])
      .length || 0;
  const nav = (path, name, count) =>
    link(
      '/' + path,
      name + (count ? ` <small>${count}</small>` : ''),
      'nav-link ' + ((page || '') === path ? 'selected' : '')
    );
  $('#mast').innerHTML =
    `<div class="wrap nav">${logo}<nav>${nav('discover', 'Discover')}${nav('studio', 'Studio', pending)}${nav('rewards', 'Rewards', ready)}${nav('wallet', 'Wallet')}${nav('guide', 'How it works')}</nav>
    <div class="nav-end">${link('/new', '<span aria-hidden="true">＋</span> Launch campaign', 'btn compact')}
    ${button('profile', '<i></i>', 'profile', 'aria-label="My profile" title="My profile"')}</div></div>
    ${tour ? `<div class="tour"><div class="wrap row"><strong>Guided campaign</strong><div>${['Artist', 'Promoter', 'Creator'].map((role) => button('role', role, role === tour.role ? 'on' : '', `data-role="${role}"`)).join('')}</div>${button('exit', 'Exit', 'plain')}</div></div>` : ''}`;
  $('#foot').innerHTML =
    `<div class="wrap row">${logo}<div>${link('/guide', 'How it works', 'plain')} ${link('/demo', 'Fiber proof', 'plain')} ${button('profile', 'My profile', 'plain')}</div><p>${mode()} · ${hint()}</p></div>`;
}
function card(c) {
  const sample = isExample(c);
  return `<article class="card">
    <div class="cover">${link(joinUrl(c), art(c.art), 'cover-link')}${sample ? play(c.art) : ''}<span>${sample ? (contest() ? 'Guided' : 'Demo') : Math.max(0, c.spots - c.approved) + ' spots left'}</span></div>
    <a href="${joinUrl(c)}" class="card-name"><h3>${esc(c.title)}</h3><p>${esc(c.artist)}</p></a>
    <div class="fees"><div>Creator<strong>${ckb(c.creator)}</strong></div><div>Promoter<strong>${c.promoter ? ckb(c.promoter) : '—'}</strong></div></div>
    ${link(joinUrl(c), 'View challenge', 'btn secondary wide')}</article>`;
}
function cards() {
  const all = [...feed, ...(canTour() ? examples.slice(0, 4) : [])].filter(
    (c) =>
      (filter !== 'Promoter bonus' || c.promoter > 0) &&
      (filter !== 'Community' || !isExample(c)) &&
      (c.title + ' ' + c.artist).toLowerCase().includes(search.toLowerCase().trim())
  );
  const songs =
    filter === 'Community'
      ? []
      : examples
          .slice(4)
          .filter((c) => (c.title + ' ' + c.artist).toLowerCase().includes(search.trim().toLowerCase()));
  const picks = songs.length
    ? `<div class="section-heading row"><h2>TikTok sounds</h2><span>Song and sound ready</span></div>
    <div class="sound-picks">${songs
      .map(
        (c) => `<div class="sound-row">
      <div class="sound-name">${play(c.index)}<div><h3>${esc(c.title)}</h3><p>${esc(c.artist)}</p></div></div>
      <div class="actions">${external(c.sound, 'Open sound')}${canTour() ? link(joinUrl(c), 'Try challenge', 'plain') : ''}
      ${link('/new?release=' + c.index, 'Use song', 'btn compact')}</div></div>`
      )
      .join('')}</div>`
    : '';
  return all.length || picks
    ? (all.length ? `<div class="grid">${all.map(card).join('')}</div>` : '') + picks
    : empty('No matching challenges', 'Try another artist, song or filter.', '/new', 'Launch a campaign');
}
function hero() {
  return `<section class="hero">
    <div class="hero-body"><h1>Good music<br>finds <em>its people.</em></h1>
    <p>Artists fund song challenges. Creators earn CKB for approved TikToks. Promoters earn a bonus for inviting them.</p>
    ${actions(link('/discover', 'Find a challenge'), link('/new', 'Promote my song', 'btn glass'))}</div>
    <div class="player">${art(0)}<div><strong>High Pass God</strong><small>Larkim</small></div><div class="wave" aria-hidden="true">${[8, 19, 12, 25, 17, 8, 26, 32, 18, 12, 22, 10, 18, 6].map((h) => `<i style="height:${h}px"></i>`).join('')}</div>${play(0)}</div>
  </section>`;
}
function discover(home) {
  return `${home ? hero() : heading('Discover', 'Find your next sound.', 'Choose a song, check the video brief and see exactly what each role earns.')}
    <div class="section-heading row"><h2>${home ? 'Song challenges' : 'Browse challenges'}</h2>${home ? link('/discover', 'View all', 'plain') : ''}</div>
    <div class="controls"><div class="tabs">${['All', 'Promoter bonus', 'Community'].map((t) => button('filter', t, t === filter ? 'on' : '', `data-filter="${t}"`)).join('')}</div>
    <input type="search" aria-label="Search songs and artists" placeholder="Search songs or artists" id="search" value="${esc(search)}"></div>
    <div class="mode-info"><p class="fine">${contest() ? stationBadge() : network === 'practice' ? 'Demo challenges · Real songs' : mode() + ' · ' + hint()}</p>
      ${canTour() ? button('tour-home', 'Try all three roles', 'plain') : ''}
      ${link('/demo', 'Watch Fiber payments', 'plain')}</div>
    <div id="results">${cards()}</div>
    <section class="band sound-spot"><div><span class="label">From TikTok</span><h2>Larkim · Original sound</h2>
    <p>Open Larkim’s video and tap the spinning record to try his sound.</p></div>
    ${actions(external(original.sound, 'Watch on TikTok'), link('/new?release=sound', 'Use this sound', 'btn glass'))}</section>
    ${home ? `<section class="band"><div><span class="label">Powered by Nervos Fiber</span><h2>One video can pay two people.</h2><p>The artist approves a post. The creator earns the video fee and the promoter earns a separate bonus when the creator came through their link.</p></div>${actions(link('/demo', 'See a Fiber payout', 'btn secondary'), link('/guide', 'How it works', 'plain'))}</section>` : ''}`;
}
function newCampaign() {
  return `${heading('Artist studio', 'Launch a campaign.', 'Set two creative directions for the same song. Compare which one brings in more approved posts.')}
    <form id="create" class="split"><div class="stack">
      <section class="panel fields"><div class="row"><h2>Your song</h2>${button('library', 'Choose a song', 'btn secondary compact')}</div>
      <div class="pair">${field('Song title', 'title', 'required maxlength="80"', 'Song name')}${field('Artist name', 'artist', 'required maxlength="60"', 'Your stage name')}</div>

      ${field('TikTok sound or reference video', 'sound', 'type="url" required maxlength="990"', 'https://vt.tiktok.com/…')}
      <p class="fine">Original sounds work too. Use a sound or video that creators can open and reuse.</p>
      ${field('Full song link (optional)', 'song', 'type="url" maxlength="990"', 'Spotify, Apple Music, Audiomack, Boomplay or YouTube')}
      <fieldset><legend>Choose a campaign cover</legend><div class="covers">${[0, 1, 2, 3].map((i) => `<label><input type="radio" name="art" value="${i}" aria-label="Cover ${i + 1}" ${i === 0 ? 'checked' : ''}>${art(i)}</label>`).join('')}</div></fieldset></section>
      <section class="panel fields"><h2>Creative brief</h2>
      <label>What should the video show?<textarea name="brief" required minlength="8" maxlength="600" rows="4" placeholder="Use the first chorus. Capture a moment that made your day."></textarea></label>
      <div class="pair">${field('Idea A', 'a', 'required minlength="2" maxlength="80"', 'Dance routine')}${field('Idea B', 'b', 'required minlength="2" maxlength="80"', 'Day in my life')}</div>
      <label class="check"><input type="checkbox" name="listed"><span>List in Discover so anyone can join. Leave off to share by link only.</span></label>
      ${check('I have the rights to promote this song and invite creators to use the sound.')}</section>
    </div>
    <aside class="panel fields sticky"><div class="row"><h2>Budget</h2>${badge(mode())}</div>
    ${field('Creator fee per video · CKB', 'creator', 'type="number" step="0.00000001" min="0.00000001" required value="4"')}
    ${field('Promoter bonus · CKB', 'promoter', 'type="number" step="0.00000001" min="0" required value="1"')}
    <p class="fine">Enter zero to run without promoters. Bonuses apply only to approved referrals.</p>
    <div class="pair">${field('Video spots', 'spots', 'type="number" min="1" max="100" required value="5"')}${field('Days open', 'days', 'type="number" min="1" max="30" required value="7"')}</div>
    <div id="budget"></div>
    ${contest() ? `<p class="fine">${stationBadge()} · Up to 50 test CKB per campaign. Use the artist test fund or your earned balance.</p>` : ''}
    <p class="fine">${hint()} Save a draft before funding. The deadline runs from today.</p>
    <button class="btn wide">Save campaign</button></aside></form>`;
}
function budget() {
  const data = new FormData($('#create'));
  const size = Number(data.get('spots')),
    creator = Number(data.get('creator')) * 1e8 * size,
    promoter = Number(data.get('promoter')) * 1e8 * size;
  $('#budget').innerHTML =
    `<div class="details"><span>Creator fees<b>${ckb(Math.round(creator))}</b></span><span>Promoter reserve<b>${ckb(Math.round(promoter))}</b></span>
    <span>Maximum budget<b>${ckb(Math.round(creator + promoter))}</b></span></div>`;
}
function dashboard() {
  const pending = me.owned.reduce((n, c) => n + c.pending, 0);
  return (
    heading(
      'Artist studio',
      'Your campaigns.',
      pending
        ? `${pending} ${pending === 1 ? 'video' : 'videos'} waiting for review.`
        : 'Fund a draft, share a challenge or review campaign results.'
    ) +
    actions(link('/new', 'Launch campaign'), button('refresh', 'Refresh', 'btn secondary')) +
    (me.owned.length
      ? `<div class="stack space">${me.owned
          .map(
            (c) => `<a class="panel list-row" href="/manage/${c.id}">
    ${titleRow(c, phase(c))}<div class="pair"><p><b>${c.approved} / ${c.spots}</b> approved</p><p><b>${ckb(c.budget)}</b> budget</p></div>
    ${badge(c.pending ? c.pending + ' to review' : 'Manage')}</a>`
          )
          .join('')}</div>`
      : empty(
          'Your first challenge starts with a song',
          'Save a draft with a TikTok sound and set what creators and promoters can earn.',
          '/new',
          'Create a brief'
        ))
  );
}
function tourNext(role, title) {
  return tour ? button('role', title, 'btn secondary', `data-role="${role}"`) : '';
}
function challenge(c, entries, code) {
  const sample = isExample(c);
  const ref = new URLSearchParams(location.search).get('via');
  const active = sample || phase(c) === 'Live';
  const ownEntry = entries.find((e) => e.mine && e.status !== 'rejected');
  const ideas = `<div class="ideas"><span>A</span><b>${esc(c.prompt_a || c.a)}</b><span>B</span><b>${esc(c.prompt_b || c.b)}</b></div>`;
  const match = c.sample && homeSamples.find((r) => r.title === c.title && r.artist === c.artist);
  const listen = match
    ? `<div class="listen">${play(match.index)} Preview on Apple Music</div>
    ${actions(external(match.sound || match.search, match.sound ? 'Open TikTok sound' : 'Find on TikTok'), link('/new?release=' + match.index, 'Use this song', 'btn secondary'), sample ? button('poster', 'Get QR code', 'plain qr-action', `data-url="${esc(urlFor(c))}"`) : '')}
    <p class="fine">${match.sound ? 'Example brief. Check the sound and your rights before launch.' : 'Example brief. Choose the matching sound before launching your own campaign.'}</p>`
    : c.sample
      ? ''
      : actions(
          c.song !== c.sound
            ? `<a class="btn secondary" href="${esc(c.song)}" target="_blank" rel="noopener noreferrer">Listen to song</a>`
            : '',
          `<a class="btn secondary" href="${esc(c.sound)}" target="_blank" rel="noopener noreferrer">Open TikTok sound</a>`
        );
  const info = `<section class="panel"><div class="featured">${art(c.art)}<div>${badge(sample ? (contest() ? 'Guided challenge' : 'Demo challenge') : phase(c))}<h1>${esc(c.title)}</h1><p>${esc(c.artist)}</p></div></div>
  ${listen}<h2 class="space">The brief</h2><p class="copy-text">${esc(c.brief)}</p><h3>Choose one idea</h3>${ideas}
  <p class="fine">${c.spots - c.approved} of ${c.spots} spots left ${c.expires ? ' · Ends ' + date(c.expires) : ''}</p>
  <p class="fine">One approval per creator. The artist checks each post. Only approved videos earn rewards. ${hint()}</p></section>`;
  const promote =
    c.promoter > 0
      ? `<section class="panel" id="promote"><span class="label">Promote</span><h2>Earn ${ckb(c.promoter)}</h2>
    <p>Invite a creator. When the artist approves their post, you earn a bonus. You can skip filming.</p>
    ${sample ? button('tour-promote', 'Try promoting') : code ? copyField(urlFor(c, code)) + tourNext('Creator', 'Join through my link') : button('refer', 'Get my promoter link', 'btn secondary wide')}</section>`
      : '';
  let creatorForm = `<section class="panel" id="create-post"><span class="label">Create</span><h2>Earn ${ckb(c.creator)}</h2>
  <p>Post an original public TikTok using this sound. Submit the video for review.</p>
  ${
    sample
      ? button('tour-start', 'Try the full campaign')
      : ownEntry
        ? `<p>${badge(statuses[ownEntry.status])}</p>${link('/rewards', 'My rewards')} ${tourNext('Artist', 'Review as artist')}`
        : `<form class="fields" id="submit"><fieldset><legend>Your idea</legend>${['A', 'B'].map((x, i) => `<label class="check"><input type="radio" name="concept" value="${x}" required ${i === 0 ? 'checked' : ''}>${esc(i ? c.prompt_b : c.prompt_a)}</label>`).join('')}</fieldset>
    ${ref ? `<p class="notice">You joined through a promoter. Your full creator fee is protected.</p>` : ''}
    ${c.sample ? '<p>Use a sample entry in this walkthrough.</p>' : field('Public TikTok video', 'url', 'required type="url" maxlength="990"', 'https://www.tiktok.com/@name/video/…')}
    ${c.sample ? '' : check('This is my video. I used the requested sound and disclosed the promotion.')}
    <button class="btn">${c.sample ? 'Send sample entry' : 'Submit video'}</button></form>`
  }</section>`;
  if (!active)
    creatorForm = empty(
      'Entries closed',
      'Existing entries and approved payments are available in Rewards.',
      '/rewards',
      'My rewards'
    );
  const jump =
    active && !c.mine
      ? `<div class="jumps">${button('jump', 'Create · ' + ckb(c.creator), 'btn secondary', 'data-target="create-post"')}
    ${promote ? button('jump', 'Promote · ' + ckb(c.promoter), 'btn secondary', 'data-target="promote"') : ''}</div>`
      : '';
  return `<div class="crumb">${link('/discover', 'All challenges', 'plain')} / ${esc(c.title)}</div>${jump}<div class="split">${info}<div class="stack">
    ${c.mine ? link('/manage/' + c.id, 'Manage campaign') : creatorForm + (active ? promote : '')}</div></div>`;
}
function receiptLine(e, role) {
  const state = e[role + '_state'];
  return `<small>${role === 'creator' ? 'Creator' : 'Promoter'} · ${statuses[state] || 'Ready to claim'} ${state === 'paid' ? proofButton(e[role + '_hash']) : ''}</small>`;
}
function manage(c, entries) {
  const accepted = entries.filter((e) => e.status === 'approved');
  const owes = accepted.reduce((v, e) => v + c.creator + (e.referred ? c.promoter : 0), 0);
  const sent = accepted.reduce(
    (v, e) =>
      v + (e.creator_state === 'paid' ? c.creator : 0) + (e.promoter_state === 'paid' ? c.promoter : 0),
    0
  );
  const useBalance = me.wallet.enabled && me.wallet.balance >= c.budget;
  const phaseButtons = {
    draft:
      (useBalance ? button('fund-wallet', 'Use ' + ckb(c.budget) + ' from wallet') : '') +
      button(
        'fund',
        contest()
          ? 'Fund ' + ckb(c.budget) + ' on Fiber'
          : network === 'practice'
            ? 'Fund with demo CKB'
            : 'Create Fiber invoice',
        useBalance ? 'btn secondary' : 'btn'
      ),
    deposit: button('check', 'Check deposit'),
    funded: button('publish', 'Publish campaign'),
    live: button('pause', 'Pause entries', 'btn secondary'),
    paused: button('resume', 'Resume entries'),
  };
  const published = ['live', 'paused', 'closed'].includes(c.phase);
  const visible = entries.filter((e) => view === 'All' || statuses[e.status] === view);
  return `<div class="crumb">${link('/studio', 'Studio', 'plain')} / Manage</div>
  <div class="panel"><div class="row">${titleRow(c, phase(c))}${badge(mode())}</div>
    <p>${c.spots} ${c.spots === 1 ? 'spot' : 'spots'} · ${ckb(c.creator)} per video · ${ckb(c.promoter)} per referral · Ends ${date(c.expires)}</p>
    <div class="stats">${[
      ['Budget', ckb(c.budget)],
      ['Committed', ckb(owes)],
      ['Paid', ckb(sent)],
      ['Approved', c.approved + ' / ' + c.spots],
    ]
      .map(([a, b]) => `<div><span>${a}</span><strong>${b}</strong></div>`)
      .join('')}</div>
    ${c.wallet_state === 'sending' ? '<p>Confirming the payment from your wallet…</p>' : ''}
    ${contest() ? `<div class="fiber-line">${stationBadge()} ${c.deposit_hash && c.phase !== 'deposit' ? proofButton(c.deposit_hash, 'Funding receipt') : ''}</div>` : ''}
    ${contest() && c.phase === 'deposit' && !c.wallet_state ? '<p>Waiting for the artist payment. Publishing unlocks here when the campaign pool receives it.</p>' : ''}
    ${c.invoice ? `<p>Pay ${ckb(c.budget)} from your ${mode()} wallet. We’ll check for settlement automatically.</p>${copyField(c.invoice, 'Copy invoice')}` : ''}
    ${!published ? `<p class="fine">${hint()} ${network === 'practice' ? 'You can also use an earned balance to fund campaigns.' : 'This beta uses a custodial pool. Unused test CKB stays in the pool.'}</p>` : ''}
    ${actions(c.expires > Date.now() || c.phase === 'deposit' ? phaseButtons[c.phase] || '' : '', published ? link('/c/' + c.id, 'Open campaign', 'btn secondary') : '', button('refresh', 'Refresh', 'plain'))}
    ${published ? '<h3 class="space">Campaign link</h3>' + copyField(urlFor(c)) + tourNext('Promoter', 'Try as promoter') : ''}
  </div>
  <div class="section-heading row"><h2>Creative results</h2>${entries.length ? button('export', 'Export results', 'btn secondary compact') : ''}</div>
  <div class="pair">${['A', 'B']
    .map((x) => {
      const group = entries.filter((e) => e.concept === x);
      const wins = group.filter((e) => e.status === 'approved');
      const referrals = wins.filter((e) => e.referred).length;
      const committed = wins.length * c.creator + referrals * c.promoter;
      const decided = group.filter((e) => e.status !== 'pending').length;
      const percent = decided ? Math.round((100 * wins.length) / decided) : 0;
      return `<section class="panel"><span class="label">Idea ${x}</span><h3>${esc(x === 'A' ? c.prompt_a : c.prompt_b)}</h3>
      <p>${group.length} submitted · ${wins.length} approved · ${referrals} via promoters</p>
      <div class="rail"><i style="width:${percent}%"></i></div>
      <p class="fine">${decided ? percent + '% of reviewed videos approved' : 'No decisions yet'} · ${ckb(committed)} committed</p>
      ${wins.length ? `<strong>${ckb(Math.round(committed / wins.length))} per approved video</strong>` : ''}</section>`;
    })
    .join('')}</div>
  <div class="section-heading row"><h2>Video reviews · ${c.pending} pending</h2><div class="tabs">${['All', 'In review', 'Approved', 'Declined'].map((t) => button('view', t, view === t ? 'on' : '', `data-filter="${t}"`)).join('')}</div></div>
  <div class="stack">${
    visible
      .map(
        (
          e
        ) => `<section class="panel"><div class="row"><div><h3>${e.url ? `<a target="_blank" rel="noopener noreferrer" href="${esc(e.url)}">Open TikTok video</a>` : 'Sample video'}</h3><p>Idea ${e.concept} · ${e.referred ? 'Promoter link' : 'Direct entry'} · ${date(e.created)}</p></div>${badge(statuses[e.status])}</div>
    ${
      e.status === 'pending'
        ? actions(
            c.approved < c.spots ? button('approve', 'Approve', 'btn', `data-id="${e.id}"`) : 'Budget filled',
            button('decline', 'Decline', 'btn secondary', `data-id="${e.id}"`)
          )
        : e.status === 'approved'
          ? actions(
              receiptLine(e, 'creator'),
              e.referred ? receiptLine(e, 'promoter') : '',
              tourNext('Creator', 'Collect creator fee')
            )
          : `<p>${esc(e.feedback)}</p>`
    }</section>`
      )
      .join('') || empty('No videos in this view', 'Submissions and review decisions will appear here.')
  }</div>`;
}
function rewards() {
  const approved = me.entries.filter((e) => e.status === 'approved');
  const role = (e) => (e.mine ? 'creator' : 'promoter');
  const sum = (state) =>
    approved.filter((e) => e[role(e) + '_state'] === state).reduce((n, e) => n + e[role(e)], 0);
  return `${heading('My rewards', 'Earnings & links.', mode() + ' · ' + hint())}
    ${me.wallet.enabled ? walletBanner() : ''}
    <div class="panel"><div class="stats">${[
      ['Ready to claim', sum(null)],
      ['Processing', sum('sending')],
      ['Received', sum('paid')],
    ]
      .map(([t, a]) => `<div><span>${t}</span><strong>${ckb(a)}</strong></div>`)
      .join('')}</div></div>
    <div class="section-heading row"><h2>Activity</h2>${button('refresh', 'Refresh', 'btn secondary compact')}</div>
    <div class="stack">${
      me.entries
        .map((e) => {
          const kind = role(e),
            state = e[kind + '_state'];
          const paid = state === 'paid',
            approved = e.status === 'approved';
          const method = state === 'sending' ? 'sync' : 'claim';
          const label =
            state === 'sending'
              ? 'Check payment'
              : me.wallet.enabled
                ? 'Add ' + ckb(e[kind]) + ' to wallet'
                : 'Claim ' + ckb(e[kind]);
          return `<section class="panel"><div class="row">${titleRow(e, (kind === 'creator' ? 'Creator' : 'Promoter') + ' · Idea ' + e.concept)}
      ${approved && !paid ? button(method, label, 'btn', `data-id="${e.id}"`) : badge(paid ? 'Received ' + ckb(e[kind]) : statuses[e.status])}</div>
      ${e.feedback ? `<p>${esc(e.feedback)}</p>` : ''}
      ${paid ? `<details><summary>Payment receipt</summary><p>${mode()} · ${date(e[kind + '_settled'])}</p><code>${esc(e[kind + '_hash'])}</code> ${proofButton(e[kind + '_hash'])}</details>` : ''}
      ${actions(link('/c/' + e.campaign, 'Open challenge', 'plain'), tour && tour.role === 'Creator' && paid ? tourNext('Promoter', 'Collect promoter bonus') : '')}</section>`;
        })
        .join('') ||
      empty(
        'Choose a challenge to start earning',
        'Submit a video or send a creator your personal link.',
        '/discover',
        'Find a challenge'
      )
    }</div>
    <div class="section-heading"><h2>Promoter links</h2></div><div class="stack">${
      me.links
        .map(
          (c) =>
            `<div class="panel">${titleRow(c, c.referred + ' entries · ' + c.approved + ' approved')}${copyField(urlFor(c, c.code))}</div>`
        )
        .join('') ||
      empty(
        'Share a song you believe in',
        'Open a challenge with a promoter bonus and choose “Get my promoter link”.',
        '/discover',
        'Browse songs'
      )
    }</div>`;
}
function guide() {
  return `${heading('How it works', 'Put a song in motion.', 'Every campaign has a song, two video ideas and a fixed reward for each approved post.')}
  <div class="roles">${[
    [
      'Artists',
      'Launch a song',
      'Choose a track and TikTok sound. Offer two creative directions, set the fees and fund your campaign. Open Studio to review posts and compare the results.',
      '/new',
      'Launch campaign',
    ],
    [
      'Creators',
      'Make a video',
      'Pick a challenge and an idea. Use the sound in a public TikTok, disclose the promotion and submit the full video link. Visit Rewards after approval.',
      '/discover',
      'Find a challenge',
    ],
    [
      'Promoters',
      'Bring in creators',
      'Get your unique link and share it with creators. When someone submits through it and gets approved, your bonus is ready. Clicks alone earn nothing.',
      '/discover',
      'Find a song',
    ],
  ]
    .map(
      ([label, title, copy, url, cta]) =>
        `<section class="panel"><span class="label">${label}</span><h2>${title}</h2><p>${copy}</p>${link(url, cta, 'btn secondary')}</section>`
    )
    .join('')}</div>
  <section class="faq"><h2>Before you join</h2>
  <details open><summary>How do I collect a reward?</summary><p>After approval, open Rewards and add the payment to your wallet. Use it to fund your own campaign. Your wallet is managed by FanRelay and tied to your private profile key. ${contest() ? 'During the hackathon, artists use a shared test fund or their own earned test CKB. No cash deposits or external withdrawals.' : network === 'practice' ? 'This demo uses in-app credits. External transfers are off.' : 'Use an invoice from a receiving Fiber node to withdraw test CKB.'}</p>${link('/wallet', 'My wallet', 'plain')}</details>
  <details><summary>Where is my account?</summary><p>Your private access key is saved in this browser. Open My profile and save a copy privately before changing devices. Anyone with the key controls your campaigns and claims.</p></details>
  <details><summary>Who decides which posts qualify?</summary><p>The artist checks the song, the original video and the brief. Review your status and feedback in Rewards. The number of approved posts is capped by the funded spots. A rejected entry can be replaced with a new video.</p></details>
  <details><summary>What gets shared?</summary><p>Anyone with a challenge link sees the song and creative brief. A listed campaign also appears in Discover. The artist sees submitted links and the promoter sees referral outcomes. Post only videos you have permission to share.</p></details>
  </section>`;
}
function completedRun(run) {
  if (!run) return '';
  const transfers = [
    ['Campaign funded', run.creator + run.promoter, run.deposit, 'Verify funding'],
    ['Creator paid', run.creator, run.video, 'Verify creator fee'],
    ['Promoter paid', run.promoter, run.bonus, 'Verify bonus'],
  ];
  return `<section class="settled-run"><h2>Follow the payment</h2>
    <p>Guided run · ${date(run.completed)} · Test CKB</p>
    <ol>${transfers
      .map(
        ([title, amount, hash, cta]) => `<li>
      <div><span>${title}</span><strong>${ckb(amount)}</strong></div>
      ${proofButton(hash, cta)}</li>`
      )
      .join('')}</ol>
    <p class="fine">This run used a sample video. Check each signed receipt from FanRelay, even when the test nodes are offline.</p>
  </section>`;
}
function demo() {
  return `${heading('Proof of payment', 'One approval. Two payouts.', 'Watch an artist fund a song challenge on a local CKB devnet and see a creator and a promoter collect independently.')}
  <section class="panel"><video controls playsinline poster="/assets/hero.webp" preload="metadata" src="/assets/walkthrough.mp4?v=2">
    <track kind="captions" label="English" srclang="en" src="/assets/demo.vtt">
  </video><p>3 min 29 sec · Follow a sample TikTok entry from campaign funding to both payouts, then see the creator reuse their earnings. All four payments ran on a private Fiber devnet.</p></section>
  <section class="panel"><h2>Payments in the video</h2><div id="evidence"></div>${link('/assets/receipts.json', 'View signed receipts', 'plain')}</section>
  ${contest() ? '<section class="panel proof-box" id="activity"></section>' : ''}
  <div class="band"><div><h2>Try it with a friend.</h2><p>Launch a campaign and send the link. Each person can follow their own progress in Rewards.</p></div>${link('/new', 'Launch campaign')}</div>`;
}

const campaignPath = (id, action) => 'campaigns/' + id + (action ? '/' + action : '');
function saveTour(value) {
  tour = value;
  if (value) sessionStorage.setItem(tourKey, JSON.stringify(value));
  else sessionStorage.removeItem(tourKey);
}
async function tourStart(index) {
  const keys = { Artist: secret(), Promoter: secret(), Creator: secret() };
  if (contest() && !(await api('health')).online)
    throw new Error('Test nodes are paused. Watch the payment run under Fiber proof.');
  const { id } = await api(
    'campaigns',
    { ...homeSamples[index], art: index % 4, rights: true, days: 7, spots: contest() ? 1 : 5, sample: true },
    keys.Artist
  );
  await api(campaignPath(id, 'fund'), contest() ? { source: 'test' } : {}, keys.Artist);
  if (contest()) {
    saveTour({ keys, id, role: 'Artist', rail: network });
    toast('Funding the example campaign over Fiber…');
    for (let i = 0; i < 16; i++) {
      const info = await api(campaignPath(id), undefined, keys.Artist);
      if (info.campaign.phase === 'funded') break;
      if (i === 15) {
        await go('/manage/' + id);
        toast('Your payment is pending. Publish when it arrives.');
        return;
      }
      await new Promise((done) => setTimeout(done, 650));
    }
  }
  await api(campaignPath(id, 'publish'), {}, keys.Artist);
  saveTour({ keys, id, role: 'Promoter', rail: network });
  await go('/c/' + id);
  toast('Start as promoter. Get a link and join through it as a creator.');
}
async function switchRole(role) {
  const { id, keys } = tour;
  const { code } = await api(campaignPath(id), undefined, keys.Promoter);
  const { entries } = await api(campaignPath(id), undefined, keys[role]);
  saveTour({ ...tour, role });
  await go(
    role === 'Artist'
      ? '/manage/' + id
      : entries.some((e) => e.status === 'approved')
        ? '/rewards'
        : '/c/' + id + (role === 'Creator' && code ? '?via=' + code : '')
  );
}
async function go(path) {
  if (path.startsWith('/new') && path !== '/new?balance=1' && tour) saveTour(null);
  history.pushState({}, '', path);
  view = 'All';
  return render(true);
}
function poll(version, delay = contest() ? 1300 : 1750) {
  clearTimeout(timer);
  if (version !== revision) return;
  const deposit = route()[0] === 'manage' && current?.campaign.phase === 'deposit';
  const transfer = route()[0] === 'wallet' && me.wallet.pending[0];
  const waiting =
    ['wallet', 'rewards'].includes(route()[0]) &&
    me.entries.find((e) => e[e.mine ? 'creator_state' : 'promoter_state'] === 'sending');
  if (!deposit && !waiting && !transfer) return;
  timer = setTimeout(async () => {
    if (revision !== version) return;
    if (actionPending || sheet.open || document.hidden) return poll(version);
    try {
      if (contest()) {
        const state = await api('me');
        if (version !== revision) return;
        if (state.station?.online !== me.station?.online) return render();
        if (deposit && state.owned.find((c) => c.id === current.campaign.id)?.phase !== 'deposit')
          return render();
        if (
          waiting &&
          !state.entries.find(
            (e) => e.id === waiting.id && e[e.mine ? 'creator_state' : 'promoter_state'] === 'sending'
          )
        )
          return render();
        if (!state.station?.online) return poll(version, 15000);
      } else if (transfer) {
        const result = await api('wallet/sync', { hash: transfer });
        if (version === revision && result.state !== 'sending') return render();
      } else if (deposit) {
        await api(campaignPath(current.campaign.id, 'check'), {});
        const result = await api(campaignPath(current.campaign.id));
        if (version === revision && result.campaign.phase !== 'deposit') return render();
      } else {
        const result = await api(campaignPath(waiting.campaign, 'sync'), { entry: waiting.id });
        if (version === revision && result.state !== 'sending') return render();
      }
      poll(version);
    } catch {
      // Only check the original payment again. Never repeat a send on timeout.
      if (revision !== version) return;
      if (delay < 3000) toast('Connection interrupted. We’ll check your payment again automatically.');
      poll(version, Math.min(30000, Math.max(3000, delay * 2)));
    }
  }, delay);
}
async function render(top = false) {
  const version = ++revision;
  clearTimeout(timer);
  if (sheet.open) sheet.close();
  const [page = '', id] = route();
  const list = page === '' || page === 'discover';
  const sample = examples.find((c) => c.id === id);
  const detail = page === 'c' || page === 'manage';
  if (top) {
    app.setAttribute('aria-busy', 'true');
    window.scrollTo(0, 0);
  }
  try {
    const [member, data] = await Promise.all([
      api('me'),
      list
        ? api('feed')
        : detail && /^[a-z0-9-]{1,32}$/.test(id || '')
          ? sample && page === 'c'
            ? { campaign: sample, entries: [] }
            : api(campaignPath(id))
          : null,
    ]);
    if (revision !== version) return;
    me = member;
    network = member.network;
    current = detail ? data : null;
    if (tour && contest() && tour.rail !== 'fiber-devnet') {
      saveTour(null);
      return go('/');
    }
    navigation();
    if (list) feed = data.campaigns;
    const titles = {
      '': 'Song challenges',
      discover: 'Discover',
      guide: 'How it works',
      demo: 'Fiber proof',
      new: 'Launch campaign',
      rewards: 'My rewards',
      wallet: 'Wallet',
      studio: 'Artist studio',
      manage: 'Manage campaign',
      c: current?.campaign.title,
    };
    document.title = (Object.hasOwn(titles, page) ? titles[page] : 'Find a campaign') + ' | FanRelay';
    if (detail && data && (page === 'c' || data.campaign.mine)) {
      app.innerHTML =
        page === 'c'
          ? challenge(data.campaign, data.entries, data.code)
          : manage(data.campaign, data.entries);
    } else if (list) app.innerHTML = discover(!page);
    else if (page === 'new') {
      app.innerHTML = newCampaign();
      prefill();
      budget();
    } else if (page === 'guide') app.innerHTML = guide();
    else if (page === 'wallet') app.innerHTML = walletPage();
    else if (page === 'studio') app.innerHTML = dashboard();
    else if (page === 'rewards') app.innerHTML = rewards();
    else if (page === 'demo') {
      app.innerHTML = demo();
      if (contest()) {
        const { rows, example } = await api('activity');
        if (version !== revision) return;
        $('#activity').innerHTML =
          `${completedRun(example)}<div class="row"><h2>Payments on this site</h2><div>${stationBadge()}</div></div>
          <details class="run-totals"><summary>See totals for guided and community campaigns</summary>
          <p>Only settled Fiber transfers count. Guided challenges use a sample video.</p>
          <div class="pair">${[1, 0]
            .map(
              (sample) =>
                `<div class="details"><h3>${sample ? 'Guided runs' : 'Community campaigns'}</h3>${[
                  'funding',
                  'creator',
                  'promoter',
                ]
                  .map((kind, i) => {
                    const r = rows.find((row) => row.kind === kind && row.sample === sample);
                    return `<span>${['Deposits', 'Creator fees', 'Promoter bonuses'][i]} (${r?.transfers || 0})<b>${ckb(r?.volume || 0)}</b></span>`;
                  })
                  .join('')}</div>`
            )
            .join('')}</div>
          </details>${actions(me?.station?.online ? button('tour-home', 'Try all three roles') : '', button('refresh', 'Refresh payments', 'btn secondary'))}`;
      }
      const proof = await fetch('/assets/receipts.json').then((r) => r.json());
      if (version !== revision) return;
      const labels = { fund: 'Artist deposit', creator: 'Creator reward', promoter: 'Promoter bonus', reuse: 'New campaign' };
      $('#evidence').innerHTML = proof
        .map(
          ({ receipt: p }) =>
            `<details open><summary>${esc(labels[p.kind])} · ${ckb(p.amount)}</summary><p>${esc(p.payer)} · ${esc(p.receiver)}</p><code>${esc(p.hash)}</code></details>`
        )
        .join('');
    } else
      app.innerHTML = empty(
        'Page unavailable',
        'Open your profile or find a public campaign.',
        '/discover',
        'Find a challenge'
      );
    poll(version);
  } catch (error) {
    if (version !== revision) return;
    navigation();
    app.innerHTML =
      empty('Couldn’t open this page', esc(error.message), '/discover', 'Browse challenges') +
      button('refresh', 'Try again', 'btn secondary');
  } finally {
    if (version === revision) {
      app.removeAttribute('aria-busy');
      if (top) app.focus({ preventScroll: true });
    }
  }
}
function profile() {
  if (tour)
    return modal(
      'Guided campaign',
      '<p>Your usual profile is saved in this browser. Exit to manage your campaigns.</p>' +
        button('exit', 'Exit walkthrough')
    );
  modal(
    'My profile',
    `<p>This browser holds your private access key. Keep a copy somewhere safe before you clear your data or change devices. Anyone with the key can claim your rewards.</p>
    <div id="backup">${button('reveal', 'Show my access key', 'btn secondary')}</div>
    <details><summary>Use an existing profile</summary><form class="fields" id="restore">
      ${field('Private access key', 'key', 'type="password" minlength="64" maxlength="64" required autocomplete="off"')}
      ${check('I saved my current key. This will switch profiles.')}<button class="btn">Switch profile</button>
    </form></details>`
  );
}
function review(id, approved) {
  const c = current.campaign,
    e = current.entries.find((e) => e.id === id);
  modal(
    approved ? 'Approve this video?' : 'Decline this video?',
    `<form class="fields" id="review" data-id="${id}" data-status="${approved ? 'approved' : 'rejected'}">
    ${
      approved
        ? `<p>This makes ${ckb(c.creator)} available to the creator${e.referred ? ' and ' + ckb(c.promoter) + ' to the promoter' : ''}. The decision is final.</p>` +
          check(
            c.sample
              ? 'I reviewed the sample entry.'
              : 'I checked the sound, brief, ownership and promotion disclosure.'
          )
        : '<label>Feedback for this creator<textarea rows="3" name="feedback" minlength="3" maxlength="280" required></textarea></label>'
    }
    <button class="btn">${approved ? 'Confirm approval' : 'Send feedback'}</button></form>`
  );
}
async function claim(id, invoice, sync = false) {
  const e = me.entries.find((e) => e.id === id);
  const amount = ckb(e[e.mine ? 'creator' : 'promoter']);
  if (!me.wallet.enabled && !sync && !invoice) {
    return modal(
      'Claim ' + amount,
      `<form class="fields" id="withdraw" data-id="${id}"><p>Create a new ${mode()} invoice for exactly ${amount} on your receiving node. Only paste the invoice, never a private key.</p>
      <label>Fiber invoice<textarea name="invoice" rows="4" required maxlength="6000"></textarea></label>
      <button class="btn">Request payment</button></form>`
    );
  }
  const result = await api(campaignPath(e.campaign, sync ? 'sync' : 'claim'), {
    entry: id,
    invoice,
    destination: me.wallet.enabled ? 'wallet' : 'external',
  });
  await render();
  toast(
    result.state === 'paid'
      ? me.wallet.enabled
        ? 'Added to wallet'
        : 'Reward received'
      : result.state === 'failed'
        ? 'Payment failed. Try a fresh invoice.'
        : 'Checking payment status…'
  );
}
function exportResults() {
  const { campaign: c, entries } = current;
  const columns = [
    'Entry ID',
    'Idea',
    'Submitted UTC',
    'Review',
    'Source',
    'Creator CKB',
    'Promoter CKB',
    'Creator payment',
    'Promoter payment',
    'Network',
    'Video',
  ];
  const rows = entries.map((e) => {
    const earned = e.status === 'approved';
    return [
      e.id,
      e.concept,
      new Date(e.created).toISOString(),
      e.status,
      e.referred ? 'referral' : 'direct',
      earned ? c.creator / 1e8 : 0,
      earned && e.referred ? c.promoter / 1e8 : 0,
      e.creator_state || (earned ? 'claimable' : ''),
      e.promoter_state || (earned && e.referred ? 'claimable' : ''),
      network,
      e.url,
    ];
  });
  const csv = [columns, ...rows]
    .map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(','))
    .join('\r\n');
  const file = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = file;
  a.download = 'fanrelay-' + c.id + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(file), 5000);
}
async function doAction(el) {
  const { do: action, id } = el.dataset;
  if (action === 'dismiss') return sheet.close();
  if (action === 'poster') return poster(el.dataset.url);
  if (action === 'download-qr') {
    const canvas = sheet.querySelector('.poster canvas'),
      a = document.createElement('a');
    a.download = canvas.dataset.name + '.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    return;
  }
  if (action === 'jump') return $('#' + el.dataset.target).scrollIntoView({ block: 'start' });
  if (action === 'export') return exportResults();
  if (action === 'tour-home') return tourStart(0);
  if (action === 'profile') return profile();
  if (action === 'proof') return receipt(el.dataset.hash);
  if (action === 'fund' && contest()) {
    const c = current.campaign;
    return modal(
      'Fund on Fiber',
      `<p>Transfer <strong>${ckb(c.budget)}</strong> from the shared artist test fund to the campaign pool for ${esc(c.title)}. The test network uses no personal funds.</p>
    ${button('test-fund', 'Send ' + ckb(c.budget) + ' on devnet', 'btn wide')}`
    );
  }
  if (action === 'test-fund') {
    await api(campaignPath(current.campaign.id, 'fund'), { source: 'test' });
    return render();
  }
  if (action === 'library') {
    return modal(
      'Song library',
      `<p>Choose a release to fill in the song details. Your budget and brief stay as entered.</p><div class="picker">
      ${[...homeSamples.slice(4), original, ...homeSamples.slice(0, 4)].map((r) => button('pick', `<b>${esc(r.title)}</b> · ${esc(r.artist)}<small>${r.sound ? (r.song ? 'Song + TikTok sound' : 'TikTok video') : 'Song · choose the TikTok sound'}</small>`, 'pick', `data-index="${r.index ?? 'sound'}"`)).join('')}</div>`
    );
  }
  if (action === 'pick') {
    const picked = el.dataset.index;
    const form = $('#create'),
      chosen = picked === 'sound' ? original : homeSamples[Number(picked)];
    const release = new URLSearchParams(location.search).get('release');
    const previous = release === 'sound' ? original : homeSamples[release];
    // Replace suggested text but keep any custom directions the artist typed.
    for (const field of ['brief', 'a', 'b']) {
      if (previous && form.elements[field].value === previous[field]) form.elements[field].value = '';
    }
    for (const name of ['title', 'artist', 'sound', 'song']) form.elements[name].value = chosen[name] || '';
    const prev = form.elements.sound.parentNode.nextElementSibling;
    if (prev?.classList.contains('actions')) prev.remove();
    const url = new URL(location.href);
    url.searchParams.set('release', picked);
    history.replaceState({}, '', url);
    prefill(true);
    sheet.close();
    budget();
    return;
  }
  if (action === 'send-out') return payoutDialog();
  if (action === 'fund-wallet')
    return modal(
      'Fund this campaign?',
      `<p>Use ${ckb(current.campaign.budget)} from your wallet for ${esc(current.campaign.title)}? ${hint()}</p>${button('confirm-fund', 'Confirm funding')}`
    );
  if (action === 'confirm-fund') {
    await api(campaignPath(current.campaign.id, 'fund'), { source: 'wallet' });
    return render();
  }
  if (action === 'reveal') {
    $('#backup').innerHTML = copyField(myKey, 'Copy key');
    return;
  }
  if (action === 'refresh') return render();
  if (action === 'filter') {
    filter = el.dataset.filter;
    document.querySelectorAll('[data-do="filter"]').forEach((b) => b.classList.toggle('on', b === el));
    $('#results').innerHTML = cards();
    return;
  }
  if (action === 'view') {
    view = el.dataset.filter;
    app.innerHTML = manage(current.campaign, current.entries);
    return;
  }
  if (action === 'copy') {
    const field = el.parentNode.querySelector('input');
    try {
      await navigator.clipboard.writeText(field.value);
      el.textContent = 'Copied';
    } catch {
      field.select();
      el.textContent = 'Select & copy';
    }
    return;
  }
  if (action === 'exit') {
    saveTour(null);
    return go('/');
  }
  if (action === 'role') return switchRole(el.dataset.role);
  if (action === 'tour-start' || action === 'tour-promote') return tourStart(current.campaign.index);
  if (action === 'approve' || action === 'decline') return review(id, action === 'approve');
  if (action === 'claim' || action === 'sync') return claim(id, null, action === 'sync');
  if (['fund', 'check', 'publish', 'pause', 'resume', 'refer'].includes(action)) {
    await api(campaignPath(current.campaign.id, action), {});
    await render();
    if (action === 'refer') $('.copy')?.scrollIntoView({ block: 'center' });
    if (action === 'publish') toast('Published. Your campaign link is ready.');
  }
}
async function submitForm(form) {
  const data = Object.fromEntries(new FormData(form));
  if (form.id === 'create') {
    const { id } = await api('campaigns', { ...data, rights: !!data.rights, listed: !!data.listed });
    return go('/manage/' + id);
  }
  if (form.id === 'restore') {
    if (!/^[a-f0-9]{64}$/.test(data.key)) throw new Error('Check your access key.');
    const old = await api('me', undefined, data.key);
    if (!(old.owned.length || old.entries.length || old.links.length))
      throw new Error('No activity for this key. Check it and try again.');
    localStorage.setItem(profileKey, data.key);
    myKey = data.key;
    return go('/rewards');
  }
  if (form.id === 'send-out') {
    const result = await api('wallet/withdraw', data);
    await render();
    toast(
      result.state === 'paid'
        ? 'Withdrawal sent'
        : result.state === 'failed'
          ? 'Payment failed. Your balance is available.'
          : 'Checking the withdrawal…'
    );
    return;
  }
  if (form.id === 'withdraw') return claim(form.dataset.id, data.invoice);
  if (form.id === 'submit') {
    await api(campaignPath(current.campaign.id, 'submit'), {
      ...data,
      rights: !!data.rights || !!current.campaign.sample,
      example: !!current.campaign.sample,
      ref: new URLSearchParams(location.search).get('via'),
    });
    await render(true);
    toast('Entry submitted. Track it in Rewards.');
  }
  if (form.id === 'review') {
    await api(campaignPath(current.campaign.id, 'review'), {
      entry: form.dataset.id,
      status: form.dataset.status,
      checked: !!data.rights,
      feedback: data.feedback,
    });
    await render();
    toast('Decision saved.');
  }
}
async function busy(el, work) {
  if (actionPending) return;
  actionPending = true;
  el.disabled = true;
  try {
    await work();
  } catch (error) {
    if (!sheet.open) toast(error.message);
    else {
      let errorText = sheet.querySelector('[role=alert]');
      if (!errorText) {
        errorText = document.createElement('p');
        errorText.setAttribute('role', 'alert');
        sheet.append(errorText);
      }
      errorText.textContent = error.message;
    }
  } finally {
    el.disabled = false;
    actionPending = false;
  }
}
document.addEventListener('click', (e) => {
  const anchor = e.target.closest('a');
  if (
    anchor &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !anchor.target &&
    anchor.origin === location.origin &&
    !anchor.pathname.startsWith('/assets/')
  ) {
    e.preventDefault();
    if (!actionPending) go(anchor.pathname + anchor.search);
    return;
  }
  const b = e.target.closest('button[type=button],button[data-play]');
  if (!b) return;
  if (b.hasAttribute('data-play')) return openPreview(Number(b.dataset.play));
  busy(b, () => doAction(b));
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  busy(e.submitter || e.target, () => submitForm(e.target));
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    search = e.target.value;
    $('#results').innerHTML = cards();
  }
  if (e.target.closest('#create')) budget();
});
sheet.addEventListener('close', () => {
  if (!sheet.open) sheet.replaceChildren();
});
window.addEventListener('popstate', () => render(true));
window.addEventListener('storage', (e) => {
  if (e.key === profileKey) location.reload();
});
render(true);

function external(url, label) {
  return `<a class="btn secondary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}
function openPreview(index) {
  const release = homeSamples[index];
  modal(
    esc(release.title),
    `<p>${esc(release.artist)}</p>
    <iframe class="apple" title="Apple Music preview" allow="autoplay; encrypted-media" src="${esc(release.embed)}"></iframe>
    ${actions(external(release.song, 'Apple Music'), external(release.sound || release.search, release.sound ? 'Open TikTok sound' : 'Find on TikTok'))}
    <p class="fine">Opening a preview connects to Apple Music. Availability varies by region.</p>`
  );
}
function prefill(preserve = false) {
  const params = new URLSearchParams(location.search);
  if (!preserve && params.get('balance') === '1' && me.wallet.balance > 0) {
    const fields = $('#create').elements;
    fields.spots.value = '1';
    fields.promoter.value = '0';
    fields.creator.value = (Math.min(me.wallet.balance, contest() ? 50e8 : 1e12) / 1e8)
      .toFixed(8)
      .replace(/\.?0+$/, '');
    $('#budget').insertAdjacentHTML(
      'beforebegin',
      `<p class="notice">${ckb(me.wallet.balance)} available in your wallet. Adjust the budget before saving.</p>`
    );
  }
  const id = params.get('release');
  if (id === null) return;
  const data = id === 'sound' ? original : /^\d+$/.test(id) ? homeSamples[Number(id)] : null;
  if (!data) return;
  const f = $('#create');
  for (const name of ['title', 'artist', 'song', 'sound', 'a', 'b', 'brief']) {
    if (data[name] && (!preserve || !f.elements[name].value)) f.elements[name].value = data[name];
  }
  if (id !== 'sound') {
    f.elements.art.value = String(Number(id) % 4);
    if (data.sound) {
      f.elements.sound.parentNode.insertAdjacentHTML(
        'afterend',
        `<div class="actions">${external(data.sound, 'Check TikTok sound')}${external(data.song, 'Listen on Apple Music')}</div>`
      );
      return;
    }
    const sound = f.elements.sound;
    sound.parentNode.insertAdjacentHTML(
      'afterend',
      `<div class="actions">${external(data.search, 'Find on TikTok')}<span class="fine">Paste the sound or a reference video above.</span></div>`
    );
  }
}
function walletBanner() {
  return `<a class="wallet-banner" href="/wallet"><div><span>In your wallet</span><h2>${ckb(me.wallet.balance)}</h2></div>
    <span class="btn secondary compact">Open wallet</span></a>`;
}
function walletPage() {
  const w = me.wallet;
  const demo = network === 'practice';
  const names = {
    creator: 'Creator reward',
    promoter: 'Promoter bonus',
    campaign: 'Campaign funding',
    withdrawal: 'Withdrawal',
  };
  const incoming = me.entries.filter(
    (e) => e.status === 'approved' && !e[e.mine ? 'creator_state' : 'promoter_state']
  );
  const ready = incoming.reduce((s, e) => s + e[e.mine ? 'creator' : 'promoter'], 0);
  return `${heading('My wallet', 'Your balance.')}
  <div class="split wallet-layout"><div class="stack">
    <section class="panel wallet-balance"><div class="row"><span>Available</span>${badge(demo ? 'Demo CKB' : mode())}</div>
    <h2>${ckb(w.balance)}</h2>
    ${actions(w.balance ? link('/new?balance=1', 'Fund a campaign') : link('/discover', 'Find a challenge'), !demo && !contest() && w.enabled && w.balance ? button('send-out', 'Withdraw', 'btn glass') : '')}
    <p class="fine">${contest() ? 'Test CKB received on Fiber. Reuse it for campaigns here. External withdrawals are off.' : demo ? 'Use demo credits for campaigns here. External transfers are off.' : w.enabled ? 'Managed by FanRelay. Withdraw test CKB to a Fiber invoice.' : 'This node accepts direct claims only.'}</p></section>
    ${ready ? `<div class="panel row"><div><span class="label">Ready to collect</span><h3>${ckb(ready)}</h3></div>${link('/rewards', 'Collect rewards')}</div>` : ''}
    <div class="row"><h2>Activity</h2>${button('refresh', 'Refresh', 'btn secondary compact')}</div>
    ${
      w.history.length
        ? `<div class="panel activity">${w.history
            .map(
              (item) => `<details>
      <summary><div>${names[item.kind]}<small>${esc(item.title)} · ${item.state === 'sending' ? 'Processing' : date(item.created)}</small></div>
        <b class="${item.amount > 0 ? 'in' : ''}">${item.amount > 0 ? '+' : ''}${ckb(item.amount)}</b></summary>
      <p>${mode()} · ${item.state === 'sending' ? 'Reserved while payment settles' : 'Completed'}</p>${item.state === 'paid' ? `<code>${esc(item.hash)}</code> ${proofButton(item.hash)}` : ''}
      </details>`
            )
            .join('')}</div>`
        : empty(
            'Your first payment will appear here',
            'After the artist approves a post, open Rewards to collect your share.',
            '/rewards',
            'Go to Rewards'
          )
    }
  </div>
  <section class="panel"><h2>Using your wallet</h2>
    <p>Creator fees and promoter bonuses go into the same balance. Choose a song, set your budget and select the wallet option when you fund a draft.</p>
    <h3>${tour ? 'Guided campaign' : 'Keep access to your balance'}</h3>
    <p>${tour ? 'Each role has its own wallet in this walkthrough. Exit to return to your normal profile.' : 'This wallet follows your browser profile. Save your private access key before switching devices. Never send it to anyone.'}</p>
    ${tour ? button('exit', 'Exit walkthrough', 'btn secondary') : button('profile', 'Manage profile', 'btn secondary')}
    <details><summary>How does Fiber work?</summary>
    <p>On the test network, FanRelay requests a receiving invoice and checks both sides of each payment before crediting the wallet. FanRelay controls the receiving node.</p>
    ${link('/demo', 'Watch the payments', 'plain')}</details></section></div>`;
}
function payoutDialog() {
  modal(
    'Withdraw test CKB',
    `<form id="send-out" class="fields"><p>Available · ${ckb(me.wallet.balance)}. Use a new native test CKB invoice for this exact amount on ${mode()}.</p>
    ${field('Amount in CKB', 'amount', `type="number" step="0.00000001" min="0.00000001" max="${Math.min(me.wallet.balance / 1e8, 10000)}" required`)}
    <label>Receiving Fiber invoice<textarea rows="4" name="invoice" required maxlength="6000"></textarea></label>
    ${check('I checked the amount and receiving wallet. A completed transfer cannot be reversed.')}
    <button class="btn">Send test CKB</button></form>`
  );
}

function stationBadge() {
  return me?.station?.online
    ? '<span class="network-ready">Fiber devnet online</span> · Test CKB'
    : '<span class="network-down">Fiber payments paused</span> · <a href="/demo">Watch the payment run</a>';
}
function proofButton(hash, title = 'Verify receipt') {
  return contest() && /^0x[a-f0-9]{64}$/.test(hash)
    ? button('proof', title, 'plain proof', `data-hash="${hash}"`)
    : '';
}
async function receipt(hash) {
  const path = '/api/receipts/' + hash;
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error('Receipt unavailable. Please retry.');
  const record = await response.json();
  const key = await crypto.subtle.importKey(
    'jwk',
    record.publicKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    Uint8Array.from(atob(record.signature), (v) => v.charCodeAt(0)),
    new TextEncoder().encode(record.payload)
  );
  const r = JSON.parse(record.payload);
  if (!valid || r.hash !== hash || r.network !== 'Fibd' || r.payer !== 'Success' || r.receiver !== 'Paid')
    throw new Error('Receipt could not be verified.');
  const label = {
    fund: 'Artist test fund',
    reuse: 'Wallet funding',
    creator: 'Creator reward',
    promoter: 'Promoter bonus',
  }[r.kind];
  modal(
    'Fiber receipt',
    `<div class="receipt"><p>${esc(label)} · ${date(r.at)}</p>
    <h2>${ckb(r.amount)}</h2><p class="label">FanRelay signature verified</p>
    <div class="details"><span>Network<b>Fiber devnet</b></span><span>Sender<b>Success</b></span><span>Recipient<b>Paid</b></span></div>
    <p>Payment hash</p><code>${esc(r.hash)}</code>
    <p class="fine">The FanRelay station checked both nodes. This signed record covers a test payment on a private network.</p>
    <a class="btn secondary" href="${path}" target="_blank" rel="noopener">Open signed record</a></div>`
  );
}
