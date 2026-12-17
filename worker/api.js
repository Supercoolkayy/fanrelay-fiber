class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function need(condition, message, status) {
  if (!condition) throw new Problem(message, status);
}
const conflict = 'This changed in another window. Refresh to see its current status.';
function textField(value, name, min, max) {
  const text = typeof value === 'string' ? value.trim() : '';
  need(text.length >= min && text.length <= max, `${name} must be ${min}–${max} characters.`);
  return text;
}
function media(value, kind) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {}
  const allowed = [
    'tiktok.com',
    'open.spotify.com',
    'spotify.link',
    'music.apple.com',
    'youtube.com',
    'youtu.be',
    'audiomack.com',
    'boomplay.com',
    'soundcloud.com',
    'music.youtube.com',
    'deezer.com',
    'tidal.com',
    'song.link',
  ];
  const matches = (name) => url.hostname === name || url.hostname.endsWith('.' + name);
  need(
    url?.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.href.length < 1000 &&
      url.pathname.length > 1 &&
      (kind === 'song' ? allowed.some(matches) : matches('tiktok.com')),
    kind === 'song'
      ? 'Paste a song link from a supported music service or TikTok.'
      : 'Paste a TikTok link, including https://.'
  );
  url.hash = '';
  if (kind !== 'video') return url.href;
  const post = url.pathname.match(/^\/@[\w.-]+\/video\/(\d{8,24})\/?$/i);
  need(
    post,
    'Open the video in a browser and copy the full tiktok.com/@name/video/… link so we can check for duplicates.'
  );
  return { key: post[1], url: 'https://www.tiktok.com' + url.pathname };
}
async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
const total = (c) => (c.creator + c.promoter) * c.spots;
const live = (c, now) => c.phase === 'live' && c.expires > now;
const counts = `(SELECT COUNT(*) FROM entries WHERE campaign=c.id AND status='approved') AS approved,
  (SELECT COUNT(*) FROM entries WHERE campaign=c.id AND status='pending') AS pending`;
const historySQL = `SELECT e.*, cc.hash AS creator_hash, cc.state AS creator_state, cc.settled AS creator_settled,
  pc.hash AS promoter_hash, pc.state AS promoter_state, pc.settled AS promoter_settled
  FROM entries e
  LEFT JOIN claims cc ON cc.entry=e.id AND cc.role='creator' AND cc.state!='failed'
  LEFT JOIN claims pc ON pc.entry=e.id AND pc.role='promoter' AND pc.state!='failed'`;
function publicView(c, member) {
  const { owner, invoice, deposit_hash, ...rest } = c;
  return {
    ...rest,
    mine: member === owner,
    budget: total(c),
    ...(member === owner ? { invoice: c.phase === 'deposit' ? invoice : null, deposit_hash } : {}),
  };
}
function entryView(e, me, owner) {
  const { member, referrer, url, feedback, ...entry } = e;
  const mine = member === me;
  return {
    ...entry,
    referred: Boolean(referrer),
    mine,
    fromMe: referrer === me,
    ...(mine || owner === me ? { url, feedback } : {}),
  };
}

async function routeApi(request, db, rail, wallet) {
  const url = new URL(request.url);
  const path = url.pathname.slice(4).split('/').filter(Boolean);
  const [area, id, action] = path;
  const now = Date.now();
  const network = rail.mode;
  const read = request.method === 'GET';
  need(read || request.method === 'POST', 'Use GET or POST.', 405);
  const statement = (sql, args) => db.prepare(sql).bind(...args);
  const first = (sql, ...args) => statement(sql, args).first();
  const list = async (sql, ...args) => (await statement(sql, args).all()).results;
  const run = async (sql, ...args) => (await statement(sql, args).run()).meta.changes;
  const fresh = async (id) => {
    const c = await first(`SELECT c.*, ${counts} FROM campaigns c WHERE id=? AND network=?`, id, network);
    need(c, 'Campaign not found. Check the share link.', 404);
    return c;
  };
  const pilot = network === contestNetwork;
  if (area === 'health' && read)
    return {
      network,
      ready: !!(await first('SELECT 1 AS ready')).ready,
      ...(pilot ? await relayStatus(db, rail.station) : {}),
    };
  const secret = request.headers.get('X-Relay-Key') || '';
  need(/^[0-9a-f]{64}$/.test(secret), 'Use your FanRelay access key to continue.', 401);
  const me = await digest('fanrelay-fiber:' + secret);
  let input;
  if (!read) {
    need(
      request.headers.get('content-type') === 'application/json' &&
        request.headers.get('sec-fetch-site') !== 'cross-site',
      'Send the form from FanRelay.',
      403
    );
    need(Number(request.headers.get('content-length') || 0) < 12500, 'Request too large.', 413);
    const raw = await request.text();
    need(raw.length < 12500, 'Request too large.', 413);
    try {
      input = JSON.parse(raw);
    } catch {}
    need(input && typeof input === 'object' && !Array.isArray(input), 'Invalid input.');
    const address = request.headers.get('cf-connecting-ip') || me;
    const bucket = await digest(address + ':' + Math.floor(now / 60000));
    const rate = await first(
      `INSERT INTO limits VALUES (?,1,?) ON CONFLICT(bucket)
      DO UPDATE SET hits=hits+1 RETURNING hits`,
      bucket,
      now + 120000
    );
    need(rate.hits <= 100, 'Please try again in a minute.', 429);
    if (rate.hits === 1) await run('DELETE FROM limits WHERE expires<?', now);
  }
  const context = { rail, wallet, first, list, run, network, me, now };
  if (read && area === 'activity' && pilot) {
    // Count settled transfers only. Walkthrough traffic stays separate from community use.
    const rows = await list(
      `SELECT sample,kind,COUNT(*) AS transfers,SUM(amount) AS volume FROM (
      SELECT c.sample,'funding' AS kind,(c.creator+c.promoter)*c.spots AS amount FROM campaigns c
      JOIN fiber_receipts f ON f.hash=c.deposit_hash WHERE c.network=?
      UNION ALL
      SELECT c.sample,p.role,CASE WHEN p.role='creator' THEN c.creator ELSE c.promoter END
      FROM claims p JOIN entries e ON e.id=p.entry JOIN campaigns c ON c.id=e.campaign
      JOIN fiber_receipts f ON f.hash=p.hash WHERE c.network=? AND p.state='paid'
    ) GROUP BY sample,kind`,
      network,
      network
    );
    // Only expose test receipts from a completed, single-entry guided run.
    // Keep all links, identities and private campaign data out of this view.
    const example = await first(
      `SELECT c.creator,c.promoter,c.deposit_hash AS deposit,
        a.hash AS video,b.hash AS bonus,MAX(a.settled,b.settled) AS completed
      FROM campaigns c JOIN entries e ON e.campaign=c.id AND e.status='approved'
      JOIN claims a ON a.entry=e.id AND a.role='creator' AND a.state='paid'
      JOIN claims b ON b.entry=e.id AND b.role='promoter' AND b.state='paid'
      JOIN fiber_receipts f ON f.hash=c.deposit_hash
      JOIN fiber_receipts g ON g.hash=a.hash JOIN fiber_receipts h ON h.hash=b.hash
      WHERE c.network=? AND c.sample=1 AND c.spots=1 AND c.wallet_state IS NULL
      ORDER BY completed DESC LIMIT 1`,
      network
    );
    return { rows, example };
  }
  if (!read && area === 'wallet') {
    need(!pilot, 'External transfers are off on the private devnet.', 403);
    return walletSpend(id, input, context);
  }
  if (read && area === 'feed') {
    const campaigns = await list(
      `SELECT c.*, ${counts} FROM campaigns c
      WHERE listed=1 AND network=? AND phase='live' AND expires>? AND approved<spots
      ORDER BY created DESC LIMIT 60`,
      network,
      now
    );
    return { network, campaigns: campaigns.map((c) => publicView(c, me)) };
  }
  if (read && area === 'me') {
    const owned = await list(
      `SELECT c.*, ${counts} FROM campaigns c
      WHERE owner=? AND network=? ORDER BY created DESC LIMIT 100`,
      me,
      network
    );
    const entries = await list(
      `SELECT x.*, c.artist, c.title, c.art, c.creator, c.promoter, c.sample
      FROM (${historySQL}) x JOIN campaigns c ON c.id=x.campaign
      WHERE c.network=? AND (x.member=? OR x.referrer=?) ORDER BY x.created DESC LIMIT 300`,
      network,
      me,
      me
    );
    const links = await list(
      `SELECT r.code,c.title,c.artist,c.id,c.art,c.phase,c.expires,c.promoter,c.sample,
      (SELECT count(*) FROM entries WHERE campaign=c.id AND referrer=r.member) AS referred,
      (SELECT count(*) FROM entries WHERE campaign=c.id AND referrer=r.member AND status='approved') AS approved
      FROM referrals r JOIN campaigns c ON r.campaign=c.id WHERE member=? AND c.network=? ORDER BY c.created DESC LIMIT 100`,
      me,
      network
    );
    return {
      network,
      station: pilot ? await relayStatus(db, rail.station) : null,
      wallet: await walletInfo(context),
      owned: owned.map((c) => publicView(c, me)),
      entries: entries.map((e) => entryView(e, me)),
      links,
    };
  }
  need(area === 'campaigns', 'Unknown page.', 404);
  if (!id && !read) {
    const creator = shannons(input.creator);
    const promoter = shannons(input.promoter || '0');
    const spots = Number(input.spots);
    const days = Number(input.days);
    need(Number.isInteger(spots) && spots >= 1 && spots <= 100, 'Choose 1 to 100 videos per beta campaign.');
    need(Number.isInteger(days) && days >= 1 && days <= 30, 'Choose a duration from 1 to 30 days.');
    need(
      creator > 0 && promoter >= 0 && (creator + promoter) * spots <= 1000000000000,
      'Use a positive creator reward and a total of up to 10,000 test CKB. Use at most 8 decimal places.'
    );
    if (pilot)
      need(
        (creator + promoter) * spots <= maxTestPayment,
        'Keep each campaign within the 50 test CKB event limit.'
      );
    const sample = (network === 'practice' || pilot) && input.sample === true;
    need(input.rights === true, 'Confirm that you have the rights to promote this song.');
    const art = Number(input.art);
    need([0, 1, 2, 3].includes(art), 'Select an artwork.');
    const cid = randomId().slice(0, 18);
    const count = await first(
      'SELECT COUNT(*) AS n FROM campaigns WHERE owner=? AND created>?',
      me,
      now - 3600000
    );
    need(count.n < 20, 'Try creating another campaign in an hour.', 429);
    await run(
      `INSERT INTO campaigns(id,owner,network,title,artist,song,sound,art,brief,prompt_a,prompt_b,creator,promoter,spots,listed,phase,expires,created,sample)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid,
      me,
      network,
      textField(input.title, 'Song title', 1, 80),
      textField(input.artist, 'Artist', 1, 60),
      sample ? '' : media(input.song || input.sound, 'song'),
      sample ? '' : media(input.sound, 'sound'),
      art,
      textField(input.brief, 'Brief', 8, 600),
      textField(input.a, 'Idea A', 2, 80),
      textField(input.b, 'Idea B', 2, 80),
      creator,
      promoter,
      spots,
      !sample && input.listed === true ? 1 : 0,
      'draft',
      now + days * 86400000,
      now,
      sample ? 1 : 0
    );
    return { id: cid };
  }
  const c = await fresh(id);
  const own = me === c.owner;
  if (read) {
    need(own || ['live', 'paused', 'closed'].includes(c.phase), 'This campaign has not launched yet.', 404);
    const entries = await list(
      historySQL + ` WHERE e.campaign=? AND (?=1 OR e.member=? OR e.referrer=?) ORDER BY e.created DESC`,
      id,
      own ? 1 : 0,
      me,
      me
    );
    const link = await first('SELECT code FROM referrals WHERE campaign=? AND member=?', id, me);
    return {
      network,
      campaign: publicView(c, me),
      entries: entries.map((e) => entryView(e, me, c.owner)),
      code: link?.code,
    };
  }
  if (['fund', 'check', 'publish', 'pause', 'resume', 'close', 'review'].includes(action)) {
    need(own, 'Only the campaign artist can do this.', 403);
  }
  if (action === 'fund') {
    need(c.phase === 'draft' && c.expires > now, conflict, 409);
    if (pilot) {
      await requireLive(db, rail.station);
      return pilotFund(c, input.source, context);
    }
    if (input.source === 'wallet') return payFromBalance(c, context, true);
    if (network === 'practice') {
      await run("UPDATE campaigns SET phase='funded' WHERE id=? AND phase='draft'", id);
    } else {
      const deposit = await rail.deposit(id, total(c));
      await run(
        "UPDATE campaigns SET phase='deposit',invoice=?,deposit_hash=? WHERE id=? AND phase='draft'",
        deposit.invoice,
        deposit.hash,
        id
      );
    }
  } else if (action === 'check') {
    if (pilot) return { state: c.phase === 'deposit' ? 'sending' : c.phase };
    if (c.phase === 'deposit') {
      if (c.wallet_state === 'sending') return payFromBalance(c, context, false);
      const status = await rail.funding(c.deposit_hash, total(c));
      const next = status === 'Paid' ? 'funded' : ['Expired', 'Cancelled'].includes(status) ? 'draft' : null;
      if (next)
        await run(
          "UPDATE campaigns SET phase=? WHERE id=? AND phase='deposit' AND deposit_hash=?",
          next,
          id,
          c.deposit_hash
        );
    }
  } else if (['publish', 'pause', 'resume', 'close'].includes(action)) {
    const phases = {
      publish: ['funded', 'live'],
      pause: ['live', 'paused'],
      resume: ['paused', 'live'],
      close: ['paused', 'closed'],
    };
    const [from, to] = phases[action];
    if (to === 'live') need(c.expires > now, 'This campaign has expired.');
    need(await run('UPDATE campaigns SET phase=? WHERE id=? AND phase=?', to, id, from), conflict, 409);
  } else if (action === 'refer' || action === 'submit') {
    need(!own, 'Use a different profile to participate in an artist’s campaign.', 403);
    need(live(c, now) && c.approved < c.spots, 'This campaign is closed for new entries.', 409);
    if (action === 'refer') {
      need(c.promoter > 0, 'This campaign only pays creators.');
      await run(
        'INSERT OR IGNORE INTO referrals(code,campaign,member) VALUES(?,?,?)',
        randomId().slice(0, 20),
        id,
        me
      );
      return first('SELECT code FROM referrals WHERE campaign=? AND member=?', id, me);
    }
    need(input.rights === true, 'Confirm this is your original video.');
    need(['A', 'B'].includes(input.concept), 'Choose a creative direction.');
    const video =
      c.sample && input.example === true ? { key: 'demo-' + randomId(), url: '' } : media(input.url, 'video');
    let promoter = null;
    if (input.ref) {
      const ref = await first(
        'SELECT member FROM referrals WHERE campaign=? AND code=?',
        id,
        String(input.ref)
      );
      need(
        ref && ref.member !== me && ref.member !== c.owner,
        'This referral is invalid. Use the direct campaign link or another promoter’s link.'
      );
      promoter = ref.member;
    }
    const inserted = await run(
      `INSERT OR IGNORE INTO entries(id,campaign,member,referrer,url,video_key,concept,created)
      SELECT ?,id,?,?,?,?,?,? FROM campaigns c WHERE id=? AND phase='live' AND expires>?
      AND (SELECT count(*) FROM entries WHERE campaign=c.id AND status='approved')<spots
      AND (SELECT count(*) FROM entries WHERE campaign=c.id AND status='pending')<spots*5+10`,
      randomId().slice(0, 20),
      me,
      promoter,
      video.url,
      video.key,
      input.concept,
      now,
      id,
      now
    );
    need(
      inserted,
      'Check My rewards for an existing entry. Each creator and video gets one active entry per campaign, subject to capacity.',
      409
    );
  } else if (action === 'review') {
    need(['approved', 'rejected'].includes(input.status), 'Choose approve or decline.');
    const reason = input.status === 'rejected' ? textField(input.feedback, 'Feedback', 3, 280) : null;
    need(
      input.status === 'rejected' || input.checked === true,
      'Verify the video, sound, ownership and disclosure.'
    );
    const changed = await run(
      `UPDATE entries SET status=?,feedback=?,reviewed=? WHERE id=? AND campaign=? AND status='pending'
      AND (?='rejected' OR (SELECT count(*) FROM entries WHERE campaign=? AND status='approved')<?)`,
      input.status,
      reason,
      now,
      String(input.entry),
      id,
      input.status,
      id,
      c.spots
    );
    need(changed, 'The video was already reviewed or every funded spot is taken.', 409);
  } else if (action === 'claim' || action === 'sync') {
    const entry = await first('SELECT * FROM entries WHERE campaign=? AND id=?', id, String(input.entry));
    need(entry && entry.status === 'approved', 'This video needs approval first.', 409);
    const role = entry.member === me ? 'creator' : entry.referrer === me ? 'promoter' : null;
    need(role && c[role] > 0, 'Only the reward recipient can claim this share.', 403);
    const current = () =>
      first("SELECT * FROM claims WHERE entry=? AND role=? AND state!='failed'", entry.id, role);
    const claim = await current();
    if (claim?.state === 'paid') return { state: 'paid' };
    if (!claim && action === 'sync') return { state: 'ready' };
    if (pilot) {
      if (!claim) {
        await requireLive(db, rail.station);
        await run(
          "INSERT OR IGNORE INTO claims(hash,entry,role,state,created,destination) VALUES(?,?,?,'sending',?,'wallet')",
          ticketPrefix(rail.station) + randomId(),
          entry.id,
          role,
          now
        );
      }
      return { state: 'sending' };
    }
    let payment,
      hash = claim?.hash;
    if (!claim) {
      if (network === 'practice') {
        hash = 'practice-' + randomId().slice(0, 14);
        await run(
          "INSERT OR IGNORE INTO claims(hash,entry,role,state,created,settled,fee,destination) VALUES(?,?,?,'paid',?,?,?,'wallet')",
          hash,
          entry.id,
          role,
          now,
          now,
          '0x0'
        );
        return { state: 'paid' };
      }
      const embedded = input.destination === 'wallet';
      need(!embedded || wallet, 'The receiving node is unavailable.', 503);
      const incoming = embedded ? await wallet.deposit(entry.id + ' ' + role, c[role]) : null;
      const invoice =
        incoming?.invoice ||
        String(input.invoice || '')
          .trim()
          .toLowerCase();
      try {
        hash = await rail.parse(invoice, c[role]);
      } catch {
        throw new Problem('Create a fresh native CKB invoice for the exact amount on this network.');
      }
      need(
        !(await first('SELECT id FROM campaigns WHERE deposit_hash=?', hash)),
        'Use a new recipient invoice.'
      );
      need(!incoming || hash === incoming.hash, 'The receiving invoice could not be verified.');
      const reserved = await run(
        `INSERT OR IGNORE INTO claims(hash,entry,role,state,created,destination)
        SELECT ?,?,?,'sending',?,? WHERE NOT EXISTS(SELECT 1 FROM withdrawals WHERE hash=?)`,
        hash,
        entry.id,
        role,
        now,
        embedded ? 'wallet' : 'external',
        hash
      );
      need(
        reserved,
        'A payment is already in progress or this invoice has been used. Refresh your rewards.',
        409
      );
      try {
        payment = await rail.send(invoice);
      } catch {
        return { state: 'sending' };
      }
    } else {
      try {
        payment = await rail.payment(hash);
      } catch {
        return { state: 'sending' };
      }
    }
    const state = paymentState(payment, hash);
    if (state === 'paid' && (claim ? claim.destination : input.destination) === 'wallet') {
      if (!wallet || (await wallet.funding(hash, c[role])) !== 'Paid') return { state: 'sending' };
    }
    if (state !== 'sending')
      await run(
        "UPDATE claims SET state=?,fee=?,settled=? WHERE hash=? AND state='sending'",
        state,
        String(payment.fee ?? ''),
        Date.now(),
        hash
      );
    return { state };
  } else throw new Problem('Action not found.', 404);
  return { ok: true };
}
