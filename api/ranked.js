// Vercel entry point for Ranked and the Track Studio.
// vercel.json sends every /api/ranked/v1/... address here, with the part after v1/ in ?__path=.
// This puts the original address back together and hands it to the same relay the Netlify version uses,
// so both hosts check requests the same way and talk to the same game server.
import relay from '../netlify/functions/ranked.mjs';

const API = '/api/ranked/v1';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.searchParams.get('__path');
    // Vercel also adds the rewrite's own values (such as path) to the address. Remove them, so the relay
    // only sees what the game sent (for example ?cursor= on the community track list).
    url.searchParams.delete('__path');
    url.searchParams.delete('path');
    if (!url.pathname.startsWith(API + '/')) url.pathname = API + '/' + (path || '');
    // the relay only accepts exact known routes, so any other path (including "..") gets a 404
    const init = { method: request.method, headers: request.headers };
    if (request.method !== 'GET' && request.method !== 'HEAD') { init.body = request.body; init.duplex = 'half'; }
    return relay(new Request(url, init));
  },
};
