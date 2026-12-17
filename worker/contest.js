// This queue only describes native test CKB transfers among three dedicated nodes.
// The hosted site never receives a spend key, node RPC endpoint or invoice preimage.
const contestNetwork = 'fiber-devnet';
const maxTestPayment = 5000000000;
const relayTtl = 75000;
function ticketPrefix(config) {
  if (!config.slot) return 'job-';
  need(/^[a-f0-9]{16}$/.test(config.slot), 'Invalid station identifier.', 503);
  return 'job-' + config.slot + '-';
}
const stationIdentity = (config) => config.genesis + ':' + config.publicKey.x + ':' + config.publicKey.y;
async function relayStatus(db, config) {
  const row = await db
    .prepare('SELECT last_seen FROM fiber_service WHERE slot=1 AND genesis=?')
    .bind(stationIdentity(config))
    .first();
  const status = {
    online: !config.draining && !!row && row.last_seen > Date.now() - relayTtl,
    lastSeen: row?.last_seen || null,
  };
  if (config.draining)
    status.unsettled = (await db.prepare('SELECT COUNT(*) AS n FROM fiber_queue').bind().first()).n;
  return status;
}
async function requireLive(db, config) {
  need(
    (await relayStatus(db, config)).online,
    'The Fiber test nodes are offline. Your balance has not changed. Try again when they reconnect.',
    503
  );
}
async function pilotFund(c, source, { me, network, run, rail, now }) {
  const reuse = source === 'wallet';
  const ticket = ticketPrefix(rail.station) + randomId();
  const amount = total(c);
  need(amount <= maxTestPayment, 'This event uses up to 50 test CKB per campaign.');
  need(source === 'test' || reuse, 'Choose a funding source.');
  const args = [ticket, reuse ? 'sending' : null, c.id, me, network, now];
  const limits = reuse
    ? availableSQL + '>=?'
    : `(SELECT count(*) FROM campaigns WHERE network=? AND owner=? AND phase!='draft' AND created>?)<12
    AND (SELECT COALESCE(sum((creator+promoter)*spots),0) FROM campaigns WHERE network='fiber-devnet' AND phase!='draft' AND wallet_state IS NULL)+?<=4500000000000`;
  const ok = await run(
    `UPDATE campaigns SET phase='deposit',deposit_hash=?,wallet_state=?
    WHERE id=? AND owner=? AND network=? AND phase='draft' AND expires>? AND ` + limits,
    ...args,
    ...(reuse ? [me, network, amount] : [network, me, now - 86400000, amount])
  );
  need(ok, 'Check the campaign status, wallet balance or daily test limit.', 409);
  return { state: 'sending' };
}
async function publishReceipt(db, r, raw, sig) {
  need(
    hashFormat.test(r.hash) &&
      hashFormat.test(r.genesis) &&
      r.network === 'Fibd' &&
      r.payer === 'Success' &&
      r.receiver === 'Paid' &&
      Number.isSafeInteger(r.amount) &&
      r.amount > 0 &&
      r.amount <= maxTestPayment &&
      ['fund', 'reuse', 'creator', 'promoter'].includes(r.kind),
    'Invalid settlement proof.'
  );
  const existing = await db.prepare('SELECT hash FROM fiber_receipts WHERE ticket=?').bind(r.ticket).first();
  if (existing) need(existing.hash === r.hash, 'Conflicting receipt.', 409);
  else {
    const job = await db.prepare('SELECT amount,kind FROM fiber_queue WHERE ticket=?').bind(r.ticket).first();
    need(job && job.amount === r.amount && job.kind === r.kind, 'No matching transfer.', 409);
    await db
      .prepare('INSERT OR IGNORE INTO fiber_receipts VALUES (?,?,?,?,?)')
      .bind(r.ticket, r.hash, raw, sig, Date.now())
      .run();
  }
  const receipt = await db.prepare('SELECT hash FROM fiber_receipts WHERE ticket=?').bind(r.ticket).first();
  need(receipt?.hash === r.hash, 'Duplicate payment hash.', 409);
  // Both transitions can safely be replayed after a lost HTTP response.
  if (['fund', 'reuse'].includes(r.kind)) {
    await db
      .prepare(
        `UPDATE campaigns SET deposit_hash=?,phase='funded',
      wallet_state=CASE WHEN wallet_state='sending' THEN 'paid' ELSE NULL END
      WHERE network='fiber-devnet' AND phase='deposit' AND deposit_hash=?`
      )
      .bind(r.hash, r.ticket)
      .run();
  } else {
    await db
      .prepare(
        "UPDATE claims SET hash=?,state='paid',settled=?,fee='0x0' WHERE state='sending' AND hash=? AND destination='wallet'"
      )
      .bind(r.hash, Date.now(), r.ticket)
      .run();
  }
}
async function relayEndpoint(request, db, config) {
  const { pathname } = new URL(request.url);
  const keyData = JSON.parse(config);
  if (request.method === 'GET' && pathname.startsWith('/api/receipts/')) {
    const hash = pathname.split('/').pop();
    need(hashFormat.test(hash), 'Invalid receipt.');
    const receipt = await db
      .prepare('SELECT payload,signature FROM fiber_receipts WHERE hash=?')
      .bind(hash)
      .first();
    need(receipt, 'Receipt not found.', 404);
    const signed = JSON.parse(receipt.payload);
    // Retired keys can verify historical records, never authorize a payment.
    for (const candidate of [keyData, ...(keyData.previous || [])]) {
      if (candidate.genesis !== signed.genesis) continue;
      const key = await crypto.subtle.importKey(
        'jwk',
        candidate.publicKey,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      if (
        await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          Uint8Array.from(atob(receipt.signature), (v) => v.charCodeAt(0)),
          new TextEncoder().encode(receipt.payload)
        )
      ) {
        return {
          receipt: signed,
          ...receipt,
          publicKey: candidate.publicKey,
          algorithm: 'ECDSA P-256 SHA-256',
        };
      }
    }
    need(false, 'Unknown receipt signature.', 409);
  }
  need(request.method === 'POST' && pathname === '/api/settle', 'Unknown service.', 404);
  const sig = request.headers.get('x-fanrelay-signature');
  need(
    sig && /^[A-Za-z0-9+/]{86}==$/.test(sig) && Number(request.headers.get('content-length') || 0) < 2048,
    'Signature required.',
    403
  );
  const raw = await request.text();
  need(raw.length < 2048, 'Oversized attestation.', 413);
  const key = await crypto.subtle.importKey(
    'jwk',
    keyData.publicKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    Uint8Array.from(atob(sig), (s) => s.charCodeAt(0)),
    new TextEncoder().encode(raw)
  );
  need(valid, 'Invalid attestation.', 403);
  const msg = JSON.parse(raw);
  need(
    Number.isSafeInteger(msg.at) && Math.abs(Date.now() - msg.at) < 90000 && msg.genesis === keyData.genesis,
    'Station is not current.',
    403
  );
  const prefix = ticketPrefix(keyData);
  if (msg.op === 'receipt') {
    need(
      typeof msg.ticket === 'string' &&
        msg.ticket.startsWith(prefix) &&
        /^[a-f0-9]{32}$/.test(msg.ticket.slice(prefix.length)),
      'Wrong payment station.',
      409
    );
    await publishReceipt(db, msg, raw, sig);
    return { accepted: msg.hash };
  }
  need(msg.op === 'pull', 'Unsupported operation.');
  if (msg.heartbeat) {
    await db
      .prepare(
        `INSERT INTO fiber_service VALUES(1,?,?) ON CONFLICT(slot) DO UPDATE
      SET last_seen=excluded.last_seen,genesis=excluded.genesis WHERE excluded.last_seen>fiber_service.last_seen`
      )
      .bind(msg.at, stationIdentity(keyData))
      .run();
  }
  const jobs = await db
    .prepare(
      'SELECT ticket,kind,amount FROM fiber_queue WHERE ticket LIKE ? AND length(ticket)=? ORDER BY created LIMIT 12'
    )
    .bind(prefix + '%', prefix.length + 32)
    .all();
  return { jobs: jobs.results };
}
