const mime = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  woff2: 'font/woff2',
  webm: 'video/webm',
  json: 'application/json',
  vtt: 'text/vtt; charset=utf-8',
  mp4: 'video/mp4',
};
function resource(path, request) {
  const name = path.startsWith('/assets/')
    ? path.slice(8)
    : path.includes('.')
      ? path.slice(1)
      : 'index.html';
  if (!Object.hasOwn(files, name)) return new Response('Missing asset', { status: 404 });
  const data = files[name];
  const type = name.split('.').pop();
  const headers = {
    'Content-Type': mime[type],
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; frame-src https://embed.music.apple.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
    'Cache-Control': ['woff2', 'webp', 'mp4', 'webm'].includes(type) ? 'public, max-age=3600' : 'no-cache',
  };
  let body = data.text;
  if (body == null) {
    const raw = atob(data.base64);
    body = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) body[i] = raw.charCodeAt(i);
  }
  let status = 200;
  if (['webm', 'mp4'].includes(type)) {
    headers['Accept-Ranges'] = 'bytes';
    const size = body.length;
    const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/i);
    if (range && (range[1] || range[2]) && request.method === 'GET') {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (start > end) {
        headers['Content-Range'] = 'bytes */' + size;
        return new Response(null, { status: 416, headers });
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      body = body.subarray(start, end + 1);
      status = 206;
    }
    headers['Content-Length'] = String(body.length);
  }
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/')) return resource(path, request);
    const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
    try {
      if (env.FIBER_STATION && (path === '/api/settle' || path.startsWith('/api/receipts/'))) {
        return Response.json(await relayEndpoint(request, env.DB, env.FIBER_STATION), { headers });
      }
      const rail = env.FIBER_STATION
        ? { mode: contestNetwork, station: JSON.parse(env.FIBER_STATION) }
        : fiber(env);
      return Response.json(await routeApi(request, env.DB, rail, walletAdapter(env, rail)), { headers });
    } catch (error) {
      if (error instanceof Problem)
        return Response.json({ error: error.message }, { status: error.status, headers });
      console.error('FanRelay API error', error.name, String(error.message).slice(0, 120));
      return Response.json(
        { error: 'Couldn’t complete that request. Check your connection and refresh the status.' },
        { status: 503, headers }
      );
    }
  },
};
