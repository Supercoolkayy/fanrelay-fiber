// Credits come from settled invoices only. Both kinds of pending spend
// reduce availability at reservation time, in the same SQL write.
const availableSQL = '(SELECT COALESCE(SUM(amount),0) FROM wallet_ledger WHERE member=? AND network=?)';
function walletAdapter(env, rail) {
  if (rail.mode === 'practice' || !env.WALLET_RPC_URL) return null;
  if (
    new URL(env.WALLET_RPC_URL).origin === new URL(env.FIBER_RPC_URL).origin &&
    new URL(env.WALLET_RPC_URL).pathname === new URL(env.FIBER_RPC_URL).pathname
  )
    throw new Error('Use a separate receiving node.');
  return fiber({ FIBER_NETWORK: rail.mode, FIBER_RPC_URL: env.WALLET_RPC_URL, FIBER_AUTH: env.WALLET_AUTH });
}
async function walletInfo({ first, list, me, network, wallet }) {
  const enabled = network === 'practice' || network === contestNetwork || !!wallet;
  const { balance } = await first('SELECT ' + availableSQL + ' AS balance', me, network);
  const history = await list(
    'SELECT amount,hash,kind,state,title,created FROM wallet_ledger WHERE member=? AND network=? ORDER BY created DESC LIMIT 100',
    me,
    network
  );
  const pending = await list(
    "SELECT hash FROM withdrawals WHERE member=? AND network=? AND state='sending' ORDER BY created LIMIT 10",
    me,
    network
  );
  return { enabled, balance, history, pending: pending.map((r) => r.hash) };
}
async function walletSpend(action, input, { first, run, me, network, wallet, now }) {
  need(wallet && network !== 'practice', 'External withdrawals are unavailable on this network.', 403);
  let hash, payment;
  if (action === 'withdraw') {
    const amount = shannons(input.amount);
    need(amount > 0 && amount <= 1000000000000, 'Enter an amount up to 10,000 test CKB.');
    const invoice = String(input.invoice || '')
      .trim()
      .toLowerCase();
    try {
      hash = await wallet.parse(invoice, amount);
    } catch {
      throw new Problem('Use a fresh Fiber invoice for the exact amount and network.');
    }
    const reserved = await run(
      `INSERT OR IGNORE INTO withdrawals(hash,member,network,amount,state,created)
      SELECT ?,?,?,?,'sending',? WHERE ${availableSQL}>=?
      AND NOT EXISTS(SELECT 1 FROM campaigns WHERE deposit_hash=?)
      AND NOT EXISTS(SELECT 1 FROM claims WHERE hash=?)`,
      hash,
      me,
      network,
      amount,
      now,
      me,
      network,
      amount,
      hash,
      hash
    );
    need(reserved, 'Balance too low or invoice already used. Check Wallet before retrying.', 409);
    try {
      payment = await wallet.send(invoice);
    } catch {
      return { state: 'sending' };
    }
  } else {
    need(action === 'sync', 'Unknown wallet action.', 404);
    hash = String(input.hash);
    const record = await first(
      'SELECT state FROM withdrawals WHERE hash=? AND network=? AND member=?',
      hash,
      network,
      me
    );
    need(record, 'Payment not found.', 404);
    if (record.state !== 'sending') return { state: record.state };
    try {
      payment = await wallet.payment(hash);
    } catch {
      return { state: 'sending' };
    }
  }
  const state = paymentState(payment, hash);
  if (state !== 'sending')
    await run(
      "UPDATE withdrawals SET state=?,settled=? WHERE hash=? AND state='sending'",
      state,
      Date.now(),
      hash
    );
  return { state };
}
function paymentState(payment, hash) {
  if (payment?.payment_hash?.toLowerCase() !== hash) return 'sending';
  return payment.status === 'Success' ? 'paid' : payment.status === 'Failed' ? 'failed' : 'sending';
}
async function payFromBalance(c, context, begin) {
  const { rail, wallet, me, network, run } = context;
  const practice = network === 'practice';
  const amount = total(c);
  need(practice || wallet, 'The receiving node is offline.', 503);
  let hash = c.deposit_hash,
    payment;
  if (begin) {
    const deposit = practice ? { hash: 'practice-' + randomId() } : await rail.deposit(c.id, amount);
    hash = deposit.hash;
    const reserved = await run(
      `UPDATE campaigns SET wallet_state=?,phase=?,deposit_hash=?,
      invoice=NULL WHERE id=? AND owner=? AND phase='draft' AND network=? AND wallet_state IS NULL
      AND expires>? AND ${availableSQL}>=?`,
      practice ? 'paid' : 'sending',
      practice ? 'funded' : 'deposit',
      hash,
      c.id,
      me,
      network,
      Date.now(),
      me,
      network,
      amount
    );
    need(reserved, 'Check your wallet balance and campaign status.', 409);
    if (practice) return { state: 'paid' };
    try {
      payment = await wallet.send(deposit.invoice);
    } catch {
      return { state: 'sending' };
    }
  } else {
    try {
      payment = await wallet.payment(hash);
    } catch {
      return { state: 'sending' };
    }
  }
  const state = paymentState(payment, hash);
  if (state === 'paid') {
    if ((await rail.funding(hash, amount)) !== 'Paid') return { state: 'sending' };
    await run(
      "UPDATE campaigns SET wallet_state='paid',phase='funded' WHERE id=? AND deposit_hash=? AND wallet_state='sending'",
      c.id,
      hash
    );
  } else if (state === 'failed') {
    await run(
      "UPDATE campaigns SET wallet_state=NULL,phase='draft',deposit_hash=NULL WHERE id=? AND deposit_hash=? AND wallet_state='sending'",
      c.id,
      hash
    );
  }
  return { state };
}
