'use strict';
/* Track Rush — online: leaderboards, track gallery and live party races.
   Uses the page's shared storage (db), the viewer's identity (user) and the live room (room).
   When any of them is missing (for example opened outside claude.ai) the game simply stays offline. */

// One certificate per editor draft. Any layout/theme edit invalidates its certificate.
const authorRuns = new Map();
const authorSlot = () => G.editor.slot || 'editor';
const authorSaveKey = () => 'authorRun.' + authorSlot();
function handlingTag(run) {
  const version = run.handlingVersion;
  return Number.isSafeInteger(version) && version > 0 && version <= 65535 ? { handlingVersion: version } : {};
}
function immutableGhostId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return prefix + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
function currentAuthorRun() {
  if (!builderAllowed() || !G.editor) return null;
  const slot = authorSlot();
  if (!authorRuns.has(slot)) authorRuns.set(slot, store.get(authorSaveKey(), null));
  const proof = authorRuns.get(slot);
  return proof?.draft === G.editor.toks.join(' ') && proof.world === G.editor.theme ? proof : null;
}
function invalidateAuthorRun() {
  if (!editingDraft()) return;
  authorRuns.set(authorSlot(), null);
  store.del(authorSaveKey());
}
function rememberAuthorRun(def, result) {
  if (!builderAllowed() || !G.editor || G.mode !== 'test' || def.practice || !def.custom || def.world !== G.editor.theme) return;
  const draft = G.editor.toks.join(' ');
  if (def.code !== withRunoff(draft) || !result.frames?.length || !result.steps) return;
  const previous = currentAuthorRun();
  if (previous && previous.steps <= result.steps) return;
  // Keep the recorded finish pose in addition to regularly spaced samples.
  const regular = result.frames.length - 1;
  let stride = 1;
  while (Math.ceil(regular / stride) + 1 > 1600) stride *= 2;
  const f = [];
  for (let i = 0; i < regular; i += stride) f.push(...result.frames[i]);
  f.push(...result.frames[regular]);
  const proof = { v: 1, replay: immutableGhostId('author-'), draft, code: def.code, world: def.world,
    racingName: getRacingName(), cond: { time: G.world.cond.time || 'day', weather: G.world.cond.weather || 'clear' },
    ...handlingTag(result), steps: result.steps, car: result.car.slice(), every: GHOST_EVERY * stride, f,
    splits: result.splits.slice(), splitOrder: result.splitOrder.slice(), finishGate: result.finishGate, drive: result.drive };
  authorRuns.set(authorSlot(), proof);
  store.set(authorSaveKey(), proof);
}
function refreshPublishStatus() {
  const proof = currentAuthorRun(), status = $('estatus'), button = $('publishBtn');
  const line = document.createElement('span');
  line.className = proof ? 'ok' : 'warn';
  line.textContent = proof ? 'Author run ' + fmt(proof.steps * DT) : 'Finish a full test drive to publish';
  status.append(' · ', line);
  button.classList.remove('hidden');
  button.disabled = !editingDraft() || !proof;
  button.title = proof ? 'Publish with this verified author ghost' : line.textContent;
}

const online = (() => {
  const O = {
    ready: false, db: null, user: null, room: null, uid: null, canWrite: null,
    scores: new Map(), names: Object.create(null), synced: false, queue: Promise.resolve(),
    board: null, party: null, lobbyPeers: [], tagEls: new Map(), sendT: 0,
    // Your own score document, and the top list of the leaderboard that is open. Hosts that cannot listen
    // to single documents (legacy) read every player's document instead, as before.
    mine: null, legacy: false, boardFeed: null,
  };
  const exists = snap => typeof snap?.exists === 'function' ? snap.exists() : !!snap?.exists;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function nameOf(id, fallback = 'Someone') {
    if (id === O.uid) return getRacingName() || normalizeRacingName(myDoc().racingName) || 'You';
    return normalizeRacingName(O.scores.get(id)?.racingName) || O.names[id] || fallback;
  }
  function peerName(peer) {
    if (peer.sameTab || peer.by === O.uid) return nameOf(O.uid);
    return normalizeRacingName(peer.presence?.racingName) || nameOf(peer.by);
  }
  const pendingBests = new Map(), uploading = new Set();
  const feeds = { scores: { state: 'idle', revision: 0 } };
  const feedState = topic => navigator.onLine === false ? 'offline' : feeds[topic].state;

  function watch(topic) {
    const feed = feeds[topic];
    feed.stop?.();
    clearTimeout(feed.timeout);
    const revision = ++feed.revision;
    feed.state = 'loading';
    feed.timeout = setTimeout(() => {
      if (feed.revision !== revision || feed.state !== 'loading') return;
      feed.state = 'slow'; rerender();
    }, 8500);
    const fail = () => {
      if (feed.revision !== revision) return;
      clearTimeout(feed.timeout); feed.state = 'error';
      if (topic === 'scores') O.synced = false;
      rerender();
    };
    // After the first answer from the server (not the cache), post what waited on this device.
    const arrived = () => {
      if (feed.state !== 'live') { O.synced = false; return; }
      store.set('onlineSyncChecked', true);
      if (O.synced) return;
      O.synced = true;
      const saved = normalizeRacingName(myDoc().racingName);
      if (saved && !temporaryRacingName && !store.get('pendingRacingName', false) && saved !== getRacingName()) rememberRacingName(saved);
      syncLocalBests(); syncRacingName();
    };
    try {
      if (O.legacy) feed.stop = O.db.collection(topic).onSnapshot(snap => {
        if (feed.revision !== revision) return;
        clearTimeout(feed.timeout);
        feed.state = snap.metadata?.fromCache ? 'cached' : 'live';
        O.scores = new Map(snap.docs.map(d => [d.id, d.data()]));
        arrived(); resolveNames([...O.scores.keys()]); rerender();
      }, fail);
      // Only your own document. Leaderboards come from the server's top lists (watchBoard).
      else feed.stop = O.db.doc('scores/' + O.uid).onSnapshot(snap => {
        if (feed.revision !== revision) return;
        clearTimeout(feed.timeout);
        feed.state = snap.metadata?.fromCache ? 'cached' : 'live';
        O.mine = exists(snap) ? snap.data() : null;
        arrived(); rerender();
      }, fail);
    } catch (e) { fail(); }
  }
  function stateMessage(state) {
    const name = 'leaderboard times';
    if (state === 'live') return '';
    if (state === 'offline') return 'You are offline. Reconnect to load ' + name + '.';
    if (state === 'cached') return 'Live ' + name + ' are unavailable. Only cached data is shown.';
    if (state === 'error') return 'Could not load ' + name + '.';
    if (state === 'slow') return 'The server has not responded.';
    return 'Loading ' + name + '…';
  }
  function stateNotice(state) {
    const message = stateMessage(state);
    if (!message) return '';
    const retry = ['cached', 'slow', 'error', 'offline'].includes(state);
    return '<div class="bnote" role="status">' + message +
      (retry ? ' <button class="tlb" data-act="retryOnline">RETRY</button>' : '') + '</div>';
  }

  // ---------------------------------------------------------------- start
  async function init() {
    const [db, user, room] = await withNetworkTimeout(Promise.all([capability('db'), capability('user'), capability('room')]));
    if (!db || !user) throw Error('Online service unavailable');
    let uid = null;
    try { uid = await withNetworkTimeout(user.id()); } catch (e) { uid = null; }
    if (!uid) throw Error('Player profile unavailable');
    Object.assign(O, { db, user, room, uid });
    O.legacy = typeof db.doc?.('scores/' + uid)?.onSnapshot !== 'function';
    try { O.canWrite = await withNetworkTimeout(user.can('data.write')); } catch (e) { O.canWrite = null; }
    O.ready = true;
    watch('scores');
    if (O.boardFeed && !O.boardFeed.stop) { const f = O.boardFeed; O.boardFeed = null; watchBoard(f.key, f.endless, f.trackId); }
    serverMode().then(rerender);   // also decides whether the boards mark times from before checking
    if (room) {
      if (getRacingName() || walletReady) room.presence({ racingName: getRacingName() || null, ...tagPresence() }).catch(() => {});
      room.onPeers(ch => { O.lobbyPeers = ch.peers; resolveNames(ch.peers.map(p => p.by).filter(Boolean)); if (G.screen === 'party') renderParty(); if (G.screen === 'modes') refreshModes(); }, () => {});
    }
    if (G.screen === 'modes') refreshModes();
    if (G.screen === 'tracks') refreshTracks();
    if (G.screen === 'editor') refreshEditor();
  }
  async function resolveNames(ids) {
    const need = ids.filter(id => id && !(id in O.names) && id !== O.uid);
    if (!need.length) return;
    need.forEach(id => { O.names[id] = ''; });
    try {
      const ps = await O.user.profiles(need);
      for (const id of need) O.names[id] = (ps[id] && ps[id].name) || '';
      rerender();
    } catch (e) { /* names stay empty */ }
  }
  function rerender() {
    if (G.screen === 'modes') refreshModes();
    if (G.overlay === 'board' && O.board) O.board.render();
    if (G.screen === 'tracks' && tabWorld === 'community') renderGallery($('trackCards'));
    if (G.screen === 'party') renderParty();
  }
  function write(fn) {   // one write at a time
    const operation = O.queue.then(fn);
    O.queue = operation.catch(e => {
      if (e && e.code === 'invalid_argument' && O.canWrite !== true) { O.canWrite = false; toast('View-only: your times are not posted online', true); }
      else if (e && e.code === 'quota_exceeded') toast('Online storage is full', true);
    });
    return operation;
  }
  const myDoc = () => (O.legacy ? O.scores.get(O.uid) : O.mine) || { t: {}, likes: {} };

  // ---------------------------------------------------------------- the Track Rush server (api/rush.js)
  // It checks each leaderboard time by driving the recorded run again, and saves names, likes, tracks and
  // challenge links. Until its key is set up it answers 'not-configured', and the game writes to the
  // database directly as before.
  const RUSH_API = /(^|\.)vercel\.app$/.test(location.hostname) ? new URL('api/rush', location.href).href
    : 'https://track--rush.vercel.app/api/rush';
  const server = { state: 'unknown', asking: null };   // 'on' | 'off' | 'unknown' (not reached yet)
  function serverMode() {
    if (!O.user || typeof O.user.key !== 'function') return Promise.resolve('off');   // a host without this server
    if (server.state !== 'unknown') return Promise.resolve(server.state);
    if (!server.asking) server.asking = withNetworkTimeout(fetch(RUSH_API + '?op=status', { cache: 'no-store' }).then(r => r.json()))
      .then(s => { server.state = s?.configured ? 'on' : 'off'; return server.state; })
      .catch(() => 'unknown').finally(() => { server.asking = null; });
    return server.asking;
  }
  async function rush(op, body = {}) {
    const key = await O.user.key();
    let r;
    try {
      r = await withNetworkTimeout(fetch(RUSH_API, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ op, id: O.uid, key, ...body }) }), 20000);
    } catch (e) { throw Object.assign(Error('Connect to the internet and try again.'), { code: 'network' }); }
    const data = await r.json().catch(() => ({}));
    if (r.status === 503 && data.error === 'not-configured') server.state = 'off';
    if (!r.ok || !data.ok) throw Object.assign(Error(data.message || 'The server did not answer. Try again.'), { code: data.error || 'network', status: r.status });
    return data;
  }
  // What the server needs to drive a run again.
  const runForServer = run => ({ handlingVersion: run.handlingVersion ?? HANDLING_VERSION, car: run.car, cond: run.cond,
    steps: run.steps, drive: run.drive });
  // Answers that mean the time can never be posted (as opposed to "try again later").
  const finalRefusal = e => ['unverified', 'closed', 'course', 'run', 'player', 'too-big'].includes(e?.code);

  // ---------------------------------------------------------------- scores and ghosts
  // Build each edit from the current player document inside the write, including likes.
  // Firestore commits the score and its replay together and retries conflicting writes.
  // Older hosts supply get/set only. Serialize tabs on the same origin there as well.
  async function updatePlayer(change) {
    const player = O.db.doc('scores/' + O.uid);
    async function apply(tx) {
      const snap = await tx.get(player);
      const mine = (typeof snap.exists === 'function' ? snap.exists() : snap.exists) ? snap.data() : {};
      const edit = change(mine);
      if (!edit) return;
      const racingName = getRacingName();
      if (racingName) edit.doc = { ...edit.doc, racingName };
      if (edit.ghost) await tx.set(O.db.doc('ghosts/' + O.uid + '/g/' + edit.key), edit.ghost);
      await tx.set(player, edit.doc);
    }
    if (typeof O.db.runTransaction === 'function') return O.db.runTransaction(apply);
    return withWriteLock('trackrush.score.' + O.uid, () => apply(directWrites));
  }
  const directWrites = { get: ref => ref.get(), set: (ref, data) => ref.set(data) };
  async function withWriteLock(key, fallback) {
    if (!navigator.locks) return fallback();
    let acquired = false;
    try {
      return await navigator.locks.request(key, () => { acquired = true; return fallback(); });
    } catch (e) {
      if (!acquired && (e.name === 'SecurityError' || e.name === 'NotAllowedError')) return fallback();
      throw e;
    }
  }

  // The public labels live on the score document, independently of recorded times.
  const economy = typeof RushEconomy === 'undefined' ? null : RushEconomy;
  let walletReady = false;
  const equippedTag = () => walletReady ? economy.tagId : undefined;
  const equippedColor = () => walletReady ? economy.tagColorId : undefined;
  const tagNames = new Map([...(economy?.catalog || []), ...RushCollection.ofKind('tag')]
    .filter(item => item.kind === 'tag').map(item => [item.id, item.name]));
  const tagPresence = () => walletReady ? {nametag: equippedTag(), nametagColor: equippedColor()} : {};
  function publishTagPresence() {
    const fields = tagPresence();
    O.room?.presence(fields).catch(() => {});
    O.party?.room.presence(fields).catch(() => {});
  }
  let nameSync;
  function syncRacingName() {
    const name = getRacingName(), tag = equippedTag(), ink = equippedColor();
    if (!O.ready || !O.synced || O.canWrite === false || nameSync) return;
    const needsUpdate = doc => (name && doc.racingName !== name) ||
      (tag !== undefined && ((doc.nametag || null) !== tag || (doc.nametagColor || null) !== ink));
    if (!needsUpdate(myDoc()) && !store.get('pendingRacingName', false) &&
      !(tag !== undefined && store.get('pendingNametag', false))) return;
    nameSync = write(async () => {
      const mode = await serverMode();
      if (mode === 'unknown') throw Error('Server not reached');
      if (mode === 'on') await rush('profile', { ...(name ? { name } : {}), ...(tag !== undefined ? { tag: tag || null, color: ink || null } : {}) });
      else await updatePlayer(mine => {
        if (!needsUpdate(mine)) return null;
        if (tag === undefined) return {doc: mine};
        const doc = {...mine, nametag: tag};
        if (ink) doc.nametagColor = ink;
        else delete doc.nametagColor;
        return {doc};
      });
      if (getRacingName() === name) store.del('pendingRacingName');
      if (tag !== undefined && tag === equippedTag() && ink === equippedColor()) store.del('pendingNametag');
    }).catch(() => {}).finally(() => {
      nameSync = null;
      if (name !== getRacingName() || tag !== equippedTag() || ink !== equippedColor()) syncRacingName();
    });
  }
  economy?.ready.then(ok => {
    walletReady = ok;
    if (!ok) return;
    let previous = equippedTag(), previousColor = equippedColor();
    economy.subscribe(() => {
      const next = equippedTag(), nextColor = equippedColor();
      if (next === previous && nextColor === previousColor) return;
      previous = next; previousColor = nextColor;
      publishTagPresence();
      store.set('pendingNametag', true);
      if (O.ready && O.synced) syncRacingName();
      else connect(true);
      if (G.overlay === 'board') O.board?.render();
    });
    if (equippedTag() || equippedColor()) publishTagPresence();
    syncRacingName();
  });
  function racingNameChanged() {
    const racingName = getRacingName();
    if (!racingName) return;
    O.room?.presence({ racingName }).catch(() => {});
    O.party?.room.presence({ racingName }).catch(() => {});
    if (O.ready) syncRacingName();
    else if (store.get('onlineSyncChecked', false)) connect();
    rerender();
  }
  window.addEventListener('storage', event => {
    if (event.key === 'trackrush3.racingName') racingNameChanged();
  });

  function packFrames(frames, every = GHOST_EVERY) {
    const last = frames.length - 1, f = [];
    let stride = 1;
    while (Math.ceil(last / stride) + 1 > 1600) stride *= 2;
    for (let i = 0; i < last; i += stride) f.push(...frames[i]);
    f.push(...frames[last]);
    return { every: every * stride, f };
  }
  function runConditions(run) {
    const cond = run.cond;
    return ['day', 'night'].includes(cond?.time) && ['clear', 'rain', 'fog'].includes(cond.weather)
      ? { cond: { time: cond.time, weather: cond.weather } } : {};
  }
  function clearPending(key, committedSteps) {
    const saved = store.get('pendingScore.' + key, null);
    if (saved !== null && saved >= committedSteps) store.del('pendingScore.' + key);
  }
  function queueBest(key, best) {
    if (best.car?.[0] === OWNER_CAR_STYLE) return;
    const waiting = pendingBests.get(key), posted = myDoc().t?.[key];
    if (posted && posted.s <= best.steps && !waiting && O.synced && (posted.vf || !best.drive)) { clearPending(key, posted.s); return; }
    // A run with its controls waits on this device until the server has checked it.
    if (best.drive) store.set('pendingRun.' + key, best);
    if (!waiting || best.steps < waiting.steps) {
      pendingBests.set(key, best);
      const saved = store.get('pendingScore.' + key, null);
      if (saved === null || saved > best.steps) store.set('pendingScore.' + key, best.steps);
    }
    if (!O.ready || !O.synced || O.canWrite === false || uploading.has(key)) return;
    uploading.add(key);
    write(async () => {
      const candidate = pendingBests.get(key);
      try {
        const mode = await serverMode();
        if (mode === 'unknown') throw Object.assign(Error('Server not reached'), { code: 'network' });
        if (mode === 'on') {
          // Older bests have no recorded controls, so they cannot be checked: they stay on this device.
          if (candidate.drive) {
            const result = await rush('time', { track: { key, id: candidate.trackId }, run: runForServer(candidate), name: getRacingName() || undefined });
            if (result.saved && G.overlay === 'board') O.board?.render();
          }
          clearPending(key, candidate.steps);
          if (store.get('pendingRun.' + key, null)?.steps === candidate.steps) store.del('pendingRun.' + key);
          if (pendingBests.get(key) === candidate) pendingBests.delete(key);
          return;
        }
        await updatePlayer(mine => {
          if (mine.t?.[key]?.s <= candidate.steps) return;
          const tag = handlingTag(candidate);
          const rec = { ...tag, s: candidate.steps, car: candidate.car || [0, 0, 0], at: Date.now(), hasReplay: !!candidate.frames?.length };
          const ghost = rec.hasReplay ? { ...tag, ...runConditions(candidate), s: rec.s, at: rec.at,
            car: rec.car, ...packFrames(candidate.frames, candidate.every) } : null;
          // lastTrack tells the database rules which single time this write changes
          return { doc: Object.assign({}, mine, { t: Object.assign({}, mine.t, { [key]: rec }), lastTrack: key }), key, ghost };
        });
        clearPending(key, candidate.steps);
        if (pendingBests.get(key) === candidate) pendingBests.delete(key);
      } catch (e) {
        // The database or the server refused this time for good: stop retrying it instead of failing
        // again and again. (A network problem keeps it for the next try.)
        if (e && (e.code === 'permission-denied' || finalRefusal(e))) {
          clearPending(key, candidate.steps);
          if (store.get('pendingRun.' + key, null)?.steps === candidate.steps) store.del('pendingRun.' + key);
          if (pendingBests.get(key) === candidate) pendingBests.delete(key);
          if (e.code === 'unverified') toast('This run could not be checked online, so it was not posted. It is saved on this device.', true);
        }
        throw e;
      } finally {
        uploading.delete(key);
        const newer = pendingBests.get(key);
        if (newer && newer !== candidate) queueBest(key, newer);
      }
    });
  }
  function submit(def, best, isBest) {
    if (!best || !isBest || def.tutorial || (def.custom && !def.gallery)) return;
    const key = trackRecordKey(def);
    // Editor-only practice records share the custom key format. Remember gallery eligibility.
    if (def.gallery) store.set('ranked.' + key, true);
    // A player track's layout is looked up by its ID when the server checks the run.
    queueBest(key, def.gallery ? { ...best, trackId: def.id } : best);
    if (!O.ready) connect();
  }
  function syncLocalBests() {
    if (O.canWrite === false) return;
    const keys = new Set(TRACKS.map(trackRecordKey));
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const entry = localStorage.key(i) || '';
        const daily = /^trackrush3\.best\.(d\d{8}(?:-[a-z0-9-]+)?)$/.exec(entry);
        if (daily) keys.add(daily[1]);
        if (entry.startsWith('trackrush3.ranked.')) keys.add(entry.slice('trackrush3.ranked.'.length));
        if (entry.startsWith('trackrush3.pendingScore.')) keys.add(entry.slice('trackrush3.pendingScore.'.length));
        if (entry.startsWith('trackrush3.pendingRun.')) keys.add(entry.slice('trackrush3.pendingRun.'.length));
      }
    } catch (e) { /* live-session times can still be posted without storage */ }
    for (const key of keys) {
      const waiting = store.get('pendingRun.' + key, null), best = store.get('best.' + key, null);
      const run = waiting?.drive && (!best || waiting.steps <= best.steps) ? waiting : best;
      if (run?.frames?.length) queueBest(key, run);
    }
    for (const [key, best] of pendingBests) queueBest(key, best);
  }
  // Same floor as the database rules: 60% of a campaign track's fastest medal, 1 second elsewhere.
  // Hides impossible times that were stored before the rules existed.
  function minBoardSteps(key) {
    const def = TRACKS.find(d => (d.recordId || d.id) === key);
    return def && def.medals ? Math.floor(0.6 * def.medals[0] * 120) : 120;
  }
  // One leaderboard row: { id, s, car, at, handlingVersion, hasReplay, vf, name, nametag, nametagColor }.
  const byTime = endless => endless ? (a, b) => b.s - a.s : (a, b) => a.s - b.s;
  function readTop(data, endless) {
    const top = Array.isArray(data?.top) ? data.top : [];
    return top.filter(r => r && boardPlayerId(r.id) && Number.isSafeInteger(r.s) && r.s > 0 && (!endless || (r.s >= 120 && r.s <= 216000)))
      .map(r => ({ ...r, name: normalizeRacingName(r.name) })).sort(byTime(endless));
  }
  // Hosts without the top lists: every player's document.
  function legacyRows(key, endless) {
    const rows = [], floor = endless ? 120 : minBoardSteps(key);
    for (const [id, doc] of O.scores) {
      const rec = doc.t?.[key];
      if (!Number.isSafeInteger(rec?.s) || rec.s < floor || (endless && rec.s > 216000) || rec.car?.[0] === OWNER_CAR_STYLE) continue;
      rows.push({ ...rec, id, name: normalizeRacingName(doc.racingName) || O.names[id] || '', nametag: doc.nametag, nametagColor: doc.nametagColor });
    }
    return rows.sort(byTime(endless));
  }
  function boardRows(key, endless = false) {
    if (O.legacy) return legacyRows(key, endless);
    return O.boardFeed?.key === key ? O.boardFeed.rows : [];
  }
  const rowName = r => r.id === O.uid ? nameOf(O.uid) : r.name || O.names[r.id] || 'Someone';
  // The open leaderboard listens to its top list, boards/{key}, which the server keeps:
  // one read when it opens, then one read per change.
  function watchBoard(key, endless, trackId = '') {
    if (O.legacy) return;
    if (O.boardFeed?.key === key && O.boardFeed.stop && O.boardFeed.state !== 'error') return;
    stopBoard();
    const feed = O.boardFeed = { key, endless, trackId, state: 'loading', rows: [], stop: null, asked: false };
    if (!O.ready) return;   // init() starts it
    feed.timeout = setTimeout(() => {
      if (O.boardFeed === feed && feed.state === 'loading') { feed.state = 'slow'; rerender(); }
    }, 8500);
    const failed = () => {
      if (O.boardFeed !== feed) return;
      clearTimeout(feed.timeout); feed.state = 'error'; rerender();
    };
    try {
      feed.stop = O.db.doc('boards/' + key).onSnapshot(snap => {
        if (O.boardFeed !== feed) return;
        const cached = !!snap.metadata?.fromCache;
        if (exists(snap)) { clearTimeout(feed.timeout); feed.rows = readTop(snap.data(), endless); feed.state = cached ? 'cached' : 'live'; }
        else if (!cached) askForBoard(feed);   // nobody has opened this board yet: the server makes it
        rerender();
      }, failed);
    } catch (e) { failed(); }
  }
  async function askForBoard(feed) {
    if (feed.asked) return;
    feed.asked = true;
    try {
      const top = await fetchTop(feed.key, feed.trackId);
      if (O.boardFeed !== feed || feed.state === 'live') return;
      clearTimeout(feed.timeout); feed.rows = readTop({ top }, feed.endless); feed.state = 'live'; rerender();
    } catch (e) {
      if (O.boardFeed === feed && feed.state !== 'live') { clearTimeout(feed.timeout); feed.state = 'error'; rerender(); }
    }
  }
  async function fetchTop(key, trackId) {
    const r = await withNetworkTimeout(fetch(RUSH_API + '?op=board&key=' + encodeURIComponent(key) +
      (trackId ? '&track=' + encodeURIComponent(trackId) : ''), { cache: 'no-store' }), 20000);
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok || !Array.isArray(data.top)) throw Error(data.message || 'Leaderboard unavailable');
    return data.top;
  }
  // A top list read once (Knockout rivals, staff track records).
  async function readBoardOnce(key, endless, trackId = '') {
    if (O.legacy) return legacyRows(key, endless);
    const snap = await withNetworkTimeout(O.db.doc('boards/' + key).get());
    return readTop(exists(snap) ? snap.data() : { top: await fetchTop(key, trackId) }, endless);
  }
  function stopBoard() {
    const feed = O.boardFeed;
    if (!feed) return;
    clearTimeout(feed.timeout); feed.stop?.(); O.boardFeed = null;
  }
  function boardState() {
    if (navigator.onLine === false) return 'offline';
    if (O.legacy) return feedState('scores');
    return O.boardFeed?.state || 'loading';
  }
  function boardPlayerId(uid) {
    // Host profile IDs can include punctuation. A leaderboard ID must still be one document segment.
    return typeof uid === 'string' && uid.length > 0 && uid.length <= 1500 &&
      uid !== '.' && uid !== '..' && !/[\/\\\u0000-\u001f]/.test(uid);
  }
  function matchesTime(record, run) {
    if (!record || !run || record.s !== (run.s ?? run.steps)) return false;
    if (record.handlingVersion != null && run.handlingVersion != null && record.handlingVersion !== run.handlingVersion) return false;
    if (record.car == null || run.car == null) return true; // Some older time entries omit car details.
    return validCarLook(record.car) && validCarLook(run.car) &&
      [0, 1, 2, 3, 4].every(i => (record.car[i] ?? 0) === (run.car[i] ?? 0));
  }
  function readBoardRun(data, local) {
    if (!data) return null;
    const steps = data.s ?? data.steps, every = data.every ?? GHOST_EVERY;
    if (!Number.isSafeInteger(steps) || steps <= 0 || (data.s != null && data.steps != null && data.s !== data.steps) ||
        !Number.isSafeInteger(every) || every < 1 || every > 65536 || !validCarLook(data.car)) return null;
    const packed = data.f != null, source = packed ? data.f : data.frames;
    if (!Array.isArray(source)) return null;
    const count = packed ? source.length / 9 : source.length;
    const regular = Math.ceil(steps / every);
    // Earlier downsampled uploads could omit the last pose. The viewer holds the
    // last recorded position for that short interval and still ends on the posted time.
    const oldTrimmed = !local && data.at == null && every > GHOST_EVERY && count === regular;
    if (!Number.isInteger(count) || count < 2 || count > (packed ? 1600 : 150000) || (count !== regular + 1 && !oldTrimmed)) return null;
    const frames = packed ? [] : source;
    for (let i = 0; i < count; i++) {
      const frame = packed ? source.slice(i * 9, i * 9 + 9) : source[i];
      if (!Array.isArray(frame) || frame.length !== 9) return null;
      for (let j = 0; j < 9; j++) if (!Number.isFinite(frame[j]) || Math.abs(frame[j]) > (j < 3 ? 100000 : 1.02)) return null;
      if (Math.hypot(frame[3], frame[4], frame[5]) < 0.5 || Math.hypot(frame[6], frame[7], frame[8]) < 0.5) return null;
      if (packed) frames.push(frame);
    }
    return { ...handlingTag(data), ...runConditions(data), steps, every, frames, car: data.car.slice() };
  }
  // Knockout: up to `want` recorded leaderboard runs on this track, closest to `around` steps (your best) first.
  async function knockoutRivals(def, want, around) {
    connect();
    const t0 = Date.now(), waiting = () => O.legacy ? ['loading', 'idle'].includes(feedState('scores')) : !O.ready;
    while (waiting() && Date.now() - t0 < 2500) await new Promise(r => setTimeout(r, 150));
    if (!O.db || !O.ready || (O.legacy && feedState('scores') !== 'live')) return [];
    const key = trackRecordKey(def);
    let rows = (await readBoardOnce(key, false, def.gallery ? def.id : '').catch(() => []))
      .filter(r => r.id !== O.uid && r.hasReplay !== false && boardPlayerId(r.id));
    if (around) rows.sort((a, b) => Math.abs(a.s - around * 1.04) - Math.abs(b.s - around * 1.04));
    else if (rows.length > want) rows = Array.from({ length: want }, (_, i) => rows[Math.floor(i * (rows.length - 1) / Math.max(1, want - 1))]);
    const picked = await Promise.all(rows.slice(0, want).map(async r => {
      try {
        const snap = await withNetworkTimeout(O.db.doc('ghosts/' + r.id + '/g/' + key).get());
        const exists = typeof snap?.exists === 'function' ? snap.exists() : snap?.exists, data = exists && snap.data();
        if (!data || !matchesTime(r, data)) return null;
        const run = readBoardRun(data, false);
        return run ? { name: rowName(r), run, real: true } : null;
      } catch (e) { return null; }
    }));
    return picked.filter(Boolean);
  }
  // ---------------------------------------------------------------- Endless Rush distances
  // Stored with the track times under 'e' + date, in whole metres. Further is better.
  const endlessKey = date => 'e' + String(date).replace(/-/g, '');
  function submitEndless(run) {
    const { date, meters, car: look } = run;
    if (!Number.isSafeInteger(meters) || meters < 120 || meters > 216000 || look?.[0] === OWNER_CAR_STYLE) return;
    const key = endlessKey(date);
    if (!O.ready) connect();
    const attempt = () => {
      if (!O.ready || !O.synced || O.canWrite === false) return;
      write(async () => {
        const mode = await serverMode();
        if (mode === 'on') {
          await rush('endless', { run, name: getRacingName() || undefined }).catch(e => {
            if (e.code === 'unverified') toast('This run could not be checked online, so it was not posted.', true);
          });
          return;
        }
        if (mode !== 'off') return;
        return updatePlayer(mine => {
        if (mine.t?.[key]?.s >= meters) return;
        const rec = { s: meters, car: (look || [0, 0, 0]).slice(0, 5), at: Date.now(), hasReplay: false };
        return { doc: Object.assign({}, mine, { t: Object.assign({}, mine.t, { [key]: rec }), lastTrack: key }), key };
        });
      }).catch(() => {});
    };
    if (O.ready && O.synced) attempt(); else setTimeout(attempt, 4000);
  }
  function openEndlessBoard(date, trigger = document.activeElement) {
    const key = endlessKey(date), el = $('board');
    const board = O.board = { endless: true, trigger, status: '', pending: null, missing: new Map(), render, page: 0 };
    watchBoard(key, true);
    function render() {
      const rows = boardRows(key, true), own = rows.findIndex(r => r.id === O.uid);
      board.ownRank = own;
      const mine = store.get('endless.best.' + date, 0);
      const row = (r, rank) => {
        const me = r.id === O.uid, tagName = tagNames.get(me && walletReady ? equippedTag() : r.nametag);
        const ink = RushCollection.colorFor(me && walletReady ? equippedColor() : r.nametagColor);
        return '<div class="brow' + (me ? ' me' : '') + '"><span class="bk">' + (rank || '–') + '</span><span class="bn"' +
          (ink ? ' style="--driver-ink:' + ink + '"' : '') + '>' + esc(rowName(r)) +
          (tagName ? '<small class="board-nametag">' + esc(tagName) + '</small>' : '') + '</span><span class="bc">' +
          esc((validCarLook(r.car) ? CAR_STYLES[r.car[0]] || '' : '') + (server.state === 'on' && !r.vf ? ' · UNVERIFIED' : '')) + '</span><span class="bt">' + esc(Endless.distanceText(r.s)) +
          '</span><span class="board-actions"></span></div>';
      };
      const { first, nav } = pageOf(board, rows.length, own);
      const entries = rows.slice(first, first + BOARD_PAGE).map((r, i) => row(r, first + i + 1));
      if (own >= 0 && (own < first || own >= first + BOARD_PAGE)) entries.push(row(rows[own], own + 1));
      // Top lists hold 100 drivers. A posted distance below them still shows, ranked 100+.
      const posted = myDoc().t?.[key];
      if (own < 0 && rows.length >= 100 && Number.isSafeInteger(posted?.s)) entries.push(row({ ...posted, id: O.uid }, '100+'));
      else if (own < 0 && mine) entries.push('<div class="brow me board-local"><span class="bk">–</span><span class="bn">' + esc(getRacingName() || 'You') +
        ' · Not posted yet</span><span class="bc"></span><span class="bt">' + esc(Endless.distanceText(mine)) + '</span><span class="board-actions"></span></div>');
      el.innerHTML = '<section class="leaderboard-dialog" role="dialog" aria-modal="true" aria-labelledby="boardTitle">' +
        '<h2 class="ptitle" id="boardTitle" tabindex="-1">LEADERBOARD</h2><div class="bpanel leaderboard-panel"><div class="btitle">ENDLESS RUSH · TODAY</div>' +
        stateNotice(boardState()) + (entries.length ? '<div class="brows">' + entries.join('') + '</div>' : '') + nav +
        (!rows.length && boardState() === 'live' ? '<div class="bnote">Nobody has posted a distance today. Be the first!</div>' : '') +
        '</div><div class="finbtns"><button class="bigbtn" data-act="boardClose"><span class="un">CLOSE</span></button></div></section>';
    }
    board.render(); showOverlay('board');
    $('boardTitle').focus({ preventScroll: true });
    connect();
  }
  function raceUnlocked(def) {
    const index = TRACKS.indexOf(def);
    return index < 0 || unlocked(index);
  }
  function boardButton(el, previous) {
    if (!previous) return null;
    return Array.from(el.querySelectorAll('button')).find(b => !b.disabled &&
      ['watch', 'ghost', 'act', 'local'].every(field => b.dataset[field] === previous[field]));
  }
  function openBoard(def, trigger = document.activeElement) {
    const key = trackRecordKey(def), el = $('board');
    const board = O.board = { def, trigger, status: '', pending: null, missing: new Map(), render, page: 0 };
    watchBoard(key, false, def.gallery ? def.id : '');
    function render() {
      const prev = document.activeElement?.closest?.('#board') ? document.activeElement : null;
      const scroll = el.querySelector('.brows')?.scrollTop || 0;
      const rows = boardRows(key), mine = bestFor(def);
      const local = Number.isSafeInteger(mine?.steps) && mine.steps > 0 ? mine : null;
      const own = rows.findIndex(r => r.id === O.uid), same = own >= 0 && matchesTime(rows[own], local);
      board.ownRank = own;
      function row(r, rank, localRow = false) {
        const me = localRow || r.id === O.uid, id = localRow ? '' : esc(r.id), fromDevice = localRow || (me && same && local?.frames?.length);
        const driver = localRow ? getRacingName() || 'You' : rowName(r);
        const tagId = me && walletReady ? equippedTag() : r.nametag;
        const tagName = tagNames.get(tagId);
        const ink = RushCollection.colorFor(me && walletReady ? equippedColor() : r.nametagColor);
        const inkStyle = ink ? ' style="--driver-ink:' + ink + '"' : '';
        const badge = tagName ? '<small class="board-nametag">' + esc(tagName) + '</small>' : '';
        const sec = r.s * DT, medal = medalIndex(def, sec);
        const missing = board.missing.get(r.id);
        if (missing && (!matchesTime(r, missing) || r.at !== missing.at)) board.missing.delete(r.id);
        const available = fromDevice ? !!local?.frames?.length : boardPlayerId(r.id) && r.hasReplay !== false && !board.missing.has(r.id);
        const data = ' data-steps="' + r.s + '"' + (localRow ? ' data-local="true"' : '');
        const watch = available ? '<button type="button" class="bgh board-watch" aria-label="Watch replay by ' + esc(driver) + '" data-watch="' + id + '"' + data + '>WATCH</button>' : '';
        const race = !localRow && available && raceUnlocked(def) ? '<button type="button" class="bgh" aria-label="Race ghost of ' + esc(driver) + '" data-ghost="' + id + '"' + data + '>RACE GHOST</button>' : '';
        // Times set before the December 2026 car redesign stay on the board, marked as old cars.
        const oldCars = (r.handlingVersion ?? 3) < 6;
        // Once the server checks times, entries posted before that are marked.
        const unchecked = !localRow && server.state === 'on' && !r.vf;
        const cls = validCarLook(r.car) ? (CAR_STYLES[r.car[0]] || recordedClass(r).name) + (oldCars ? ' · OLD CARS' : '') +
          (unchecked ? ' · UNVERIFIED' : '') : '';
        return '<div class="brow' + (me ? ' me' : '') + (localRow ? ' board-local' : '') + '"><span class="bk">' +
          (rank || '–') + '</span><span class="bn"' + inkStyle + '>' + esc(driver) + (localRow && !rank ? ' · Local best' : '') + badge + '</span><span class="bc">' +
          esc(cls) + '</span><span class="bt">' + (medal >= 0 ? medalDot(medal, 12) : '') + fmt(sec) +
          '</span><span class="board-actions">' + (watch + race || 'Time only') + '</span></div>';
      }
      const { first, nav } = pageOf(board, rows.length, own);
      const entries = rows.slice(first, first + BOARD_PAGE).map((r, i) => row(r, first + i + 1));
      if (own >= 0 && (own < first || own >= first + BOARD_PAGE)) entries.push(row(rows[own], own + 1));
      // Top lists hold 100 drivers: your posted time below them is ranked 100+.
      const outside = own < 0 && rows.length >= 100 && local && myDoc().t?.[key]?.s === local.steps;
      if (local && !same) entries.push(row({ ...handlingTag(local), s: local.steps, car: local.car }, outside ? '100+' : null, true));
      el.innerHTML = '<section class="leaderboard-dialog" role="dialog" aria-modal="true" aria-labelledby="boardTitle">' +
        '<h2 class="ptitle" id="boardTitle" tabindex="-1">LEADERBOARD</h2><div class="bpanel leaderboard-panel"><div class="btitle">' +
        esc(def.name.toUpperCase()) + ' · ALL-TIME</div>' + stateNotice(boardState()) +
        (entries.length ? '<div class="brows">' + entries.join('') + '</div>' : '') + nav +
        (!rows.length && boardState() === 'live' ? '<div class="bnote">No ranked times yet.</div>' : '') +
        (O.canWrite === false ? '<div class="bnote">You have read-only access to this leaderboard.</div>' : '') +
        '<div id="boardWatchStatus" role="status" aria-live="polite">' + esc(board.status) + '</div></div>' +
        '<div class="finbtns"><button class="bigbtn" data-act="boardClose"><span class="un">CLOSE</span></button></div></section>';
      const list = el.querySelector('.brows');
      if (list) list.scrollTop = scroll;
      if (prev) (prev.tagName === 'BUTTON' && boardButton(el, prev.dataset) || $('boardTitle')).focus({ preventScroll: true });
    }
    board.render(); showOverlay('board');
    $('boardTitle').focus({ preventScroll: true });
    connect();
  }
  // Ten drivers a page. Your own row stays visible below the page you are looking at.
  const BOARD_PAGE = 10;
  function pageOf(board, count, own) {
    const pages = Math.max(1, Math.ceil(count / BOARD_PAGE));
    board.page = clamp(board.page || 0, 0, pages - 1);
    const first = board.page * BOARD_PAGE;
    if (count <= BOARD_PAGE) return { first, nav: '' };
    const button = (page, label, disabled, aria) => '<button type="button" class="board-page" data-page="' + page + '"' +
      (aria ? ' aria-label="' + aria + '"' : '') + (disabled ? ' disabled' : '') + '>' + label + '</button>';
    return { first, nav: '<div class="board-pages">' + button('prev', '<i class="ic ic-back solo"></i>', board.page === 0, 'Previous ten') +
      '<span>' + (first + 1) + '–' + Math.min(count, first + BOARD_PAGE) + ' of ' + count + '</span>' +
      button('next', '<i class="ic ic-next solo"></i>', board.page >= pages - 1, 'Next ten') +
      (own >= 0 ? button('me', 'MY RANK', Math.floor(own / BOARD_PAGE) === board.page) : '') + '</div>' };
  }
  $('board').addEventListener('click', e => {
    const turn = e.target.closest('[data-page]');
    if (turn && O.board && G.overlay === 'board') {
      const which = turn.dataset.page;
      O.board.page = which === 'prev' ? O.board.page - 1 : which === 'next' ? O.board.page + 1 : Math.floor((O.board.ownRank ?? 0) / BOARD_PAGE);
      O.board.render();
      $('board').querySelector('[data-page="' + which + '"]:not(:disabled)')?.focus({ preventScroll: true });
      return;
    }
    const button = e.target.closest('[data-watch]') || e.target.closest('[data-ghost]');
    if (button && O.board && G.overlay === 'board') playBoardRun(O.board, button);
  });
  async function playBoardRun(board, button) {
    const def = board.def, key = trackRecordKey(def), action = button.dataset;
    const watching = action.watch !== undefined, uid = watching ? action.watch : action.ghost;
    if (!watching && !raceUnlocked(def)) return;
    const localRow = action.local === 'true', mine = bestFor(def);
    const displayed = !localRow ? boardRows(key).find(r => r.id === uid) : null;
    const score = displayed && { ...displayed, car: Array.isArray(displayed.car) ? displayed.car.slice(0, 6) : displayed.car };
    const pending = board.pending;
    if (pending && pending.uid === uid && pending.watching === watching && pending.steps === Number(action.steps)) return;
    const request = board.pending = { uid, watching, steps: Number(action.steps) };
    const current = () => O.board === board && G.overlay === 'board' && board.pending === request;
    function status(message) {
      board.status = message;
      $('boardWatchStatus').textContent = message;
    }
    try {
      const steps = localRow ? mine?.steps : score?.s;
      if (steps !== request.steps) throw Error('This time changed. Select the current entry.');
      let run;
      if (localRow || (uid === O.uid && matchesTime(score, mine) && mine?.frames?.length)) run = readBoardRun(mine, true);
      if (!run && !localRow) {
        if (!O.db || !boardPlayerId(uid) || navigator.onLine === false) throw Error('Reconnect to load this recording.');
        status('Loading recording…');
        let snap;
        try { snap = await withNetworkTimeout(O.db.doc('ghosts/' + uid + '/g/' + key).get()); }
        catch (e) { throw Error('Could not load this recording. Try again.'); }
        if (!current()) return;
        if (navigator.onLine === false) throw Error('Reconnect to load this recording.');
        const latest = boardRows(key).find(r => r.id === uid);
        if (!matchesTime(score, latest) || score.at !== latest.at) throw Error('This time changed. Select the current entry.');
        const exists = typeof snap?.exists === 'function' ? snap.exists() : snap?.exists;
        const data = exists && snap.data();
        if (!exists || (matchesTime(score, data) && data.f == null && data.frames == null)) {
          if (snap?.metadata?.fromCache) throw Error('Recording unavailable in the cache. Reconnect and try again.');
          board.missing.set(uid, score);
          board.status = 'No recording was saved for this time.';
          board.render();
          return;
        }
        if (!matchesTime(score, data) || (data.at != null && score.at != null && data.at !== score.at) ||
            (score.hasReplay === true && score.at != null && data.at !== score.at)) throw Error('The recording does not match this time. Try again.');
        run = readBoardRun(data, false);
      }
      if (!run) throw Error('A complete recording is unavailable for this time.');
      const driver = localRow ? getRacingName() || 'You' : score ? rowName(score) : 'Someone';
      if (watching) {
        const opened = startBoardReplay(def, run, driver, () => {
          openBoard(def, board.trigger);
          boardButton($('board'), action)?.focus({ preventScroll: true });
        });
        if (opened === false) throw Error('Could not open this track recording.');
      } else if (raceUnlocked(def)) {
        const mode = def.daily ? 'daily' : def.gallery ? 'gallery' : 'campaign';
        if (mode === 'campaign') G.trackIdx = TRACKS.indexOf(def);
        startRace(def, mode, null, run);
        toast('Racing ' + driver + ' · ' + fmt(run.steps * DT));
      }
    } catch (e) {
      if (current()) status(e.message || 'Could not open this recording.');
    } finally {
      if (board.pending === request) board.pending = null;
    }
  }

  // ---------------------------------------------------------------- Community: Staff tracks and player tracks
  // Player tracks live in the Firebase 'tracks' collection, so they work on every host (CrazyGames too).
  // A track cannot be changed or deleted after publishing; publishing again makes a new track.
  const trackFeed = { state: 'idle', list: [], at: 0, staff: {}, published: [] };
  const PLAYER_WORLDS = ['valley', 'desert', 'snow', 'city'];
  function validTrack(t) {
    if (!t || t.v !== 1 || typeof t.id !== 'string' || typeof t.code !== 'string' || t.code.length > 6000 || !PLAYER_WORLDS.includes(t.world) ||
        typeof t.name !== 'string' || blockedRacingName(t.name) || blockedRacingName(String(t.authorName || ''))) return false;
    if (!Number.isSafeInteger(t.author?.steps) || t.author.steps < 120 || typeof t.author.replay !== 'string') return false;
    const trk = buildTrack(t.code);
    return !trk.errors.length && trk.hasFinish;
  }
  function redrawGallery() {
    if (G.screen === 'tracks' && tabWorld === 'community') renderGallery($('trackCards'));
    if (G.screen === 'modes') refreshModes();
  }
  async function loadTracks(force = false) {
    if (trackFeed.state === 'loading' || (!force && trackFeed.state === 'live' && Date.now() - trackFeed.at < 60000)) return;
    trackFeed.state = 'loading'; redrawGallery();
    try {
      if (!O.ready) await withNetworkTimeout(Promise.resolve(connect()));
      if (!O.db) throw Error('Track list unavailable');
      let tracks;
      if (O.legacy) {
        if (typeof O.db.recent !== 'function') throw Error('Track list unavailable');
        tracks = await withNetworkTimeout(O.db.recent('tracks', 80));
      } else {
        // One document holds the newest player tracks with their likes and records. The server keeps it.
        const snap = await withNetworkTimeout(O.db.doc('boards/_gallery').get());
        const list = (exists(snap) && snap.data().tracks) || await fetchGallery();
        tracks = Object.entries(list).map(([id, t]) => ({ ...t, id }));
        loadStaffRecords();
      }
      for (const t of trackFeed.published) if (!tracks.some(x => x.id === t.id)) tracks.unshift(t);
      trackFeed.list = tracks.filter(validTrack); trackFeed.state = 'live'; trackFeed.at = Date.now();
    } catch (e) { trackFeed.state = trackFeed.list.length ? 'cached' : 'error'; }
    redrawGallery();
  }
  async function fetchGallery() {
    const r = await withNetworkTimeout(fetch(RUSH_API + '?op=gallery', { cache: 'no-store' }), 25000);
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok || !data.tracks || typeof data.tracks !== 'object') throw Error(data.message || 'Track list unavailable');
    return data.tracks;
  }
  // Staff tracks are built in, so their records come from their own top lists (one read each).
  function loadStaffRecords() {
    for (const def of STAFF_TRACKS) {
      const key = trackRecordKey(def);
      readBoardOnce(key, false).then(rows => {
        trackFeed.staff[key] = rows[0] ? { s: rows[0].s, id: rows[0].id, name: rows[0].name } : null;
        redrawGallery();
      }).catch(() => {});
    }
  }
  function legacyLikes(tid) {
    let likes = 0;
    for (const score of O.scores.values()) if (score.likes?.[tid]) likes++;
    return likes;
  }
  function galleryList() {
    return trackFeed.list.map(t => ({ ...t, likes: O.legacy ? legacyLikes(t.id) : Math.max(0, Number(t.likes) || 0) }))
      .sort((a, b) => b.likes - a.likes || b.at - a.at);
  }
  // The fastest time on a track card: from the track list (player tracks), the staff top lists, or on
  // legacy hosts from every player's document.
  function recordFor(def, track) {
    if (O.legacy) {
      const top = legacyRows(trackRecordKey(def), false)[0];
      return top ? { s: top.s, id: top.id, name: top.name } : null;
    }
    const r = track ? track.record : trackFeed.staff[trackRecordKey(def)];
    return r && Number.isSafeInteger(r.s) && r.s > 0 ? r : null;
  }
  // Medal times come from the author's verified run.
  function galleryDef(t) {
    const a = t.author.steps * DT, r = x => Math.round(x * 20) / 20;
    return { id: t.id, custom: true, gallery: true, name: String(t.name || 'Track').slice(0, 32), world: t.world, code: t.code,
      medals: [r(a), r(a * 1.06), r(a * 1.16), r(a * 1.32)] };
  }
  // One community card: world, name, who made it, a little map, the times and the buttons.
  function trackCard(def, by, stats, buttons, tools, key, record) {
    const mine = bestFor(def), holder = record && (record.id === O.uid ? nameOf(O.uid) : normalizeRacingName(record.name) || 'Someone');
    const stat = (label, value, who) => '<div><small>' + label + '</small><b>' + value + '</b>' + (who ? '<em>' + esc(who) + '</em>' : '') + '</div>';
    return '<div class="tcard gcard" ' + key + '><div class="thead"><div class="ttl"><div class="tworld">' + esc(THEMES[def.world].name) + '</div>' +
      '<div class="tname">' + esc(def.name) + '</div><div class="tby">' + by + '</div></div>' + trackMap(def.code) + '</div>' +
      '<div class="gstats">' + stat('RECORD', record ? fmt(record.s * DT) : '—', record ? holder : '') + stats +
      stat('YOUR BEST', mine ? fmt(mine.steps * DT) : '—') + '</div>' +
      '<div class="gbtns">' + buttons + '</div><div class="gtools">' + tools + '</div></div>';
  }
  const tool = (act, icon, label) => '<button data-gact="' + act + '"><i class="ic ic-' + icon + '"></i>' + label + '</button>';
  function renderGallery(el) {
    const pieces = code => code.split(' ').filter(t => !DECOS.has(t)).length + ' PIECES';
    const staff = STAFF_TRACKS.map((def, i) => trackCard(def, 'STAFF PICK' + (def.by ? ' · BY ' + esc(def.by.toUpperCase()) : '') + ' · ' + pieces(def.code), '',
      '<button class="tlb gplay" data-gact="play"><i class="ic ic-play"></i>PLAY</button>',
      tool('board', 'trophy', 'LEADERBOARD') + tool('copy', 'copy', 'EDIT A COPY'),
      'data-staff="' + i + '"', recordFor(def))).join('');
    const list = galleryList(), state = trackFeed.state;
    const notice = ['error', 'cached'].includes(state) ? '<div class="bnote" role="status">' +
      (list.length ? 'Showing the last track list.' : 'Could not load player tracks.') + ' <button class="tlb" data-act="studioRetryTracks">RETRY</button></div>' :
      state === 'loading' ? '<div class="bnote" role="status">Loading player tracks…</div>' : '';
    const players = list.map(t => {
      const def = galleryDef(t), liked = !!(myDoc().likes || {})[t.id];
      return trackCard(def, 'BY ' + esc(safeRacingName(String(t.authorName || ''), 'Builder').toUpperCase()) + ' · ' + pieces(t.code),
        '<div><small>AUTHOR</small><b>' + fmt(t.author.steps * DT) + '</b></div>',
        '<button class="tlb gplay" data-gact="play"><i class="ic ic-play"></i>PLAY</button>' +
        '<button class="tlb glike' + (liked ? ' on' : '') + '" data-gact="like" aria-label="' + (liked ? 'Unlike' : 'Like') + ' this track"' + (!O.ready || O.canWrite === false ? ' disabled' : '') + '><i class="ic ic-heart"></i>' + t.likes + '</button>',
        tool('author', 'ghost', 'RACE AUTHOR') + tool('board', 'trophy', 'LEADERBOARD') + tool('copy', 'copy', 'EDIT A COPY'),
        'data-g="' + esc(t.id) + '"', recordFor(def, t));
    }).join('');
    const head = title => '<h3 class="community-head"><span>' + title + '</span><span class="gnav">' +
      '<button data-scroll="-1" aria-label="Scroll ' + title.toLowerCase() + ' back"><i class="ic ic-back solo"></i></button>' +
      '<button data-scroll="1" aria-label="Scroll ' + title.toLowerCase() + ' on"><i class="ic ic-next solo"></i></button></span></h3>';
    // keep each row where it was scrolled to when the list is drawn again (after a like, say)
    const kept = [...el.querySelectorAll('.gscroll')].map(row => row.scrollLeft);
    el.innerHTML = '<div class="gsec">' + head('STAFF TRACKS') + '<div class="gscroll">' + staff + '</div></div>' +
      '<div class="gsec">' + head('PLAYER TRACKS') + notice +
      (players ? '<div class="gscroll">' + players + '</div>' : state === 'loading' ? '' :
        '<div class="tcard gempty"><div class="tname">NO PLAYER TRACKS YET</div><div class="tlock"><i class="ic ic-edit"></i><span>Build one in the Track Editor, finish a test drive, then press PUBLISH.</span></div></div>') + '</div>';
    el.querySelectorAll('.gscroll').forEach((row, i) => {
      const sec = row.closest('.gsec'), [back, on] = sec.querySelectorAll('[data-scroll]');
      const update = () => {
        const end = row.scrollWidth - row.clientWidth;
        row.classList.toggle('fade-l', row.scrollLeft > 4);
        row.classList.toggle('fade-r', row.scrollLeft < end - 4);
        sec.classList.toggle('scrolls', end > 4);
        back.disabled = row.scrollLeft <= 4; on.disabled = row.scrollLeft >= end - 4;
      };
      if (kept[i]) row.scrollLeft = kept[i];
      row.addEventListener('scroll', update, { passive: true });
      update();
    });
  }
  function galleryClick(e) {
    const nav = e.target.closest('[data-scroll]');
    if (nav) {
      const row = nav.closest('.gsec')?.querySelector('.gscroll');
      if (row) { sound.click(); row.scrollBy({ left: Math.sign(Number(nav.dataset.scroll)) * row.clientWidth * 0.85, behavior: 'smooth' }); }
      return;
    }
    const b = e.target.closest('[data-gact]'), card = e.target.closest('.gcard');
    if (!card) return;
    const a = b ? b.dataset.gact : 'play';
    if (card.dataset.staff != null) {
      const def = STAFF_TRACKS[Number(card.dataset.staff)];
      if (!def) return;
      sound.click();
      if (a === 'play') startRace(def, 'showcase');
      else if (a === 'board') openBoard(def, b);
      else if (a === 'copy') openDraft('editor.copy.' + def.id, def);
      return;
    }
    const t = galleryList().find(q => q.id === card.dataset.g);
    if (!t) return;
    const def = galleryDef(t);
    sound.click();
    if (a === 'play') startRace(def, 'gallery');
    else if (a === 'board') openBoard(def, b);
    else if (a === 'author') return raceAuthor(t);
    else if (a === 'copy') openDraft('editor.copy.' + t.id, def);
    else if (a === 'like') {
      if (!O.ready || O.canWrite === false) { toast('View-only: you cannot like tracks', true); return; }
      const liked = !!(myDoc().likes || {})[t.id];
      write(async () => {
        if (await serverMode() === 'on') {
          const result = await rush('like', { track: t.id, on: !liked });
          const entry = trackFeed.list.find(q => q.id === t.id);
          if (entry && Number.isSafeInteger(result.likes)) { entry.likes = result.likes; redrawGallery(); }
          return;
        }
        return updatePlayer(mine => {
          const likes = Object.assign({}, mine.likes);
          if (likes[t.id]) delete likes[t.id]; else likes[t.id] = 1;
          return { doc: Object.assign({}, mine, { likes }) };
        });
      }).catch(e => toast(e?.message || 'Could not save your like. Try again.', true));
    }
  }
  function hasAuthor(track) {
    return /^author-[a-f0-9]{32}$/.test(track.author?.replay || '') &&
      Number.isSafeInteger(track.author.steps) && track.author.steps > 0;
  }
  function replayFrames(data, track) {
    if (data?.v !== 1 || data.code !== track.code || data.world !== track.world || data.steps !== track.author.steps ||
        !Number.isSafeInteger(data.every) || data.every < 1 || !Array.isArray(data.f) || data.f.length > 14400 ||
        data.f.length !== 9 * (Math.ceil(data.steps / data.every) + 1) || !data.f.every(Number.isFinite) ||
        !validCarLook(data.car) ||
        !['day', 'night'].includes(data.cond?.time) || !['clear', 'rain', 'fog'].includes(data.cond?.weather)) return null;
    const trk = buildTrack(track.code);
    const checkpoints = new Set(trk.triggers.filter(t => t.type === 'cp').map(t => t.idx));
    if (trk.errors.length || !trk.triggers.some(t => t.type === 'finish' && t.idx === data.finishGate) ||
        !Array.isArray(data.splitOrder) || !Array.isArray(data.splits) || data.splitOrder.length !== checkpoints.size ||
        data.splits.length !== checkpoints.size || !data.splitOrder.every(id => checkpoints.delete(id)) ||
        !data.splits.every((s, i) => Number.isSafeInteger(s) && s >= 0 && s <= data.steps && (!i || s >= data.splits[i - 1]))) return null;
    const frames = [];
    for (let i = 0; i < data.f.length; i += 9) frames.push(data.f.slice(i, i + 9));
    return frames;
  }
  async function raceAuthor(track) {
    try {
      if (!hasAuthor(track) || !boardPlayerId(track.by) || !O.db) throw Error('Unavailable replay');
      const snap = await withNetworkTimeout(O.db.doc('ghosts/' + track.by + '/g/' + track.author.replay).get());
      const exists = typeof snap?.exists === 'function' ? snap.exists() : snap?.exists;
      const data = exists ? snap.data() : null, frames = replayFrames(data, track);
      if (!frames) throw Error('Unavailable replay');
      if (G.screen !== 'tracks' || tabWorld !== 'community') return;
      const { id, name, world, code, medals } = galleryDef(track);
      const { steps, every, car, splits, splitOrder, finishGate } = data;
      beginGhostChallenge({ v: 1, track: { id, name, world, code, medals },
        run: { ...handlingTag(data), steps, every, frames, car, splits, splitOrder, finishGate },
        name: normalizeRacingName(data.racingName) || normalizeRacingName(track.authorName) || 'Author', cond: data.cond });
    } catch (e) { toast('Could not load the author ghost. Try again.', true); }
  }
  async function publishTrack() {
    if (!editingDraft()) return;
    if (!G.trk.hasFinish) { toast('Add a Finish piece before publishing', true); return; }
    const proof = currentAuthorRun();
    if (!proof || proof.code !== withRunoff(G.editor.toks.join(' '))) { toast('Finish this layout in a full TEST DRIVE to verify it.', true); return; }
    $('board').innerHTML = '<div class="ptitle" style="font-size:38px">PUBLISH TRACK</div><div class="bpanel"><div class="bnote">Verified author time · ' + fmt(proof.steps * DT) + '. Players can race your ghost.</div>' +
      '<label for="pubName">Track name</label><input id="pubName" maxlength="32" placeholder="Track name" spellcheck="false"><div class="bnote" id="pubMsg" role="status"></div></div>' +
      '<div class="finbtns"><button class="bigbtn" id="pubGo"><span class="un"><i class="ic ic-upload"></i>PUBLISH</span></button><button class="btn2" data-act="boardClose"><span class="un">CANCEL</span></button></div>';
    O.board = null; showOverlay('board');
    const input = $('pubName'), go = $('pubGo'), msg = $('pubMsg'), editor = G.editor;
    input.value = editor.publication ? editor.name : ''; input.focus();
    go.onclick = async () => {
      if (go.disabled) return;
      if (proof !== currentAuthorRun()) { msg.textContent = 'The draft changed. Complete another test drive.'; return; }
      const name = input.value.replace(/[^\p{L}\p{N} .,!?'&()-]/gu, '').trim().slice(0, 32) || 'Untitled';
      if (blockedRacingName(name)) { msg.textContent = 'That name is not allowed. Please choose another one.'; return; }
      go.disabled = true; msg.textContent = 'Publishing your track and author ghost…';
      try {
        if (!O.ready) await withNetworkTimeout(Promise.resolve(connect()));
        if (!O.ready || !O.db || O.canWrite === false || !boardPlayerId(O.uid)) throw Error('Connect to the internet to publish.');
        let id, track;
        const mode = await serverMode();
        if (mode === 'on') {
          if (!proof.drive) throw Error('Finish another full test drive, then publish.');
          const published = await rush('track', { name, world: proof.world, code: proof.code, authorName: getRacingName() || 'Builder',
            run: runForServer(proof) });
          ({ id, track } = published);
        } else if (mode === 'off') {
          const { draft, drive, ...ghost } = proof;
          await withNetworkTimeout(O.db.doc('ghosts/' + O.uid + '/g/' + proof.replay).set(ghost));
          id = immutableGhostId('t'); track = { v: 1, name, world: proof.world, code: proof.code, by: O.uid,
            authorName: getRacingName() || 'Builder', at: Date.now(), author: { replay: proof.replay, steps: proof.steps } };
          await withNetworkTimeout(O.db.doc('tracks/' + id).set(track));
        } else throw Error('Connect to the internet to publish.');
        trackFeed.published.push({ id, ...track });
        trackFeed.list = [{ id, ...track }].concat(trackFeed.list);
        editor.publication = { id }; editor.name = name;
        if (editingDraft() && editor === G.editor) saveEditor();
        if ($('pubGo') === go && G.overlay === 'board') hideOverlay();
        toast('Published! Find your track in All Races → Community → Player tracks.');
      } catch (e) {
        msg.textContent = (e && e.message) || 'Upload failed. Your verified run is saved.';
        go.disabled = false;
      }
    };
  }

  // Only confirmed, immutable snapshots get a short URL. The embedded link remains available offline.
  const validUid = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid);
  function withNetworkTimeout(work, ms = 6500) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Connection timed out')), ms);
      Promise.resolve(work).then(result => { clearTimeout(timeout); resolve(result); }, e => { clearTimeout(timeout); reject(e); });
    });
  }
  async function snapshotChallenge(token) {
    if (navigator.onLine === false || typeof token !== 'string' || !token.length || token.length > 180000) return null;
    try {
      if (!O.ready) await withNetworkTimeout(connect());
      if (!O.ready || O.canWrite === false || !validUid(O.uid)) return null;
      const mode = await serverMode();
      if (mode === 'on') { const saved = await rush('link', { token }); return { uid: saved.uid, id: saved.id }; }
      if (mode !== 'off') return null;
      const id = immutableGhostId('link-');
      await withNetworkTimeout(O.db.doc('ghosts/' + O.uid + '/g/' + id).set({ v: 1, token }));
      return { uid: O.uid, id };
    } catch (e) { return null; }
  }
  async function fetchChallenge(uid, id) {
    if (!validUid(uid) || typeof id !== 'string' || !/^link-[a-f0-9]{32}$/.test(id)) throw Error('Invalid challenge link');
    if (!O.ready && navigator.onLine !== false) await withNetworkTimeout(connect());
    if (!O.ready || navigator.onLine === false) throw Error('Connect to the internet and try the link again.');
    const snap = await withNetworkTimeout(O.db.doc('ghosts/' + uid + '/g/' + id).get());
    const data = snap.exists && snap.data();
    if (data?.v !== 1 || typeof data.token !== 'string' || !data.token.length || data.token.length > 180000) throw Error('Challenge unavailable');
    return data.token;
  }

  // ---------------------------------------------------------------- party races
  function partyTracks() {
    const list = TRACKS.map((t, k) => ({ key: trackRecordKey(t), name: t.name, ok: unlocked(k) })).filter(t => t.ok);
    try { const d = dailyDef(); list.push({ key: d.partyKey, name: d.name + ' (today)' }); } catch (e) { /* none */ }
    return list;
  }
  function defForKey(key) {
    if (typeof key !== 'string') return null;
    if (key.startsWith('daily:')) {
      const match = /^daily:(\d{4}-\d\d-\d\d)(?::([a-z]+))?$/.exec(key);
      if (!match) return null;
      const daily = dailyDef(match[1], !match[2]);
      return daily.partyKey === key ? daily : null;
    }
    if (key === ORIGINAL_SUNNY_START.id) return ORIGINAL_SUNNY_START;
    return TRACKS.find(t => trackRecordKey(t) === key) || null;
  }
  function openParty() {
    if (!O.room) { toast('Party races are not available here', true); return; }
    showScreen('party'); renderParty();
  }
  function renderParty() {
    const el = $('party'), P = O.party;
    const lobby = O.lobbyPeers.filter(p => p.kind === 'viewer');
    const online = [...new Map(lobby.filter(p => p.by).map(p => [p.by, p])).values()];
    let html = '<div class="topbar"><button class="back" data-act="back"><span class="un"><i class="ic ic-back"></i>BACK</span></button><h2>PARTY RACE</h2></div><div class="pwrap">';
    html += '<div class="ppanel"><div class="glabel">ONLINE NOW · ' + online.length + '</div><div class="plist2">' +
      online.map(p => '<div class="prow">' + '<i class="pdot' + (p.by === O.uid ? ' me' : '') + '"></i>' + esc(peerName(p)) + '</div>').join('') + '</div>' +
      '<div class="bnote">Everyone who has this game open shows up here. Share the game with friends so they can join.</div></div>';
    if (!P) {
      const parties = [];
      for (const p of lobby) {
        const pt = p.presence && p.presence.party;
        if (pt && typeof pt.code === 'string' && /^[a-z0-9]{4,8}$/.test(pt.code) && !p.sameTab) parties.push({ code: pt.code, track: String(pt.track || ''), n: +pt.n || 1, name: peerName(p) });
      }
      html += '<div class="ppanel"><div class="glabel">OPEN PARTIES</div>' + (parties.length ? parties.map(q =>
        '<div class="prow"><b>' + esc(q.name) + '</b> · ' + esc(q.track) + ' · ' + q.n + ' player' + (q.n > 1 ? 's' : '') +
        '<button class="tlb" data-join="' + esc(q.code) + '">JOIN</button></div>').join('') : '<div class="bnote">No open parties right now.</div>') +
        '<div class="glabel" style="margin-top:18px">START YOUR OWN</div><select id="pTrack">' + partyTracks().map(t => '<option value="' + esc(t.key) + '">' + esc(t.name) + '</option>').join('') + '</select>' +
        '<div class="finbtns" style="justify-content:flex-start;margin-top:12px"><button class="bigbtn" id="pCreate"><span class="un">CREATE PARTY</span></button></div></div>';
    } else {
      const peers = P.room.peers().filter(p => p.kind === 'viewer');
      html += '<div class="ppanel"><div class="glabel">PARTY ' + esc(P.code.toUpperCase()) + (P.host ? ' · YOU ARE THE HOST' : '') + '</div>' +
        peers.map(p => { const pr = p.presence || {}, st = pr.fin ? 'finished ' + fmt(pr.fin * DT) : pr.rid && P.raceId && pr.rid === P.raceId ? 'racing' : 'ready';
          return '<div class="prow">' + (pr.host ? '<i class="ic ic-crown"></i>' : '') + esc(peerName(p)) + ' · ' + recordedClass(pr).name + '<span class="pst">' + st + '</span></div>'; }).join('') +
        (P.host ? '<div class="glabel" style="margin-top:18px">TRACK</div><select id="pTrack">' + partyTracks().map(t => '<option value="' + esc(t.key) + '"' + (t.key === P.trackKey ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('') + '</select>' +
          '<div class="finbtns" style="justify-content:flex-start;margin-top:12px"><button class="bigbtn" id="pStart"><span class="un">START RACE<i class="ic ic-play after"></i></span></button><button class="btn2" id="pLeave"><span class="un">LEAVE</span></button></div>'
          : '<div class="bnote">Waiting for the host to start the race…</div><div class="finbtns" style="justify-content:flex-start"><button class="btn2" id="pLeave"><span class="un">LEAVE</span></button></div>') + '</div>';
    }
    el.innerHTML = html + '</div>';
    const c = $('pCreate'); if (c) c.onclick = () => createParty($('pTrack').value);
    const s = $('pStart'); if (s) s.onclick = () => startPartyRace($('pTrack').value);
    const l = $('pLeave'); if (l) l.onclick = () => { leaveParty(); renderParty(); };
    el.querySelectorAll('[data-join]').forEach(b => { b.onclick = () => joinParty(b.dataset.join); });
  }
  async function enterParty(code, host, trackKey) {
    let nr;
    try { nr = await O.room.join('p-' + code); } catch (e) { toast('Could not join that party', true); return; }
    O.party = { code, host, room: nr, trackKey, raceId: null, samples: new Map(), defs: {} };
    nr.onPeers(ch => {
      resolveNames(ch.peers.map(p => p.by).filter(Boolean));
      const hostPeer = ch.peers.find(p => p.presence && p.presence.host && !p.sameTab);
      if (!host && hostPeer && hostPeer.presence.race) maybeStart(hostPeer.presence.race);
      if (host) O.room.presence({ party: { code, track: defForKey(O.party.trackKey).name, n: ch.peers.length } }).catch(() => {});
      if (G.screen === 'party') renderParty();
      if (G.overlay === 'board' && O.party.results) showResults();
    }, () => { toast('Lost the party connection', true); });
    await nr.presence({ car: equippedRaceLook(), handlingVersion: HANDLING_VERSION, host: host || null, racingName: getRacingName() || null, ...tagPresence() }).catch(() => {});
    if (host) await O.room.presence({ party: { code, track: defForKey(trackKey).name, n: 1 } }).catch(() => {});
    renderParty();
  }
  function createParty(trackKey) { const code = Math.random().toString(36).slice(2, 7); sound.click(); enterParty(code, true, trackKey); }
  function joinParty(code) { sound.click(); enterParty(code, false, null); }
  function leaveParty() {
    if (!O.party) return;
    O.party.room.leave().catch(() => {});
    if (O.party.host) O.room.presence({ party: null }).catch(() => {});
    O.party = null; clearTags();
  }
  function startPartyRace(trackKey) {
    const P = O.party; if (!P || !P.host) return;
    P.trackKey = trackKey;
    const race = { id: Date.now().toString(36), key: trackKey };
    P.room.presence({ race, fin: null, rid: race.id }).catch(() => {});
    O.room.presence({ party: { code: P.code, track: defForKey(trackKey).name, n: P.room.peers().length } }).catch(() => {});
    maybeStart(race);
  }
  function maybeStart(race) {
    const P = O.party;
    if (!P || !race || typeof race.id !== 'string' || race.id === P.raceId) return;
    const def = defForKey(race.key);
    if (!def) return;
    P.raceId = race.id; P.results = false; P.samples.clear();
    startRace(def, 'party');
    P.room.presence({ rid: race.id, fin: null, p: null, car: G.race.look, handlingVersion: G.race.handlingVersion }).catch(() => {});
    toast('Party race! ' + def.name);
  }
  function backToParty() { clearTags(); if (O.party) { showScreen('party'); renderParty(); } else showScreen('menu'); }
  function partyFinished(steps) {
    const P = O.party; if (!P) return;
    stats.parties++; saveStats(); checkChallenges();
    P.room.presence({ fin: steps, rid: P.raceId }).catch(() => {});
    P.results = true;
    setTimeout(showResults, 900);
  }
  function showResults() {
    const P = O.party; if (!P) return;
    O.board = null;
    const rows = P.room.peers().filter(p => p.kind === 'viewer' && p.presence && p.presence.rid === P.raceId)
      .map(p => ({ name: peerName(p), fin: +p.presence.fin || 0, me: p.sameTab }))
      .sort((a, b) => (a.fin || 1e9) - (b.fin || 1e9));
    $('board').innerHTML = '<div class="ptitle" style="font-size:38px">RACE RESULTS</div><div class="bpanel"><div class="btitle">' + esc(G.def.name.toUpperCase()) + '</div><div class="brows">' +
      rows.map((r, k) => '<div class="brow' + (r.me ? ' me' : '') + '"><span class="bk">' + (r.fin ? k + 1 : '–') + '</span><span class="bn">' + esc(r.name) + '</span><span class="bt">' + (r.fin ? fmt(r.fin * DT) : 'still racing…') + '</span></div>').join('') +
      '</div></div><div class="finbtns"><button class="bigbtn" id="resBack"><span class="un">BACK TO PARTY</span></button>' +
      '<button class="btn2" data-act="shareGhost"><span class="un">BEAT MY TIME</span></button></div>';
    $('resBack').onclick = () => { sound.click(); backToParty(); };
    showOverlay('board');
  }
  // other racers' cars: smooth playback of their shared positions, about 0.12 s behind
  function peerCars() {
    const P = O.party; if (!P || G.mode !== 'party') return [];
    const now = performance.now(), out = [];
    for (const p of P.room.peers()) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const pr = p.presence || {};
      if (pr.rid !== P.raceId || !Array.isArray(pr.p) || pr.p.length !== 9 || !pr.p.every(Number.isFinite)) continue;
      let buf = P.samples.get(p.peer);
      if (!buf) { buf = []; P.samples.set(p.peer, buf); }
      if (!buf.length || buf[buf.length - 1].src !== pr.p) { buf.push({ t: now, p: pr.p, src: pr.p }); if (buf.length > 8) buf.shift(); }
      const tt = now - 120;
      let a = buf[0], b = buf[buf.length - 1];
      for (let k = 0; k < buf.length - 1; k++) if (buf[k].t <= tt && buf[k + 1].t >= tt) { a = buf[k]; b = buf[k + 1]; break; }
      const f = b.t > a.t ? clamp((tt - a.t) / (b.t - a.t), 0, 1) : 1, L = k => lerp(a.p[k], b.p[k], f);
      const pos = [L(0), L(1), L(2)], look = validCarLook(pr.car) ? pr.car : [0, 0, 0];
      out.push({ model: carModelFor(...look), M: m4FU(pos, norm([L(3), L(4), L(5)]), norm([L(6), L(7), L(8)])), spin: now / 80, pos, name: peerName(p), peer: p.peer, fin: pr.fin,
        tag: tagNames.get(pr.nametag), ink: RushCollection.colorFor(pr.nametagColor) });
    }
    O.lastPeerCars = out;
    return out;
  }
  function clearTags() { for (const el of O.tagEls.values()) el.remove(); O.tagEls.clear(); }
  function tick(dt) {
    if (O.boardFeed && G.overlay !== 'board') stopBoard();   // stop listening once the leaderboard closes
    const P = O.party;
    if (!P) return;
    if (G.screen === 'race' && G.mode === 'party') {
      O.sendT += dt;
      if (O.sendT > 0.1 && G.race.state !== 'idle') {   // share my position ten times a second
        O.sendT = 0;
        const q = v => Math.round(v * 100) / 100, a = car.pos, f = car.visF, n = car.visN;
        P.room.presence({ p: [q(a[0]), q(a[1]), q(a[2]), q(f[0]), q(f[1]), q(f[2]), q(n[0]), q(n[1]), q(n[2])], rt: G.race.steps, rid: P.raceId }).catch(() => {});
      }
      // name tags above the other cars
      const pv = G.pv, seen = new Set();
      if (pv) for (const c of O.lastPeerCars || []) {
        const vp = m4mul(pv.proj, pv.view), p = [c.pos[0], c.pos[1] + 2.4, c.pos[2]];
        const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
        let el = O.tagEls.get(c.peer);
        if (!el) { el = document.createElement('div'); el.className = 'ntag'; $('tags').appendChild(el); O.tagEls.set(c.peer, el); }
        seen.add(c.peer);
        el.textContent = c.name + (c.tag ? ' · ' + c.tag : '') + (c.fin ? ' · FINISHED' : '');
        el.style.color = c.ink;
        if (w <= 0.5) { el.style.display = 'none'; continue; }
        el.style.display = 'block';
        el.style.left = ((x / w * 0.5 + 0.5) * innerWidth) + 'px'; el.style.top = ((0.5 - y / w * 0.5) * innerHeight) + 'px';
        el.style.opacity = clamp(1.4 - w / 120, 0.25, 1);
      }
      for (const [k, el] of O.tagEls) if (!seen.has(k)) { el.remove(); O.tagEls.delete(k); }
    } else if (O.tagEls.size) clearTags();
  }

  let connecting, requested = false;
  function connect(retry = false) {
    requested = true;
    if (navigator.onLine === false) { rerender(); return; }
    if (O.ready) {
      if (retry) {
        if (feeds.scores.state !== 'live') watch('scores');
        if (O.boardFeed && O.boardFeed.state !== 'live') { const f = O.boardFeed; O.boardFeed = null; watchBoard(f.key, f.endless, f.trackId); }
        if (O.synced) { syncLocalBests(); syncRacingName(); }
        rerender();
      }
      return;
    }
    if (!connecting) {
      for (const feed of Object.values(feeds)) feed.state = 'loading';
      connecting = init().catch(() => {
        for (const feed of Object.values(feeds)) feed.state = 'error';
        rerender();
      }).finally(() => { connecting = null; });
      rerender();
    }
    return connecting;
  }
  function needsSync() {
    const migrated = store.get('onlineSyncChecked', false);
    if (store.get('pendingNametag', false)) return true;
    if (migrated && store.get('pendingRacingName', false)) return true;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i) || '';
        if (name.startsWith('trackrush3.pendingScore.') || (!migrated && name.startsWith('trackrush3.best.'))) return true;
      }
    } catch (e) { /* unavailable storage cannot hold records from a previous visit */ }
    return false;
  }
  window.addEventListener('offline', () => {
    if (O.board?.pending) { O.board.pending = null; O.board.status = 'Reconnect to load this recording.'; }
    O.synced = false;
    for (const feed of Object.values(feeds)) if (feed.state === 'live') feed.state = 'cached';
    if (O.boardFeed?.state === 'live') O.boardFeed.state = 'cached';
    if (requested) rerender();
  });
  window.addEventListener('online', () => {
    if (!requested && !pendingBests.size && !needsSync()) return;
    return connecting ? connecting.then(() => connect(true)) : connect(true);
  });
  $('dBoardBtn').classList.remove('hidden');
  setTimeout(() => { if (window.claude?.use || needsSync()) return connect(); }, 0);
  // Settings → Privacy: remove this player's name, times, ghosts, tracks and likes from the online data,
  // then carry on as a new player. Progress on this device stays.
  async function forgetMe() {
    if (!O.ready) await withNetworkTimeout(Promise.resolve(connect()));
    if (!O.ready || !O.user) throw Error('Connect to the internet and try again.');
    if (await serverMode() !== 'on') throw Error('Deleting online data is not available yet. Please try again later.');
    const result = await write(() => rush('forget'));
    O.uid = await O.user.renew();
    for (const key of Object.keys(localStorage)) if (key.startsWith('trackrush3.pendingRun.') || key.startsWith('trackrush3.pendingScore.')) localStorage.removeItem(key);
    store.set('onlineSyncChecked', false);
    O.synced = false; O.mine = null; pendingBests.clear();
    watch('scores');
    return result;
  }
  const serverOn = () => server.state === 'on';

  return {
    get ready() { return feedState('scores') === 'live'; },
    forgetMe, serverOn,
    get hasRoom() { return !!O.room && navigator.onLine !== false; },
    get galleryStatus() { return trackFeed.state; }, connect, loadTracks,
    onlineCount: () => new Set(O.lobbyPeers.filter(p => p.kind === 'viewer').map(p => p.by || p.peer)).size,
    galleryCount: () => galleryList().length, submit, openBoard, renderGallery, galleryClick, publishTrack,
    snapshotChallenge, fetchChallenge, racingNameChanged, knockoutRivals, submitEndless, openEndlessBoard, openParty, leaveParty, backToParty, partyFinished, peerCars, tick, _O: O,
  };
})();
