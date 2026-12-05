// Track Rush online server (Vercel function at /api/rush).
// Every change to the online data goes through here: leaderboard times (each run is driven again with
// the game's own physics first), racing names, likes, published tracks and challenge links.
// The browser sends its player ID with a secret key that only its own storage knows; the first key used
// with an ID owns it. The Firestore rules let browsers read but not write.
//
// So that each visit reads only a few documents, the server also keeps summaries up to date:
//   boards/{key}     the top 100 of one leaderboard (a track, a daily, an Endless Rush day)
//   boards/_gallery  the newest player tracks, with their like counts and record holders
// A browser reads one of these instead of every player's document.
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
const ID = /^p[a-z0-9]{8,40}$/, KEY = /^[A-Za-z0-9_-]{43}$/, TRACK_ID = /^t[a-f0-9]{32}$/, BOARD_KEY = /^[a-z0-9-]{1,40}$/i;
const sha = text => createHash('sha256').update(text).digest('hex');
const sameHash = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const newId = prefix => prefix + randomBytes(16).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);
// Compares stored values whatever order their fields come back in.
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const same = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
async function inBatches(items, size, work) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(work)));
  return out;
}

// Per-instance memory: owners already checked, and simple rate limits.
const owners = new Map(), recent = new Map(), claims = new Map(), counters = new Map();
function remember(map, key, value, max = 5000) { if (map.size >= max) map.clear(); map.set(key, value); }
function tooSoon(key, ms) {
  const now = Date.now(), last = recent.get(key) || 0;
  if (now - last < ms) return true;
  remember(recent, key, now, 20000);
  return false;
}
// More than `max` requests within `ms` for this key (for example one internet connection).
function overLimit(key, max, ms) {
  const now = Date.now(), c = counters.get(key);
  if (c && c.until > now) { c.n++; return c.n > max; }
  remember(counters, key, { n: 1, until: now + ms }, 20000);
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

// ---------------------------------------------------------------- leaderboard top lists (boards/{key})
const BOARD_SIZE = 100;
const isEndlessKey = key => /^e\d{8}$/.test(key);
const isPlayerKey = key => key.startsWith('c') && !builtInCourse(key);
// The floor the game always used: 60% of a campaign track's fastest medal, 1 second elsewhere.
// Lower times were stored before the database rules existed and cannot be real.
function floorSteps(key) {
  const def = Game.TRACKS.find(d => (d.recordId || d.id) === key);
  return def?.medals ? Math.floor(0.6 * def.medals[0] * 120) : 120;
}
// One row of a board, made from a player's score document. Null when that player has no time to show.
function boardEntry(id, doc, key) {
  const rec = doc?.t?.[key];
  if (!rec || !Number.isSafeInteger(rec.s)) return null;
  if (isEndlessKey(key) ? rec.s < 120 || rec.s > 216000 : rec.s < floorSteps(key)) return null;
  if (Array.isArray(rec.car) && rec.car[0] === Game.OWNER_CAR_STYLE) return null;
  const row = { id, s: rec.s };
  if (Array.isArray(rec.car) && rec.car.every(Number.isFinite)) row.car = rec.car.slice(0, 6);
  if (Number.isSafeInteger(rec.at)) row.at = rec.at;
  if (Number.isSafeInteger(rec.handlingVersion)) row.handlingVersion = rec.handlingVersion;
  if (typeof rec.hasReplay === 'boolean') row.hasReplay = rec.hasReplay;
  if (rec.vf === 1) row.vf = 1;
  const name = cleanName(doc.racingName);
  if (name) row.name = name;
  if (Game.TAG_IDS.has(doc.nametag)) row.nametag = doc.nametag;
  if (Game.TAG_COLOR_IDS.has(doc.nametagColor)) row.nametagColor = doc.nametagColor;
  return row;
}
const ranking = endless => endless ? (a, b) => b.s - a.s || (a.at ?? 0) - (b.at ?? 0) : (a, b) => a.s - b.s || (a.at ?? 0) - (b.at ?? 0);
function placed(top, id, row, endless) {
  const list = top.filter(r => r.id !== id);
  if (row) list.push(row);
  return list.sort(ranking(endless)).slice(0, BOARD_SIZE);
}
async function readBoard(key) {
  const d = await db.getDoc('boards/' + key);
  const top = d.exists && d.data?.v === 1 && Array.isArray(d.data.top)
    ? d.data.top.filter(r => r && typeof r.id === 'string' && Number.isSafeInteger(r.s)) : null;
  return { exists: d.exists, updateTime: d.updateTime, top };
}
// The first time a board is needed, it is made from the score documents (one query, at most 120 reads).
async function buildBoard(key, without = null) {
  const endless = isEndlessKey(key);
  const rows = await db.topByField('scores', ['t', key, 's'], { descending: endless, limit: BOARD_SIZE + 20,
    ...(endless ? { min: 120, max: 216000 } : { min: floorSteps(key) }),
    select: [['t', key], ['racingName'], ['nametag'], ['nametagColor']] });
  return rows.filter(r => r.id !== without).map(r => boardEntry(r.id, r.data, key)).filter(Boolean)
    .sort(ranking(endless)).slice(0, BOARD_SIZE);
}
const boardWrite = (key, current, top) => ({ path: 'boards/' + key, data: { v: 1, top, at: Date.now() },
  ...(current.exists ? { updateTime: current.updateTime } : { exists: false }) });
const recordOf = top => top?.[0] ? { s: top[0].s, id: top[0].id, ...(top[0].name ? { name: top[0].name } : {}) } : null;
// Change this player's row on these boards: `change` returns the new row, or null to remove it.
// Returns the player-track boards whose record holder changed.
async function updateBoards(id, keys, change) {
  const recordChanged = new Set();
  let todo = keys.filter(k => BOARD_KEY.test(k)).slice(0, 400);
  for (let attempt = 0; attempt < 3 && todo.length; attempt++) {
    const reads = await inBatches(todo, 20, async key => ({ key, ...(await readBoard(key)) }));
    const retry = [];
    await inBatches(reads, 10, async r => {
      const i = r.top ? r.top.findIndex(row => row.id === id) : -1;
      if (i < 0) return;
      const row = change(r.top[i]);
      let top;
      if (row) { top = r.top.slice(); top[i] = row; }
      else if (r.top.length >= BOARD_SIZE) top = await buildBoard(r.key, id);   // the next player moves up
      else top = r.top.filter(x => x.id !== id);
      if (same(top, r.top)) return;
      try {
        await db.commit([boardWrite(r.key, r, top)]);
        if (isPlayerKey(r.key) && !same(recordOf(top), recordOf(r.top))) recordChanged.add(r.key);
      } catch (e) { if (e.code === 'conflict') retry.push(r.key); else throw e; }
    });
    todo = retry;
  }
  return [...recordChanged];
}
// Who may ask for a board: built-in courses, recent Endless Rush days, and published player tracks.
async function checkBoardKey(key, tid) {
  if (!BOARD_KEY.test(key)) fail(400, 'course', 'Unknown leaderboard.');
  if (isEndlessKey(key)) {
    const date = key.slice(1, 5) + '-' + key.slice(5, 7) + '-' + key.slice(7), at = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== date || date < '2026-01-01' || at > Date.now() + 864e5)
      fail(404, 'course', 'Unknown leaderboard.');
    return;
  }
  const course = builtInCourse(key);
  if (course?.closed) fail(409, 'closed', 'This daily track has ended.');
  if (course) return;
  if (!TRACK_ID.test(tid)) fail(404, 'course', 'Unknown leaderboard.');
  const t = await db.getDoc('tracks/' + tid);
  if (!t.exists || typeof t.data.code !== 'string' || playerCourseKey(t.data.code) !== key) fail(404, 'course', 'Unknown leaderboard.');
}
// GET ?op=board&key=…[&track=…]: the board, made first if nobody has asked for it yet.
async function ensureBoard(key, tid) {
  const current = await readBoard(key);
  if (current.top) return { ok: true, top: current.top };
  await checkBoardKey(key, tid);
  const top = await buildBoard(key);
  try { await db.commit([boardWrite(key, current, top)]); }
  catch (e) {
    if (e.code !== 'conflict') throw e;
    return { ok: true, top: (await readBoard(key)).top || top };
  }
  if (isPlayerKey(key) && top.length) await syncRecords([key]).catch(() => {});
  return { ok: true, top };
}

// ---------------------------------------------------------------- the player track list (boards/_gallery)
const GALLERY = 'boards/_gallery', GALLERY_SIZE = 60;
function galleryEntry(t) {
  if (!t || t.v !== 1 || typeof t.code !== 'string' || t.code.length > 6000 || !validWorld(t.world) || typeof t.name !== 'string' ||
      Game.blockedRacingName(t.name) || Game.blockedRacingName(String(t.authorName || '')) || typeof t.by !== 'string' ||
      !Number.isSafeInteger(t.at) || !Number.isSafeInteger(t.author?.steps) || t.author.steps < 120 || typeof t.author.replay !== 'string') return null;
  const trk = Game.buildTrack(t.code);
  if (trk.errors.length || !trk.hasFinish) return null;
  return { v: 1, key: playerCourseKey(t.code), name: t.name.slice(0, 32), world: t.world, code: t.code, by: t.by,
    authorName: String(t.authorName || 'Builder').slice(0, 32), at: t.at, author: { replay: t.author.replay, steps: t.author.steps } };
}
async function readGallery() {
  const d = await db.getDoc(GALLERY);
  const ok = d.exists && d.data?.v === 1 && d.data.tracks && typeof d.data.tracks === 'object' && !Array.isArray(d.data.tracks);
  return { exists: d.exists, updateTime: d.updateTime, tracks: ok ? d.data.tracks : null };
}
// Change the list with `change(tracks)` and save only the tracks that changed. Retried if someone else
// changed the list meanwhile. Does nothing before the list exists (it is made on first view).
async function patchGallery(change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const gallery = await readGallery();
    if (!gallery.tracks) return;
    const next = structuredClone(gallery.tracks);
    change(next);
    const data = { tracks: {} }, mask = [];
    for (const tid of new Set([...Object.keys(gallery.tracks), ...Object.keys(next)])) {
      if (same(gallery.tracks[tid], next[tid])) continue;
      mask.push(db.fieldPath('tracks', tid));
      if (next[tid]) data.tracks[tid] = next[tid];
    }
    if (!mask.length) return;
    try { await db.commit([{ path: GALLERY, data, mask, updateTime: gallery.updateTime }]); return; }
    catch (e) { if (e.code !== 'conflict') throw e; }
  }
}
// Copy the record holder of these player-track boards to the tracks that use them.
async function syncRecords(keys) {
  const records = new Map(await inBatches(keys, 10, async key => [key, recordOf((await readBoard(key)).top)]));
  await patchGallery(tracks => {
    for (const t of Object.values(tracks)) if (records.has(t.key)) t.record = records.get(t.key);
  });
}
async function addToGallery(tid, track) {
  const entry = galleryEntry(track);
  if (!entry) return;
  await patchGallery(tracks => {
    tracks[tid] = { ...entry, likes: 0, record: null };
    const newest = Object.keys(tracks).sort((a, b) => (tracks[b].at ?? 0) - (tracks[a].at ?? 0));
    for (const old of newest.slice(GALLERY_SIZE)) delete tracks[old];
  });
}
// The first time the list is needed: the newest valid tracks, their likes and their records.
async function buildGallery() {
  const rows = await db.topByField('tracks', ['at'], { descending: true, limit: GALLERY_SIZE + 20 });
  const tracks = {};
  for (const r of rows) {
    const t = TRACK_ID.test(r.id) && galleryEntry(r.data);
    if (t && Object.keys(tracks).length < GALLERY_SIZE) tracks[r.id] = t;
  }
  const keys = [...new Set(Object.values(tracks).map(t => t.key))];
  const records = new Map(await inBatches(keys, 10, async key => {
    const current = await readBoard(key);
    let top = current.top;
    if (!top) {
      top = await buildBoard(key);
      await db.commit([boardWrite(key, current, top)]).catch(e => { if (e.code !== 'conflict') throw e; });
    }
    return [key, recordOf(top)];
  }));
  await inBatches(Object.keys(tracks), 10, async tid => {
    tracks[tid].likes = await db.countWhere('scores', ['likes', tid], 1);
    tracks[tid].record = records.get(tracks[tid].key) ?? null;
  });
  const current = await db.getDoc(GALLERY);
  try {
    await db.commit([{ path: GALLERY, data: { v: 1, tracks, at: Date.now() },
      ...(current.exists ? { updateTime: current.updateTime } : { exists: false }) }]);
  } catch (e) {
    if (e.code !== 'conflict') throw e;
    return (await readGallery()).tracks || tracks;
  }
  return tracks;
}
let galleryBuild = null;
// GET ?op=gallery: the list, made first if nobody has asked for it yet.
async function ensureGallery() {
  const gallery = await readGallery();
  if (gallery.tracks) return { ok: true, tracks: gallery.tracks };
  if (!galleryBuild) galleryBuild = buildGallery().finally(() => { galleryBuild = null; });
  return { ok: true, tracks: await galleryBuild };
}

// ---------------------------------------------------------------- leaderboard time
async function opTime(b, id, auth) {
  const key = typeof b.track?.key === 'string' ? b.track.key : '';
  if (!BOARD_KEY.test(key)) fail(400, 'course', 'Unknown course.');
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
  for (let attempt = 0; attempt < 5; attempt++) {
    const doc = await db.getDoc('scores/' + id), old = doc.data?.t?.[key];
    // A checked time stays until it is beaten. A time from before checking gives way to any checked one.
    if (old?.vf && Number.isSafeInteger(old.s) && old.s <= rec.s) return { ok: true, steps: rec.s, saved: false, best: old.s };
    const current = await readBoard(key), before = current.top || await buildBoard(key);
    const top = placed(before, id, boardEntry(id, { ...doc.data, ...(name ? { racingName: name } : {}), t: { [key]: rec } }, key), false);
    const writes = [
      { path: 'scores/' + id, data: { t: { [key]: rec }, ...(name ? { racingName: name } : {}) },
        mask: [db.fieldPath('t', key), ...(name ? ['racingName'] : [])], ...(doc.exists ? { updateTime: doc.updateTime } : { exists: false }) },
      { path: 'ghosts/' + id + '/g/' + key, data: ghost },
    ];
    if (!current.top || !same(top, before)) writes.push(boardWrite(key, current, top));
    try {
      await db.commit(writes);
      if (isPlayerKey(key) && !same(recordOf(top), recordOf(before))) await syncRecords([key]).catch(() => {});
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
  for (let attempt = 0; attempt < 5; attempt++) {
    const doc = await db.getDoc('scores/' + id), old = doc.data?.t?.[key];
    if (old?.vf && Number.isSafeInteger(old.s) && old.s >= rec.s) return { ok: true, meters: rec.s, saved: false, best: old.s };
    const current = await readBoard(key), before = current.top || await buildBoard(key);
    const top = placed(before, id, boardEntry(id, { ...doc.data, ...(name ? { racingName: name } : {}), t: { [key]: rec } }, key), true);
    const writes = [{ path: 'scores/' + id, data: { t: { [key]: rec }, ...(name ? { racingName: name } : {}) },
      mask: [db.fieldPath('t', key), ...(name ? ['racingName'] : [])], ...(doc.exists ? { updateTime: doc.updateTime } : { exists: false }) }];
    if (!current.top || !same(top, before)) writes.push(boardWrite(key, current, top));
    try {
      await db.commit(writes);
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
  if (tooSoon('profile:' + id, 1500)) fail(429, 'slow-down', 'Slow down a little.');
  const writes = [{ path: 'scores/' + id, data, mask }];
  if (data.racingName) writes.push({ path: 'players/' + id, data: { name: data.racingName } });
  await db.commit(writes);
  // The top lists show the name and tag too.
  const doc = await db.getDoc('scores/' + id);
  const changed = await updateBoards(id, Object.keys(doc.data?.t || {}), row => {
    const next = { ...row };
    for (const [field, stored] of [['name', 'racingName'], ['nametag', 'nametag'], ['nametagColor', 'nametagColor']]) {
      if (!mask.includes(stored)) continue;
      if (data[stored]) next[field] = data[stored]; else delete next[field];
    }
    return next;
  });
  if (changed.length) await syncRecords(changed).catch(() => {});
  return { ok: true };
}

// ---------------------------------------------------------------- likes on player tracks
async function opLike(b, id, auth) {
  const tid = typeof b.track === 'string' ? b.track : '';
  if (!TRACK_ID.test(tid)) fail(400, 'course', 'Unknown track.');
  await auth();
  if (tooSoon('like:' + id, 300)) fail(429, 'slow-down', 'Slow down a little.');
  const want = !!b.on;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [doc, gallery] = await Promise.all([db.getDoc('scores/' + id), readGallery()]);
    const t = gallery.tracks?.[tid];
    let likes = Number.isSafeInteger(t?.likes) ? t.likes : null;
    if (!!doc.data?.likes?.[tid] === want) return { ok: true, likes };
    const writes = [{ path: 'scores/' + id, data: want ? { likes: { [tid]: 1 } } : {}, mask: [db.fieldPath('likes', tid)],
      ...(doc.exists ? { updateTime: doc.updateTime } : { exists: false }) }];
    if (t) {
      likes = Math.max(0, (likes ?? 0) + (want ? 1 : -1));
      writes.push({ path: GALLERY, data: { tracks: { [tid]: { likes } } }, mask: [db.fieldPath('tracks', tid, 'likes')], updateTime: gallery.updateTime });
    }
    try { await db.commit(writes); return { ok: true, likes }; }
    catch (e) { if (e.code !== 'conflict') throw e; }
  }
  fail(409, 'busy', 'Too many likes at once. Try again.');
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
  await addToGallery(tid, track).catch(e => console.error('rush gallery', e));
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
  const doc = await db.getDoc('scores/' + id);
  // Leave every top list (on a full list, the next player moves up), then the player track list.
  const changed = await updateBoards(id, Object.keys(doc.data?.t || {}), () => null);
  const own = await db.findIds('tracks', 'by', id), liked = doc.data?.likes || {};
  await patchGallery(tracks => {
    for (const tid of own) delete tracks[tid];
    for (const tid of Object.keys(liked)) if (liked[tid] && tracks[tid]) tracks[tid].likes = Math.max(0, (tracks[tid].likes || 0) - 1);
  });
  if (changed.length) await syncRecords(changed).catch(() => {});
  const writes = [];
  for (const g of await db.listIds('ghosts/' + id + '/g')) writes.push({ path: 'ghosts/' + id + '/g/' + g, delete: true });
  for (const t of own) writes.push({ path: 'tracks/' + t, delete: true });
  for (const path of ['scores/' + id, 'players/' + id, 'owners/' + id]) writes.push({ path, delete: true });
  for (let i = 0; i < writes.length; i += 400) await db.commit(writes.slice(i, i + 400));
  owners.delete(id);
  return { ok: true, removed: writes.length };
}

const OPS = { time: opTime, endless: opEndless, profile: opProfile, like: opLike, track: opTrack, link: opLink, forget: opForget };

export async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (request.method === 'GET') {
      const url = new URL(request.url), op = url.searchParams.get('op');
      if (op === 'status') return new Response(JSON.stringify({ ok: true, configured: db.configured(), version: 2 }), {
        status: 200, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
      if (op === 'check') {
        // For the owner: is the server key set up and can it reach the database?
        if (!db.configured()) return reply(200, { ok: false, configured: false, message: 'FIREBASE_SERVICE_ACCOUNT is not set in Vercel.' });
        await db.getDoc('owners/_check');
        return reply(200, { ok: true, configured: true, message: 'The server key works.' });
      }
      if (op === 'board' || op === 'gallery') {
        if (!db.configured()) fail(503, 'not-configured', 'The online server is not set up yet.');
        if (overLimit('get:' + ip, 60, 60000)) fail(429, 'slow-down', 'Too many requests. Try again in a minute.');
        if (op === 'gallery') return reply(200, await ensureGallery());
        return reply(200, await ensureBoard(url.searchParams.get('key') || '', url.searchParams.get('track') || ''));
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
