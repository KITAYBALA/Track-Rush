// Track Rush online server (Vercel function at /api/rush).
// Every change to the online data goes through here: leaderboard times (each run is driven again with
// the game's own physics first), racing names, likes, published tracks and challenge links.
// The browser sends its player ID with a secret key that only its own storage knows; the first key used
// with an ID owns it. The Firestore rules let browsers read but not write.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as db from '../server/firestore.mjs';
import { builtInCourse, playerCourseKey, checkRunShape, replay, packFrames, validWorld, Game } from '../server/verify.mjs';
import { checkEndlessShape, replayEndless, endlessKey } from '../server/endless.mjs';

const MAX_BODY = 600 * 1024;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const reply = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const fail = (status, error, message) => { throw Object.assign(new Error(message), { status, code: error }); };
const ID = /^p[a-z0-9]{8,40}$/, KEY = /^[A-Za-z0-9_-]{43}$/, TRACK_ID = /^t[a-f0-9]{32}$/;
const sha = text => createHash('sha256').update(text).digest('hex');
const sameHash = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const newId = prefix => prefix + randomBytes(16).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);

// Per-instance memory: owners already checked, and simple rate limits.
const owners = new Map(), recent = new Map(), claims = new Map();
function remember(map, key, value, max = 5000) { if (map.size >= max) map.clear(); map.set(key, value); }
function tooSoon(key, ms) {
  const now = Date.now(), last = recent.get(key) || 0;
  if (now - last < ms) return true;
  remember(recent, key, now, 20000);
  return false;
}

async function owner(id, key, ip) {
  if (typeof id !== 'string' || !ID.test(id) || typeof key !== 'string' || !KEY.test(key)) fail(400, 'player', 'Unknown player.');
  const h = sha(key), known = owners.get(id);
  if (known) { if (!sameHash(known, h)) fail(403, 'player', 'This player belongs to another device.'); return; }
  const doc = await db.getDoc('owners/' + id);
  if (doc.exists) {
    if (!sameHash(doc.data.h, h)) fail(403, 'player', 'This player belongs to another device.');
  } else {
    // First contact: this device's key now owns the ID. A burst of new IDs from one address is refused.
    const now = Date.now(), c = claims.get(ip);
    if (c && c.until > now && c.n >= 30) fail(429, 'slow-down', 'Too many new players from this connection. Try again later.');
    remember(claims, ip, c && c.until > now ? { n: c.n + 1, until: c.until } : { n: 1, until: now + 3600000 });
    try { await db.commit([{ path: 'owners/' + id, data: { h, at: now }, exists: false }]); }
    catch (e) {
      if (e.code !== 'conflict') throw e;
      const again = await db.getDoc('owners/' + id);
      if (!again.exists || !sameHash(again.data.h, h)) fail(403, 'player', 'This player belongs to another device.');
    }
  }
  remember(owners, id, h);
}
// A daily allowance kept on the owner record (published tracks, challenge links).
async function allowance(id, field, limit) {
  const doc = await db.getDoc('owners/' + id), day = today();
  const used = doc.data?.day === day ? (doc.data[field] || 0) : 0;
  if (used >= limit) fail(429, 'limit', 'Daily limit reached. Try again tomorrow.');
  const counts = doc.data?.day === day ? { pub: doc.data.pub || 0, link: doc.data.link || 0 } : { pub: 0, link: 0 };
  counts[field] = used + 1;
  return { path: 'owners/' + id, data: { day, ...counts }, mask: ['day', 'pub', 'link'], updateTime: doc.updateTime };
}
const cleanName = value => typeof value === 'string' ? Game.normalizeRacingName(value) : '';
const condOf = (run, rain) => ({ time: run.cond?.time === 'night' ? 'night' : 'day',
  weather: rain ? 'rain' : run.cond?.weather === 'fog' ? 'fog' : 'clear' });

// ---------------------------------------------------------------- leaderboard time
async function opTime(b, id, auth) {
  const key = typeof b.track?.key === 'string' ? b.track.key : '';
  if (!/^[a-z0-9-]{1,40}$/i.test(key)) fail(400, 'course', 'Unknown course.');
  const run = b.run, shape = checkRunShape(run);
  if (shape) fail(400, 'run', 'This run cannot be checked (' + shape + ').');
  const tid = typeof b.track?.id === 'string' ? b.track.id : '';
  let course = builtInCourse(key);
  if (course?.closed) fail(409, 'closed', 'This daily track has ended.');
  if (!course && !TRACK_ID.test(tid)) fail(404, 'course', 'Unknown course.');
  if (course?.daily && run.drive.rain) fail(400, 'run', 'Daily tracks are raced in clear weather.');
  await auth();
  if (tooSoon('time:' + id, 900)) fail(429, 'slow-down', 'Too many times at once. Try again.');
  if (!course) {
    const t = await db.getDoc('tracks/' + tid);
    if (!t.exists || typeof t.data.code !== 'string' || playerCourseKey(t.data.code) !== key) fail(404, 'course', 'Unknown course.');
    course = { code: t.data.code, world: t.data.world };
  }
  const out = replay(course.code, run);
  if (!out.ok) fail(422, 'unverified', 'This run did not reach the finish when it was checked (' + out.reason + ').');
  const at = Date.now(), car = run.car.slice(0, 6);
  const rec = { s: out.steps, car, at, hasReplay: true, handlingVersion: run.handlingVersion, vf: 1 };
  const ghost = { handlingVersion: run.handlingVersion, cond: condOf(run, run.drive.rain), s: out.steps, at, car, ...packFrames(out.frames) };
  const name = cleanName(b.name);
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = await db.getDoc('scores/' + id), old = doc.data?.t?.[key];
    // A checked time stays until it is beaten. A time from before checking gives way to any checked one.
    if (old?.vf && Number.isSafeInteger(old.s) && old.s <= rec.s) return { ok: true, steps: rec.s, saved: false, best: old.s };
    try {
      await db.commit([
        { path: 'scores/' + id, data: { t: { [key]: rec }, ...(name ? { racingName: name } : {}) },
          mask: [db.fieldPath('t', key), ...(name ? ['racingName'] : [])], ...(doc.exists ? { updateTime: doc.updateTime } : { exists: false }) },
        { path: 'ghosts/' + id + '/g/' + key, data: ghost },
      ]);
      return { ok: true, steps: rec.s, saved: true, best: rec.s };
    } catch (e) { if (e.code !== 'conflict') throw e; }
  }
  fail(409, 'busy', 'The leaderboard was busy. Try again.');
}

// ---------------------------------------------------------------- Endless Rush distance
async function opEndless(b, id, auth) {
  const shape = checkEndlessShape(b.run);
  if (shape) fail(400, 'run', 'This run cannot be checked (' + shape + ').');
  const key = endlessKey(b.run.date);
  if (!key) fail(409, 'closed', 'This Endless Rush day has ended.');
  await auth();
  if (tooSoon('time:' + id, 900)) fail(429, 'slow-down', 'Too many runs at once. Try again.');
  const out = replayEndless(b.run);
  if (!out.ok) fail(422, 'unverified', 'This run could not be checked (' + out.reason + ').');
  const rec = { s: out.meters, car: b.run.car.slice(0, 6), at: Date.now(), hasReplay: false, handlingVersion: b.run.handlingVersion, vf: 1 };
  const name = cleanName(b.name);
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = await db.getDoc('scores/' + id), old = doc.data?.t?.[key];
    if (old?.vf && Number.isSafeInteger(old.s) && old.s >= rec.s) return { ok: true, meters: rec.s, saved: false, best: old.s };
    try {
      await db.commit([{ path: 'scores/' + id, data: { t: { [key]: rec }, ...(name ? { racingName: name } : {}) },
        mask: [db.fieldPath('t', key), ...(name ? ['racingName'] : [])], ...(doc.exists ? { updateTime: doc.updateTime } : { exists: false }) }]);
      return { ok: true, meters: rec.s, saved: true, best: rec.s };
    } catch (e) { if (e.code !== 'conflict') throw e; }
  }
  fail(409, 'busy', 'The leaderboard was busy. Try again.');
}

// ---------------------------------------------------------------- name and driver tag
async function opProfile(b, id, auth) {
  const data = {}, mask = [];
  if ('name' in b) {
    const name = cleanName(b.name);
    if (!name) fail(400, 'name', 'That name is not allowed. Please choose another one.');
    data.racingName = name; mask.push('racingName');
  }
  for (const [field, list, stored] of [['tag', Game.TAG_IDS, 'nametag'], ['color', Game.TAG_COLOR_IDS, 'nametagColor']]) {
    if (!(field in b)) continue;
    if (b[field] !== null && !list.has(b[field])) fail(400, 'badge', 'Unknown driver tag or colour.');
    if (b[field]) data[stored] = b[field];
    mask.push(stored);
  }
  if (!mask.length) return { ok: true };
  await auth();
  const writes = [{ path: 'scores/' + id, data, mask }];
  if (data.racingName) writes.push({ path: 'players/' + id, data: { name: data.racingName } });
  await db.commit(writes);
  return { ok: true };
}

// ---------------------------------------------------------------- likes on player tracks
async function opLike(b, id, auth) {
  const tid = typeof b.track === 'string' ? b.track : '';
  if (!TRACK_ID.test(tid)) fail(400, 'course', 'Unknown track.');
  await auth();
  if (tooSoon('like:' + id, 300)) fail(429, 'slow-down', 'Slow down a little.');
  await db.commit([{ path: 'scores/' + id, data: b.on ? { likes: { [tid]: 1 } } : {}, mask: [db.fieldPath('likes', tid)] }]);
  return { ok: true };
}

// ---------------------------------------------------------------- publishing a player track
async function opTrack(b, id, auth) {
  const name = typeof b.name === 'string' ? b.name.replace(/[^\p{L}\p{N} .,!?'&()-]/gu, '').trim().slice(0, 32) : '';
  if (!name || Game.blockedRacingName(name)) fail(400, 'name', 'That name is not allowed. Please choose another one.');
  if (!validWorld(b.world)) fail(400, 'course', 'Unknown world.');
  const code = typeof b.code === 'string' && b.code.length <= 6000 ? b.code : '';
  const trk = code && Game.buildTrack(code);
  if (!trk || trk.errors.length || !trk.hasFinish) fail(400, 'course', 'This layout cannot be published.');
  const run = b.run, shape = checkRunShape(run);
  if (shape) fail(400, 'run', 'This test drive cannot be checked (' + shape + ').');
  await auth();
  if (tooSoon('track:' + id, 2000)) fail(429, 'slow-down', 'Slow down a little.');
  const limit = await allowance(id, 'pub', 10);   // before the replay, so a player at the limit costs no checking
  const out = replay(code, run);
  if (!out.ok) fail(422, 'unverified', 'The test drive did not reach the finish when it was checked (' + out.reason + ').');
  const replayId = newId('author-'), tid = newId('t'), at = Date.now();
  const authorName = cleanName(b.authorName) || 'Builder', packed = packFrames(out.frames);
  const ghost = { v: 1, replay: replayId, code, world: b.world, racingName: authorName, cond: condOf(run, run.drive.rain),
    handlingVersion: run.handlingVersion, steps: out.steps, car: run.car.slice(0, 6), every: packed.every, f: packed.f,
    splits: out.splits, splitOrder: out.splitOrder, finishGate: out.finishGate };
  const track = { v: 1, name, world: b.world, code, by: id, authorName, at, author: { replay: replayId, steps: out.steps } };
  await db.commit([{ path: 'ghosts/' + id + '/g/' + replayId, data: ghost, exists: false },
    { path: 'tracks/' + tid, data: track, exists: false }, limit]);
  return { ok: true, id: tid, track, steps: out.steps };
}

// ---------------------------------------------------------------- challenge links (a shared ghost)
async function opLink(b, id, auth) {
  const token = typeof b.token === 'string' && b.token.length > 0 && b.token.length <= 180000 ? b.token : '';
  if (!token) fail(400, 'link', 'This challenge cannot be saved.');
  await auth();
  const limit = await allowance(id, 'link', 60), linkId = newId('link-');
  await db.commit([{ path: 'ghosts/' + id + '/g/' + linkId, data: { v: 1, token }, exists: false }, limit]);
  return { ok: true, uid: id, id: linkId };
}

// ---------------------------------------------------------------- delete everything this player put online
async function opForget(b, id, auth) {
  await auth();
  const writes = [];
  for (const g of await db.listIds('ghosts/' + id + '/g')) writes.push({ path: 'ghosts/' + id + '/g/' + g, delete: true });
  for (const t of await db.findIds('tracks', 'by', id)) writes.push({ path: 'tracks/' + t, delete: true });
  for (const path of ['scores/' + id, 'players/' + id, 'owners/' + id]) writes.push({ path, delete: true });
  for (let i = 0; i < writes.length; i += 400) await db.commit(writes.slice(i, i + 400));
  owners.delete(id);
  return { ok: true, removed: writes.length };
}

const OPS = { time: opTime, endless: opEndless, profile: opProfile, like: opLike, track: opTrack, link: opLink, forget: opForget };

export async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    if (request.method === 'GET') {
      const op = new URL(request.url).searchParams.get('op');
      if (op === 'status') return new Response(JSON.stringify({ ok: true, configured: db.configured(), version: 1 }), {
        status: 200, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
      if (op === 'check') {
        // For the owner: is the server key set up and can it reach the database?
        if (!db.configured()) return reply(200, { ok: false, configured: false, message: 'FIREBASE_SERVICE_ACCOUNT is not set in Vercel.' });
        await db.getDoc('owners/_check');
        return reply(200, { ok: true, configured: true, message: 'The server key works.' });
      }
      fail(404, 'op', 'Unknown request.');
    }
    if (request.method !== 'POST') fail(405, 'method', 'Use POST.');
    if (!db.configured()) fail(503, 'not-configured', 'The online server is not set up yet.');
    const text = await request.text();
    if (text.length > MAX_BODY) fail(413, 'too-big', 'This request is too large.');
    let body;
    try { body = JSON.parse(text); } catch { fail(400, 'json', 'Bad request.'); }
    const run = OPS[body?.op];
    if (!run) fail(404, 'op', 'Unknown request.');
    const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (typeof body.id !== 'string' || !ID.test(body.id) || typeof body.key !== 'string' || !KEY.test(body.key)) fail(400, 'player', 'Unknown player.');
    // Each request checks its own data first (cheap), then the player's key, then does the work.
    return reply(200, await run(body, body.id, () => owner(body.id, body.key, ip)));
  } catch (e) {
    const status = Number.isInteger(e.status) ? e.status : 500;
    if (status >= 500 && e.code !== 'not-configured') console.error('rush', e);
    return reply(status, { ok: false, error: e.code || 'server', message: status >= 500 && !e.code ? 'Server error. Try again.' : e.message });
  }
}
export default { fetch: handle };
