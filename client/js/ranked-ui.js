/* The match service owns queue membership, results and rank. The browser only
   drives the local car and presents confirmed match snapshots. */
const rankedUI = (() => {
  'use strict';
  const api = new URL('api/ranked/v1', location.href).pathname;
  const rules = RankedRules;
  const tagNames = new Map([...RushEconomy.catalog, ...RushCollection.ofKind('tag')]
    .filter(item => item.kind === 'tag').map(item => [item.id, item.name]));
  const buttons = ['rankJoin', 'rankCancel', 'rankAck', 'rankLeave', 'rankRetry', 'rankSolo'];
  let state = null, connection = 'connecting', busy = '', fault = '';
  let generation = 0, requestId = 0, latestId = 0;
  let pollTimer = 0, clockTimer = 0, clockAtReceipt = 0, serverAtReceipt = 0;
  let pendingPoll = null, pendingSession = null, pendingCancel = null;
  let lastInputReceipt = -Infinity;
  let lastDrivers = '', failedStart = '', confirming = false, restoreAction = '';
  const requestInfo = new WeakMap();
  const shown = id => !$(id).classList.contains('hidden');
  const visible = (id, on) => $(id).classList.toggle('hidden', !on);
  function write(id, value) {
    value = String(value ?? '');
    if ($(id).textContent !== value) $(id).textContent = value;
  }
  function serverNow() {
    return serverAtReceipt ? serverAtReceipt + performance.now() - clockAtReceipt : Date.now();
  }
  const active = () => typeof RankedRace !== 'undefined' && RankedRace.active();
  const interested = () => G.screen === 'ranked' || !!active();
  const isFile = () => location.protocol === 'file:';
  const self = () => state?.match?.players.find(p => p.id === state.profile.id);
  const rival = () => state?.match?.players.find(p => p.id !== state.profile.id);
  const matchPath = id => '/matches/' + encodeURIComponent(id);
  const plural = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
  function rankShort(rank) {
    if (rank.rankIndex === null) return rank.placementGames + '/' + rules.PLACEMENT_GAMES + ' placements';
    return rules.describe(rank) + ' · ' + plural(rank.stars, 'star');
  }
  function isSnapshot(value) {
    return value && Number.isFinite(value.now) && typeof value.profile?.id === 'string' && value.profile.rank &&
      (!value.match || (typeof value.match.id === 'string' && Array.isArray(value.match.players)));
  }
  async function request(path, method = 'GET', data, options = {}) {
    if (isFile() || typeof fetch !== 'function') throw new Error('Open the game from its Ranked server.');
    const id = ++requestId, gen = generation;
    const controller = options.controller || (typeof AbortController === 'function' ? new AbortController() : null);
    const timer = controller && setTimeout(() => controller.abort(), options.timeoutMs || 7000);
    try {
      const response = await fetch(api + path, {
        method, credentials: 'same-origin', cache: 'no-store', signal: controller?.signal, keepalive: !!options.keepalive,
        headers: data === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !isSnapshot(body)) {
        const e = new Error(typeof body?.message === 'string' ? body.message : 'Ranked server unavailable.');
        e.code = typeof body?.error === 'string' ? body.error : 'unavailable';
        e.status = response.status;
        throw e;
      }
      requestInfo.set(body, { id, gen, isInput: path.endsWith('/inputs') });
      return body;
    } finally { if (timer) clearTimeout(timer); }
  }
  function accept(snapshot) {
    if (!isSnapshot(snapshot)) return false;
    const meta = requestInfo.get(snapshot);
    if ((meta && meta.gen !== generation) || (state && snapshot.now < state.now) ||
        (state && meta && snapshot.now === state.now && meta.id < latestId)) return false;
    latestId = meta?.id ?? latestId;
    // The ordering timestamp precedes the database work. Prefer the response
    // timestamp for the clock, and never wind it back on a slower delivery.
    const sent = Number.isFinite(snapshot.serverSentAt) ? snapshot.serverSentAt : snapshot.now;
    serverAtReceipt = Math.max(sent, serverAtReceipt ? serverNow() : sent);
    clockAtReceipt = performance.now();
    if (meta?.isInput) lastInputReceipt = clockAtReceipt;
    // Names come from other players: hide rude ones before anything shows them.
    for (const p of snapshot.match?.players || []) if (p && typeof p.name === 'string') p.name = safeRacingName(p.name);
    state = snapshot;
    connection = 'ready';
    fault = '';
    write('mRanked', rankShort(state.profile.rank));
    const match = state.match;
    if (active()) RankedRace.update(match);
    if (!active() && G.screen === 'ranked' && match && match.status !== 'complete' && self()?.status === 'racing' &&
             self().steps === 0 && failedStart !== match.id) {
      const path = matchPath(match.id);
      const started = RankedRace.start(match, {
        selfId: state.profile.id, serverNow,
        sendInputs: (from, runs) => request(path + '/inputs', 'POST', { from, runs }, { timeoutMs: 3000 }),
        forfeit: () => request(path + '/leave', 'POST', {}), onSnapshot: accept, onExit: show,
      });
      if (!started) failedStart = match.id;
    }
    render();
    return true;
  }
  function report(error) {
    connection = 'lost';
    fault = error?.status && error.status >= 400 && error.status < 500 ? error.message : '';
    render();
  }
  async function poll(gen) {
    if (pendingPoll || busy || gen !== generation || !interested() || isFile()) return;
    // Successful input receipts include the opponent and result. Keep the
    // independent read available for countdowns, packet loss and the finish.
    if (active() && connection === 'ready' && performance.now() - lastInputReceipt < 1100) {
      schedulePoll();
      return;
    }
    const priorState = state;
    const read = pendingPoll = { obsolete: false, controller: typeof AbortController === 'function' ? new AbortController() : null };
    try {
      const snap = await request('/state', 'GET', undefined, { controller: read.controller });
      if (!read.obsolete && gen === generation && interested()) accept(snap);
    } catch (error) {
      if (!read.obsolete && gen === generation && interested() && state === priorState) report(error);
    } finally {
      pendingPoll = null;
      schedulePoll();
    }
  }
  function discardPoll() {
    clearTimeout(pollTimer);
    if (pendingPoll) { pendingPoll.obsolete = true; pendingPoll.controller?.abort(); }
  }
  function schedulePoll(soon = false) {
    clearTimeout(pollTimer);
    if (busy || pendingPoll || isFile() || !interested()) return;
    const wait = soon ? 100 : connection === 'lost' ? 2200 : active() ? 400 : state?.queue || state?.match ? 750 : 4500;
    pollTimer = setTimeout(() => poll(generation), wait);
  }
  function tickClock() {
    const queue = state?.queue;
    if (queue && G.screen === 'ranked') {
      const s = Math.max(0, Math.floor((serverNow() - queue.joinedAt) / 1000));
      write('rankClock', 'Searching ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));
    }
    if (active()) drawHud();
  }
  function startClock() {
    clearInterval(clockTimer);
    clockTimer = setInterval(tickClock, 500);
  }
  function drawHud() {
    const running = !!active() && G.screen === 'race';
    visible('rankedRaceInfo', running);
    if (!running) return;
    const opponent = rival(), mine = self(), local = RankedRace.state?.();
    const title = tagNames.get(opponent?.nametag);
    write('rankHudRival', opponent ? 'VS ' + opponent.name + (title ? ' · ' + title : '') : 'RANKED MATCH');
    $('rankHudRival').style.color = RushCollection.colorFor(opponent?.nametagColor);
    let message = 'Esc or pause to forfeit';
    if (connection === 'lost' || local?.offline) message = 'Reconnecting to match…';
    else if (mine?.finishedSteps != null || local?.finished) message = 'Finished · Waiting for result';
    else if (opponent?.finishedSteps != null) message = 'Opponent finished · ' + fmt(opponent.finishedSteps * DT);
    else if (opponent?.status === 'forfeit' || opponent?.status === 'dnf') message = 'Opponent out · Finish to claim the win';
    else if (Number.isInteger(opponent?.checkpoints)) message = 'Rival checkpoints ' + opponent.checkpoints + '/' + state.match.checkpointCount;
    write('rankHudStatus', message);
  }
  function drawRank() {
    const p = state?.profile;
    write('rankProfileLabel', connection === 'lost' && p ? 'LAST KNOWN RANK' : 'YOUR RANK');
    if (!p) {
      write('rankName', connection === 'connecting' ? 'Loading rank…' : 'Rank unavailable');
      write('rankProgress', 'Play five placements to earn a division.');
      write('rankHistory', ''); $('rankPips').innerHTML = '';
      return;
    }
    const rank = p.rank, placing = rank.rankIndex === null, top = rank.rankIndex === rules.MAX_RANK_INDEX;
    const cap = placing ? rules.PLACEMENT_GAMES : top ? 1 : rules.STARS_PER_DIVISION;
    const earned = placing ? rank.placementGames : rank.stars;
    write('rankName', rules.describe(rank));
    $('rankPips').classList.toggle('stars', !placing);
    const meter = cap + ':' + Math.min(earned, cap);
    if ($('rankPips').dataset.meter !== meter || !$('rankPips').firstElementChild) {
      $('rankPips').dataset.meter = meter;
      $('rankPips').innerHTML = Array.from({ length: cap }, (_, i) => '<i' + (i < earned ? ' class="on"' : '') + '></i>').join('');
    }
    write('rankProgress', placing ? rank.placementGames + ' / ' + cap + ' placements · ' + plural(rank.placementWins, 'win') :
      top ? plural(rank.stars, 'star') + ' · Uncapped' : rank.stars + ' / ' + cap + ' stars to promote');
    write('rankHistory', p.name + ' · ' + p.wins + 'W / ' + p.losses + 'L' + (p.draws ? ' / ' + p.draws + 'D' : ''));
  }
  function drawMatch(match) {
    visible('rankMatch', !!match);
    if (!match) { lastDrivers = ''; return; }
    write('rankTrack', match.name);
    const rows = match.players.map(p => [p.name + (p.id === state.profile.id ? ' (you)' : ''), p.finishedSteps != null ?
      fmt(p.finishedSteps * DT) : ({ forfeit: 'Forfeited', dnf: 'Did not finish', finished: 'Finished' }[p.status] ||
        (match.status === 'countdown' ? 'On the grid' : 'Racing')), tagNames.get(p.nametag) || '', RushCollection.colorFor(p.nametagColor)]);
    const key = JSON.stringify(rows);
    if (key !== lastDrivers) {
      lastDrivers = key;
      const list = $('rankDrivers');
      list.innerHTML = '';
      for (const [name, time, title, ink] of rows) {
        const row = document.createElement('li'), driver = document.createElement('strong'), value = document.createElement('span');
        driver.textContent = name; value.textContent = time;
        driver.style.color = ink;
        if (title) {
          const badge = document.createElement('small');
          badge.className = 'rank-driver-tag'; badge.textContent = title;
          driver.appendChild(badge);
        }
        row.appendChild(driver); row.appendChild(value); list.appendChild(row);
      }
    }
    const result = match.result;
    write('rankChange', !result ? '' : result.outcome === 'void' || result.outcome === 'draw' ? 'Rank unchanged.' :
      result.before && result.after ? rankShort(result.before) + ' → ' + rankShort(result.after) : '');
  }
  function render() {
    drawHud();
    if (G.screen !== 'ranked') return;
    drawRank();
    const match = state?.match, queue = state?.queue, mine = self();
    let title, description, controls = [], serverHelp = false;
    if (connection === 'connecting') {
      title = 'Connecting to Ranked'; description = 'Loading your rank and match status.'; controls = ['rankSolo'];
    } else if (connection === 'lost') {
      title = state?.queue || match ? 'Connection interrupted' : 'Ranked server unavailable';
      description = isFile() ? 'Ranked needs two drivers on a shared server. Campaign is available here.' : queue ?
        'Your last update was in the queue. Reconnect to check it, or leave for solo play. An offline queue entry expires automatically.' :
        'Reconnect to check your match status. Campaign is available offline.';
      controls = isFile() ? ['rankSolo'] : ['rankRetry', 'rankSolo']; serverHelp = isFile();
    } else if (match?.status === 'complete') {
      const outcome = match.result?.outcome;
      title = { win: 'You won', loss: 'Match lost', draw: 'Dead heat', void: 'No contest' }[outcome] || 'Race complete';
      description = outcome === 'void' ? 'Neither driver recorded a winning finish.' : outcome === 'draw' ?
        'Both drivers recorded the same finish time.' : 'Official result from the match server.';
      controls = ['rankAck'];
    } else if (match) {
      const left = mine?.status === 'forfeit' || mine?.status === 'dnf', finished = mine?.finishedSteps != null;
      title = left ? 'Waiting for a result' : finished ? 'Finish recorded' : 'Match in progress';
      description = left || finished ? 'The server posts the result when the other driver finishes or the race time expires.' :
        'This live drive cannot resume from a reload. You can forfeit or wait for the race to end.';
      controls = left || finished ? [] : ['rankLeave'];
    } else if (queue) {
      title = 'Finding an opponent';
      description = queue.reason === 'rematch_cooldown' ? 'There’s a 20-second wait between races against the same driver. You can match with another opponent now.' :
        'Waiting for another driver. You can race the same opponent as often as you like.';
      controls = ['rankCancel'];
    } else {
      title = 'Find a match';
      description = 'Two drivers race the same course and car class. Fastest finish wins. Falls return you to a checkpoint. Esc or the pause button opens the forfeit menu while the clock runs.';
      controls = ['rankJoin', 'rankSolo'];
    }
    write('rankStatus', title); write('rankDescription', description); write('rankError', fault);
    visible('rankServerHelp', serverHelp); visible('rankClock', !!queue && connection === 'ready'); tickClock();
    drawMatch(match);
    const focused = document.activeElement?.id;
    if (buttons.includes(focused) && (busy || !controls.includes(focused))) restoreAction = focused;
    for (const id of buttons) {
      visible(id, controls.includes(id));
      const disabled = !!busy && !(busy === 'session' && id === 'rankSolo');
      if ($(id).disabled !== disabled) $(id).disabled = disabled;
    }
    const backDisabled = !!busy && busy !== 'session';
    if ($('rankBack').disabled !== backDisabled) $('rankBack').disabled = backDisabled;
    if (!busy && restoreAction) {
      const current = document.activeElement;
      if (!current || current === document.body || current === document.documentElement || current.id === restoreAction) {
        const replacement = controls.includes(restoreAction) ? restoreAction : controls[0] || 'rankStatus';
        $(replacement).focus({ preventScroll: true });
      }
      restoreAction = '';
    }
  }
  function show() {
    closeConfirm();
    lastInputReceipt = -Infinity;
    restoreAction = '';
    visible('rankedRaceInfo', false);
    showScreen('ranked'); render();
    $('rankTitle').focus({ preventScroll: true });
    startClock(); schedulePoll();
  }
  async function connect() {
    const gen = ++generation;
    discardPoll();
    busy = 'session'; fault = ''; connection = isFile() ? 'lost' : 'connecting'; render();
    if (!isFile()) {
      try {
        if (pendingCancel) await pendingCancel;
        const name = getRacingName();
        // Two session requests made before the first cookie arrives would
        // register different players. A changed name waits for that cookie.
        if (pendingSession && pendingSession.name !== name) await pendingSession.response.catch(() => {});
        if (gen !== generation) return;
        if (!pendingSession) {
          const response = request('/session', 'POST', name ? { name } : {})
            .finally(() => { pendingSession = null; });
          pendingSession = { name, response };
        }
        const snapshot = await pendingSession.response;
        if (gen === generation) {
          requestInfo.get(snapshot).gen = gen;
          globalThis.StudioUI?.observeSession?.(snapshot.profile?.id);
          accept(snapshot);
        }
      }
      catch (error) { if (gen === generation) report(error); }
    }
    if (gen === generation) { busy = ''; render(); if (connection === 'ready') schedulePoll(); }
  }
  function enter() { show(); return connect(); }
  // The live Ranked server was built when there were eight driver tags and five tag colours, and it turns
  // away a queue request with any other one. Newer tags and colours stay in solo play and leaderboards.
  const SERVER_TAGS = new Set(['tag-late-braker', 'tag-apex-hunter', 'tag-kerb-surfer', 'tag-night-shift', 'tag-slipstream',
    'tag-photo-finish', 'tag-pole-sitter', 'tag-lap-legend']);
  const SERVER_TAG_COLORS = new Set(['ink-ice', 'ink-apricot', 'ink-lilac', 'ink-seafoam', 'ink-podium-gold']);
  function queueAppearance() {
    if (!state?.queueLook) return {};
    // The Ranked server only knows the older parts: send newer ones as the default.
    const look = equippedRaceLook().map((part, i) => part < RANKED_LOOK_SIZES[i] ? part : 0);
    if (!state.queueBadge) {
      // The first appearance-aware release recognizes seven bodies and 28 paints.
      const oldSizes = [7,28,9,7,6];
      return {look:look.map((n,i) => n < oldSizes[i] ? n : 0)};
    }
    const nametag = RushEconomy.tagId, nametagColor = RushEconomy.tagColorId;
    return {look, ...(SERVER_TAGS.has(nametag) ? {nametag} : {}), ...(SERVER_TAG_COLORS.has(nametagColor) ? {nametagColor} : {})};
  }
  async function command(label, path, method = 'POST') {
    if (busy) return false;
    const gen = generation;
    discardPoll();
    busy = label; fault = ''; render();
    try {
      const body = method === 'DELETE' ? undefined : label === 'join' ? queueAppearance() : {};
      let snap;
      try { snap = await request(path, method, body); }
      catch (error) {
        // If the server still refuses the car's look or tag, join without them rather than not at all.
        if (label !== 'join' || !['badge', 'appearance'].includes(error.code) || gen !== generation) throw error;
        snap = await request(path, method, {});
      }
      if (gen !== generation) return false;
      accept(snap); return true;
    } catch (error) {
      if (gen === generation) report(error);
      return false;
    } finally {
      if (gen === generation) { busy = ''; render(); schedulePoll(true); }
    }
  }
  async function back(solo = false) {
    if (busy && busy !== 'session') return;
    if (state?.queue) {
      if (connection === 'lost') {
        if (!pendingCancel) pendingCancel = request('/queue', 'DELETE', undefined, { keepalive: true })
          .catch(() => {}).finally(() => { pendingCancel = null; });
      } else if (!await command('cancel', '/queue', 'DELETE') || state?.queue || state?.match) return;
    }
    if (active()) return;
    ++generation; busy = ''; discardPoll(); clearInterval(clockTimer);
    if (solo) act('campaign');
    else { showScreen('modes'); $('modes').dataset.preview = 'ranked'; $('mRankedCard').focus({ preventScroll: true }); }
  }
  function closeConfirm() { confirming = false; visible('rankConfirm', false); }
  function confirmLeave() {
    if (!active() && !state?.match) return;
    if (confirming) { closeConfirm(); return; }
    confirming = true; visible('rankConfirm', true);
    write('rankConfirmText', state?.match && serverNow() < state.match.startAt ? 'Leaving before the start cancels this match for both drivers.' :
      'The race clock is running. Your opponent can still finish and claim the win.');
    $('rankContinue').firstElementChild.textContent = active() ? 'KEEP RACING' : 'GO BACK';
    $('rankContinue').focus({ preventScroll: true });
    if (typeof releaseDrivingInput === 'function') releaseDrivingInput();
  }
  function pad(previous, next, activate, goBack) {
    if (goBack) { if (confirming) closeConfirm(); else back(); return; }
    const choices = confirming ? ['rankContinue', 'rankForfeit'].map($) :
      [...buttons.filter(id => shown(id) && !$(id).disabled).map($), $('rankLadder').querySelector('summary'), $('rankBack')].filter(b => !b.disabled);
    if (!choices.length) return;
    const index = choices.indexOf(document.activeElement);
    if (previous !== next) choices[index < 0 ? (previous ? choices.length - 1 : 0) :
      (index + (previous ? -1 : 1) + choices.length) % choices.length].focus();
    else if (activate) choices[Math.max(index, 0)].click();
  }
  $('rankJoin').addEventListener('click', () => command('join', '/queue'));
  $('rankCancel').addEventListener('click', () => command('cancel', '/queue', 'DELETE'));
  $('rankRetry').addEventListener('click', connect);
  $('rankAck').addEventListener('click', () => { if (state?.match) command('ack', matchPath(state.match.id) + '/ack'); });
  $('rankBack').addEventListener('click', () => back());
  $('rankSolo').addEventListener('click', () => back(true));
  $('rankLeave').addEventListener('click', confirmLeave);
  $('rankContinue').addEventListener('click', closeConfirm);
  $('rankForfeit').addEventListener('click', () => {
    closeConfirm();
    if (active()) RankedRace.leave();
    else if (state?.match) command('leave', matchPath(state.match.id) + '/leave');
  });
  $('rankConfirm').addEventListener('keydown', e => {
    if (!confirming) return;
    e.stopPropagation();
    if (e.code === 'Escape') { e.preventDefault(); closeConfirm(); }
    if (e.code === 'Tab') { e.preventDefault(); ($('rankContinue') === document.activeElement ? $('rankForfeit') : $('rankContinue')).focus(); }
  });
  for (let wins = 0; wins <= rules.PLACEMENT_GAMES; wins++) {
    let r = rules.initial();
    for (let i = 0; i < rules.PLACEMENT_GAMES; i++) r = rules.applyResult(r, i < wins ? 'win' : 'loss');
    const row = document.createElement('tr'), record = document.createElement('td'), division = document.createElement('td');
    record.textContent = wins + 'W / ' + (rules.PLACEMENT_GAMES - wins) + 'L'; division.textContent = rules.describe(r);
    row.appendChild(record); row.appendChild(division); $('rankPlacementTable').appendChild(row);
  }
  return { enter, show, back, pad, accept, serverNow, confirmLeave, confirming: () => confirming };
})();
