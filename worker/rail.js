const hex = (amount) => '0x' + amount.toString(16);
const randomId = () => crypto.randomUUID().replaceAll('-', '');
const scales = { fibd: 'Fibd', fibt: 'Fibt' };
const hashFormat = /^0x[0-9a-f]{64}$/i;

function shannons(value) {
  const raw = String(value);
  if (!/^\d{1,5}(\.\d{1,8})?$/.test(raw)) return -1;
  const [whole, fraction = ''] = raw.split('.');
  return Number(whole) * 100_000_000 + Number(fraction.padEnd(8, '0'));
}

// The only network endpoints are operator-configured node RPC connections.
function fiber(config) {
  if (!config.FIBER_NETWORK && !config.FIBER_RPC_URL) return { mode: 'practice' };
  const mode = config.FIBER_NETWORK;
  if (!Object.hasOwn(scales, mode)) throw new Error('Only test CKB is enabled.');
  const endpoint = new URL(config.FIBER_RPC_URL);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname);
  if (
    endpoint.username ||
    endpoint.password ||
    !((local && endpoint.protocol === 'http:') || (endpoint.protocol === 'https:' && config.FIBER_AUTH))
  ) {
    throw new Error('A private loopback node or authenticated HTTPS endpoint is required.');
  }
  async function rpc(method, params) {
    const id = randomId();
    const headers = { 'Content-Type': 'application/json' };
    if (config.FIBER_AUTH) headers.Authorization = 'Bearer ' + config.FIBER_AUTH;
    const response = await fetch(endpoint, {
      redirect: 'error',
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: [params] }),
    });
    if (!response.ok) throw new Error('Node unavailable');
    const result = await response.json();
    if (result.id !== id || result.error || !result.result)
      throw new Error('Node did not complete ' + method);
    return result.result;
  }

  function verify(invoice, amount, settled = false) {
    const data = invoice?.data;
    if (
      invoice?.currency !== scales[mode] ||
      invoice.amount !== hex(amount) ||
      !hashFormat.test(data?.payment_hash) ||
      !Array.isArray(data.attrs) ||
      data.attrs.some((attr) => Object.keys(attr).some((name) => /udt/i.test(name)))
    ) {
      throw new Error('Unexpected asset, network or amount.');
    }
    const expiry = data.attrs.find((attr) => attr.expiry_time)?.expiry_time;
    if (!settled && expiry && Number(data.timestamp) + Number(expiry) * 1000 <= Date.now())
      throw new Error('Expired invoice.');
    return data.payment_hash.toLowerCase();
  }
  return {
    mode,
    async deposit(id, amount) {
      const result = await rpc('new_invoice', {
        amount: hex(amount),
        currency: scales[mode],
        description: 'FanRelay ' + id,
        expiry: '0xe10',
      });
      const hash = verify(result.invoice, amount);
      if (!result.invoice_address?.startsWith(mode)) throw new Error('Mismatched invoice.');
      return { hash, invoice: result.invoice_address };
    },
    async funding(hash, amount) {
      const result = await rpc('get_invoice', { payment_hash: hash });
      if (result.status === 'Paid' && verify(result.invoice, amount, true) !== hash)
        throw new Error('Mismatched payment.');
      return result.status;
    },
    async parse(invoice, amount) {
      if (!new RegExp('^' + mode + '[0-9a-z]{20,6000}$').test(invoice)) throw new Error('Invalid invoice.');
      const result = await rpc('parse_invoice', { invoice });
      return verify(result.invoice, amount);
    },
    send: (invoice) => rpc('send_payment', { invoice, max_fee_amount: '0xf4240' }),
    payment: (hash) => rpc('get_payment', { payment_hash: hash }),
  };
}
