const HOST = 'https://track-rush-ranked.team-move32.chatgpt.site';
const API = '/api/ranked/v1';
const STUDIO = API + '/studio';
const TRACKS = STUDIO + '/tracks';
const COOKIE = 'trackrush_ranked';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const config = {
  path: [
    '/api/ranked/v1/session',
    '/api/ranked/v1/state',
    '/api/ranked/v1/queue',
    '/api/ranked/v1/matches/:id/inputs',
    '/api/ranked/v1/matches/:id/leave',
    '/api/ranked/v1/matches/:id/ack',
    '/api/ranked/v1/studio/me',
    '/api/ranked/v1/studio/claim',
    '/api/ranked/v1/studio/redeem',
    '/api/ranked/v1/studio/access',
    '/api/ranked/v1/studio/invites',
    '/api/ranked/v1/studio/invites/:id',
    '/api/ranked/v1/studio/members/:id',
    '/api/ranked/v1/studio/tracks',
    '/api/ranked/v1/studio/tracks/:id',
    '/api/ranked/v1/studio/tracks/:id/ghost',
  ],
};

function allowedMethods(path) {
  if (path === API + '/session') return ['POST'];
  if (path === API + '/state') return ['GET'];
  if (path === API + '/queue') return ['POST', 'DELETE'];
  if (/^\/api\/ranked\/v1\/matches\/[a-f0-9-]{36}\/(inputs|leave|ack)$/.test(path)) return ['POST'];
  if (path.startsWith(STUDIO + '/')) {
    const route = path.slice(STUDIO.length);
    if (route === '/me' || route === '/access') return ['GET'];
    if (route === '/claim' || route === '/redeem' || route === '/invites') return ['POST'];
    if (route === '/tracks') return ['GET', 'POST'];
    if (/^\/tracks\/[A-Za-z0-9_-]{1,64}$/.test(route)) return ['GET', 'PATCH', 'DELETE'];
    if (/^\/tracks\/[A-Za-z0-9_-]{1,64}\/ghost$/.test(route)) return ['GET'];
    const admin = /^\/(members|invites)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.exec(route);
    if (admin) return admin[1] === 'members' ? ['POST', 'DELETE'] : ['DELETE'];
  }
  return [];
}

function tokenFromCookie(pair) {
  const prefix = COOKIE + '=';
  const value = pair.trim();
  if (!value.startsWith(prefix)) return null;
  const token = value.slice(prefix.length);
  return TOKEN.test(token) ? token : null;
}

async function boundedBody(message, limit) {
  if (Number(message.headers.get('content-length')) > limit) throw new RangeError('Body too large');
  if (!message.body) return null;
  const reader = message.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RangeError('Body too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) return null;
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

const isJSON = headers => /^application\/json(?:\s*;|$)/i.test(headers.get('content-type') || '');
const baseHeaders = () => new Headers({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
});

function error(status, code, message, methods) {
  const headers = baseHeaders();
  if (methods) headers.set('Allow', methods.join(', '));
  return new Response(JSON.stringify({ error: code, message }), { status, headers });
}

export default async function ranked(request) {
  const url = new URL(request.url);
  const allowed = allowedMethods(url.pathname);
  if (!allowed.length) return error(404, 'route', 'Unknown ranked operation.');
  if (!allowed.includes(request.method)) return error(405, 'method', 'Method not supported.', allowed);

  const origin = request.headers.get('Origin');
  if ((origin !== null && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return error(403, 'origin', 'Open ranked from the game server.');
  }

  const studio = url.pathname.startsWith(STUDIO + '/');
  const uploadsTrack = (request.method === 'POST' && url.pathname === TRACKS) ||
    (request.method === 'PATCH' && url.pathname.startsWith(TRACKS + '/'));
  const upstreamURL = new URL(url.pathname, HOST);
  if (studio && url.search) {
    const params = [...url.searchParams];
    if (request.method !== 'GET' || url.pathname !== TRACKS || params.length !== 1 ||
        params[0][0] !== 'cursor' || !params[0][1] || params[0][1].length > 512) {
      return error(400, 'query', 'Invalid Studio query.');
    }
    upstreamURL.searchParams.set('cursor', params[0][1]);
  }
  let body;
  try {
    body = await boundedBody(request, studio ? (uploadsTrack ? 256 * 1024 : 4096) : 20000);
  } catch (err) {
    return err instanceof RangeError
      ? error(413, 'too_large', 'Request body is too large.')
      : error(400, 'body', 'Could not read the request.');
  }
  if (body && !isJSON(request.headers)) return error(415, 'media', 'Send JSON.');

  const cookies = (request.headers.get('Cookie') || '').split(';').map(tokenFromCookie).filter(Boolean);
  if (cookies.length > 1) return error(400, 'session', 'Ambiguous ranked session.');
  const headers = new Headers({ Accept: 'application/json', Origin: HOST });
  if (body) headers.set('Content-Type', 'application/json');
  if (cookies.length) headers.set('Cookie', COOKIE + '=' + cookies[0]);

  try {
    const upstream = await fetch(upstreamURL.href, {
      method: request.method,
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if ((upstream.status >= 300 && upstream.status < 400) || !isJSON(upstream.headers)) {
      return error(502, 'service', 'The ranked service is unavailable.');
    }
    const data = await boundedBody(upstream, studio ? 1024 * 1024 : 65536);
    if (!data) return error(502, 'service', 'The ranked service returned an empty response.');
    const responseHeaders = baseHeaders();
    if (upstream.ok && url.pathname === API + '/session') {
      const issued = upstream.headers.getSetCookie?.() ?? [upstream.headers.get('Set-Cookie') || ''];
      const token = issued.map(line => tokenFromCookie(line.split(';')[0])).find(Boolean);
      if (token) {
        // Bind the credential to this game's API on the browser-facing Netlify origin.
        const secure = url.protocol === 'https:' ? '; Secure' : '';
        responseHeaders.set('Set-Cookie', COOKIE + '=' + token + '; Path=' + API + '; HttpOnly; SameSite=Strict; Max-Age=31536000' + secure);
      } else if (!cookies.length) {
        return error(502, 'session', 'The ranked service could not start a session.');
      }
    }
    return new Response(data, { status: upstream.status, headers: responseHeaders });
  } catch {
    return error(502, 'service', 'Could not reach the ranked service. Try again.');
  }
}
