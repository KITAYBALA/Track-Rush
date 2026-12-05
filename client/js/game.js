'use strict';
/* Track Rush — game: screens, race rules, settings, garage, editor, daily track, replays,
   challenges, music, controller input and the main loop. */

// ---------------------------------------------------------------------
// Saved data (browser storage; the game still works without it)
// ---------------------------------------------------------------------
// While progress is being moved in from the old address (move.html, in another tab), this tab stops
// saving and then reloads, so it never writes its old in-memory progress over the moved save.
let movingIn = false;
function onMoveSignal(kind) {
  if (kind === 'moving' && !movingIn) setTimeout(() => location.reload(), 15000);   // in case the move tab closes halfway
  if (kind === 'moving' || kind === 'moved') movingIn = true;
  if (kind === 'moved') location.reload();
}
try { new BroadcastChannel('trackrush3.move').onmessage = e => onMoveSignal(e.data); } catch (e) { /* older browser */ }
window.addEventListener('storage', e => { if (e.key === 'trackrush-move-signal' && e.newValue) onMoveSignal(e.newValue.split(':')[0]); });
const store = {
  get(k, def) { try { const v = localStorage.getItem('trackrush3.' + k); return v ? JSON.parse(v) : def; } catch (e) { return def; } },
  set(k, v) { if (movingIn) return; try { localStorage.setItem('trackrush3.' + k, JSON.stringify(v)); } catch (e) { /* storage not available */ } },
  del(k) { if (movingIn) return; try { localStorage.removeItem('trackrush3.' + k); } catch (e) { /* storage not available */ } },
};
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const smallScreen = Math.min(screen.width || 9999, screen.height || 9999) < 600;
const initialTouch = isTouch && (window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : smallScreen);
let activeInput = initialTouch ? 'touch' : 'keyboard', lastNonPadInput = activeInput;
const settings = Object.assign({ quality: !isTouch ? 'high' : smallScreen ? 'low' : 'medium', autoQuality: true, camera: 0, ghost: true, time: 'day', weather: 'clear',
  units: 'kmh', volume: 0.7, music: 0.5, touchSteer: 'buttons', autoGas: false }, store.get('settings', {}));
const savedCarPrefs = store.get('car', null);
const carPrefs = Object.assign({ style: 0, paint: 0, accent: 0, wheel: 0, sticker: 0 }, savedCarPrefs);
// Keep the public body separate so a private selection never enters a shared race or replay.
let ownerCarSelected = store.get('ownerCar', false) === true;
const ownerCarAllowed = () => globalThis.StudioUI?.isOwner() === true;
const soloBody = () => ownerCarSelected && ownerCarAllowed() ? OWNER_CAR_STYLE : carPrefs.style;
for (const [field, options] of Object.entries({style:CAR_STYLES, paint:PAINTS, accent:ACCENTS, wheel:WHEELS, sticker:STICKERS})) {
  const stored = carPrefs[field];
  const index = typeof stored === 'string' && /^\d+$/.test(stored) ? Number(stored) : stored;
  const limit = field === 'style' ? OWNER_CAR_STYLE : options.length;
  carPrefs[field] = Number.isInteger(index) && index >= 0 && index < limit ? index : 0;
}
if (savedCarPrefs && Object.keys(savedCarPrefs).some(field => carPrefs[field] !== savedCarPrefs[field])) store.set('car', carPrefs);
const carLook = () => G.challenge ? G.challenge.run.car.slice() : [carPrefs.style, carPrefs.paint, carPrefs.accent, carPrefs.wheel, carPrefs.sticker];
const editorSeed = { code: 'S F F F', theme: 'valley' };
const stats = Object.assign({ runs: 0, finishes: 0, distance: 0, driveTime: 0, loops: 0, jumps: 0, pads: 0, boosts: 0, drift: 0,
  respawns: 0, topSpeed: 0, photos: 0, dailyDates: [], streak: 0, lastDaily: '', cars: [false, false, false], bigTrack: 0,
  parties: 0, done: [], tutorialDone: false, tutorialSkipped: false }, store.get('stats', {}));

const trackRecordKey = def => def.custom ? 'c' + hashStr(def.code) : (def.recordId || def.id);
const bestKey = def => 'best.' + trackRecordKey(def);
const bestFor = def => store.get(bestKey(def), null);
const ownerBestKey = def => 'ownerBest.' + trackRecordKey(def);
// Medals unlock the owner's campaign locally. Timed records have separate classes.
const ownerCourseMedals = store.get('ownerMedals', {}) || {};
function medalIndex(def, sec) { if (!def.medals || !isFinite(sec)) return -1; return def.medals.findIndex(m => sec <= m + 1e-9); }
// A course revision starts a fresh time trial while its old medals still count toward unlocks.
const previousCourseMedals = new Map();
for (const def of TRACKS) {
  if (!def.previousMedals) continue;
  const old = store.get('best.' + def.id, null);
  previousCourseMedals.set(def.id, old ? medalIndex({ medals: def.previousMedals }, old.steps * DT) : -1);
}
function bestMedal(def, best = bestFor(def)) {
  const current = best ? medalIndex(def, best.steps * DT) : -1;
  const previous = previousCourseMedals.get(def.id) ?? -1;
  const medals = [current, previous, ownerCourseMedals[trackRecordKey(def)]].filter(m => Number.isInteger(m) && m >= 0 && m < 4);
  return medals.length ? Math.min(...medals) : -1;
}
const WORLD_OPEN = 3;   // bronze medals needed in one world to open the next world
const worldMedals = w => TRACKS.filter(t => t.world === w && bestMedal(t) >= 0).length;
function unlocked(k) {
  if (k <= 0) return true;
  const prev = TRACKS[k - 1];
  return prev.world !== TRACKS[k].world ? worldMedals(prev.world) >= WORLD_OPEN : bestMedal(prev) >= 0;
}
function lockText(k) {
  const prev = TRACKS[k - 1];
  return prev.world !== TRACKS[k].world ? 'GET BRONZE ON ' + WORLD_OPEN + ' ' + THEMES[prev.world].name.toUpperCase() + ' TRACKS'
                                        : 'GET BRONZE ON ' + prev.name.toUpperCase();
}
// the last track is saved by its id (older versions saved a number)
const OLD_ORDER = ['v1', 'v2', 'v3', 'd1', 'd2', 'd3', 's1', 's2', 's3'];
function savedTrackIdx() {
  const v = store.get('lastTrack', 0), id = typeof v === 'string' ? v : OLD_ORDER[v];
  return Math.max(0, TRACKS.findIndex(t => t.id === id));
}
const MEDAL_EMOJI = ['🟢', '🥇', '🥈', '🥉'];
const TRAINING = { id: 't0', name: 'Training', world: 'valley', medals: null, tutorial: true,
  code: 'S F F F C F R F F L F F B F F U G v F F C F RR F F B F O F F E F F' };

// ---------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------
const ZERO = Object.freeze({ throttle: 0, brake: 0, steer: 0, hand: 0 });   // shared: nothing may change it
const GHOST_EVERY = 4, CD_STEP = 66;
const car = newCar(carPrefs.style);
const G = {
  screen: 'menu', mode: 'campaign', trackIdx: savedTrackIdx(), def: null, trk: null, world: null, best: null,
  race: { state: 'idle', steps: 0, cd: 0, cps: new Set(), lastCp: null, splits: [], frames: [], finishSteps: 0, missingShown: false, runs: 0, usedBrake: false },
  cam: { pos: [0, 10, -10], target: [0, 0, 0], up: UP, fov: 68, snap: true, shake: 0, orbit: 0, kick: 0, roll: 0, rt: 0 },
  time: 0, overlay: null, carModel: null, replay: null, challenge: null, showcaseBack: 'ghostHub',
  editor: null,
  skidLast: [null, null], smokeT: 0, statsDirty: 0,
};
if (!unlocked(G.trackIdx)) G.trackIdx = 0;

// time of day and weather: chosen on the track screen; daily, party and training races are always daytime
const userCond = def => ({ time: def && def.world === 'city' ? 'night' : settings.time, weather: settings.weather });
const raceCond = (def, mode) => ['daily', 'party', 'tutorial', 'endless'].includes(mode) ? { time: def.world === 'city' ? 'night' : 'day', weather: 'clear' } : userCond(def);
const sameCond = (a, b) => (a.time || 'day') === (b.time || 'day') && (a.weather || 'clear') === (b.weather || 'clear');
function loadTrack(def, opts = {}, track = null) {
  if (opts.editor && !builderAllowed()) return;
  G.def = def;
  G.trk = track || def.endlessTrack || buildTrack(def.code);
  if (!opts.cond && def.world === 'city') opts = Object.assign({}, opts, { cond: { time: 'night', weather: 'clear' } });
  G.world = def.endlessWorld || buildWorld(G.trk, def.world, opts);
  car.gripMul = opts.cond && opts.cond.weather === 'rain' ? 0.86 : 1;   // wet roads: a little less grip
  setWorld(G.world);
  G.best = G.mode !== 'ranked' && !G.challenge && (def.medals || def.custom || def.tutorial)
    ? (opts.ownerSolo ? store.get(ownerBestKey(def), null) : bestFor(def)) : null;
  G.rivalGhost = null;
  resetRun();
}
function applyCar() {
  for (const [kind, key] of [['paint', 'paint'], ['accent', 'accent'], ['wheel', 'wheel'], ['sticker', 'sticker'], ['car', 'style']]) {
    // Hold the saved selection until ownership is known. Races take a validated look.
    if (packPart(kind, carPrefs[key]) && (!garageWalletReady || !RushEconomy.available)) continue;
    if (stats.rewardsSeen && !isOpen(kind, carPrefs[key])) carPrefs[key] = 0;
  }
  equipCar(carLook());
}
function equipCar(look, version = HANDLING_VERSION) {
  G.carModel = carModelFor(look[0], look[1], look[2], look[3] || 0, look[4] || 0);
  car.cls = classFor(look[0], version);
}
function resetRun() {
  clearSteeringHistory();
  const r = G.race;
  Object.assign(r, { steps: 0, cps: new Set(), lastCp: null, splits: [], frames: [], missingShown: false, usedBrake: false,
    inputs: [], respawnSteps: [], countdownRun: false });
  const from = G.def && G.def.from != null ? G.trk.tiles.find(t => t.idx === G.def.from) : null;
  placeCar(car, from || G.trk.start, from ? 0 : S * 0.3);
  Object.assign(car, { onBoost: false, onIce: false, braking: false, lastType: null, air: 0 });
  if (from) r.cps = new Set(G.trk.triggers.filter(t => t.type === 'cp' && t.idx < from.idx));   // checkpoints behind you count as done
  G.cam.snap = true; clearSkids(); parts.length = 0; G.skidLast = [null, null];
}

// ---------------------------------------------------------------------
// Race rules
// ---------------------------------------------------------------------
function beginGhostChallenge(spec) {
  startRace(spec.track, 'challenge', spec);
}
function startRace(def, mode, challenge = null, boardRival = null) {
  if (mode === 'test' && !editingDraft()) return;
  if (mode === 'ranked' || G.mode === 'ranked') return;
  if (mode === 'showcase') G.showcaseBack = G.overlay === 'ghostHub' ? 'ghostHub' : G.screen === 'menu' ? 'menu' : G.screen === 'tracks' ? 'tracks' : 'modes';
  G.challenge = challenge;
  G.mode = mode;
  const rival = challenge?.run ?? boardRival;
  const solo = !rival && ['campaign','daily','tutorial','gallery','import','showcase','endless'].includes(mode);
  const look = challenge ? challenge.run.car.slice() : equippedRaceLook(solo);
  G.race.look = look;
  G.race.handlingVersion = rivalHandlingVersion(look[0], rival);
  equipCar(look, G.race.handlingVersion);
  loadTrack(def, { cond: challenge?.cond || boardRival?.cond || raceCond(def, mode), ownerSolo: look[0] === OWNER_CAR_STYLE });
  G.rivalGhost = rival;
  showScreen('race');
  G.race.runs = 0;
  restart();
}
function ownerRaceAccessLost() {
  if (!['race','replay'].includes(G.screen) || G.race.look?.[0] !== OWNER_CAR_STYLE) return;
  G.race.look = equippedRaceLook();
  G.race.lastRun = G.replay = null;
  equipCar(G.race.look);
  quitRace();
  toast('Reconnect with your owner profile to drive Sovereign.', true);
}
function restart() {
  if (G.screen !== 'race' || G.mode === 'ranked') return;
  // Endless Rush: a retry is a whole new run from stage 1 (the old pieces have fallen).
  if (G.mode === 'endless' && Endless.needsFreshRun) { startRace(Endless.startRun(), 'endless'); return; }
  resetRun();
  const r = G.race;
  r.firstRaceGuide = G.mode === 'campaign' && G.def === TRACKS[0] && !G.best && !stats.finishes &&
    !stats.tutorialDone && !(previousCourseMedals.get(G.def.id) >= 0) && (stats.sunnyControls || 0) < 2
    ? { turn: G.trk.tiles.find(tile => tile.kind === 'arc'), moving: false, approaching: false } : null;
  // The guided first race waits for the player's first press of the gas, so the clock never runs
  // while someone is still finding the controls.
  const countdown = (r.runs === 0 && !r.firstRaceGuide) || G.mode === 'party';
  r.state = countdown ? 'countdown' : 'ready'; r.cd = countdown ? 3 * CD_STEP : 0; r.countdownRun = countdown;
  r.runs++; r.paused = false; SIM.t = 0;
  if (G.mode === 'tutorial') G.tut = null;
  if (!G.challenge) stats.runs++;
  if (countdown) { showCountdown('3'); sound.beep(440, 0.14); }
  else { ui.countdown.className = ''; ui.countdown.textContent = ''; }
  hideOverlay(); showSplit('', '');
  ui.trackLabel.textContent = (G.mode === 'test' ? (G.def.practice ? 'Test from here: ' : 'Test drive: ') : '') + G.def.name;
  ui.cpDots.innerHTML = '';
  for (let k = 0; k < G.trk.cpCount; k++) ui.cpDots.appendChild(document.createElement('i'));
  $('cpLabel').textContent = 'CHECKPOINTS'; $('cpBox').classList.remove('danger');
  if (G.mode === 'knockout') Knockout.reset();
}
function respawn(asked = true) {
  if (G.mode === 'ranked' || G.mode === 'endless') return;
  const r = G.race;
  if (r.state === 'finished') return restart();
  if (r.state !== 'running') return;
  if (!G.challenge) stats.respawns++;
  if (r.lastCp && asked) r.respawnSteps.push(r.steps);
  if (r.lastCp) { clearSteeringHistory(); placeCar(car, r.lastCp, checkpointRunup(G.trk, r.lastCp)); G.cam.snap = true; flash(); G.skidLast = [null, null]; sound.whoosh(0.45); } else restart();
}
function recordFrame(frames) {
  const q = v => Math.round(v * 100) / 100, a = car.pos, b = car.visF, c = car.visN;
  frames.push([q(a[0]), q(a[1]), q(a[2]), q(b[0]), q(b[1]), q(b[2]), q(c[0]), q(c[1]), q(c[2])]);
}
function checkGates() {
  const r = G.race;
  for (const t of gatesAt(G.trk, car.pos)) {
    if (t.type === 'cp' && !r.cps.has(t)) {
      r.cps.add(t); r.lastCp = t; r.splits.push(r.steps);
      if (G.mode === 'knockout') { Knockout.checkpoint(t, r.steps); sound.chime(true); buzz(15); if (r.state !== 'running') return; continue; }
      const k = r.splits.length - 1;
      let ahead = null;
      if (G.challenge) {
        const rival = G.challenge.run;
        if (rival.splitOrder[k] === t.idx) {
          const delta = r.steps - rival.splits[k];
          const margin = (Math.abs(delta) * DT).toFixed(3) + ' s';
          ahead = delta <= 0;
          showSplit(delta === 0 ? 'Level with ' + G.challenge.name : margin + (delta < 0 ? ' ahead of ' : ' behind ') + G.challenge.name,
            delta === 0 ? 'info' : ahead ? 'good' : 'bad');
        } else showSplit('Different checkpoint order', 'info');
      } else if (G.best?.splits?.[k] != null && (!G.best.splitOrder || G.best.splitOrder[k] === t.idx)) {
        const diff = (r.steps - G.best.splits[k]) * DT; ahead = diff <= 0;
        showSplit((diff <= 0 ? '−' : '+') + Math.abs(diff).toFixed(3), diff <= 0 ? 'good' : 'bad');
      } else showSplit(fmt(r.steps * DT), 'info');
      sound.chime(ahead); buzz(15);
    } else if (t.type === 'finish') {
      if (G.mode === 'endless') { Endless.stageClear(t); return; }
      if (G.challenge && G.challenge.run.finishGate !== t.idx) continue;
      if (r.cps.size >= G.trk.cpCount) { finish(t); return; }
      else if (!r.missingShown) { r.missingShown = true; showSplit('MISSED A CHECKPOINT · ' + keyName('cp'), 'bad', 3000); }
    }
  }
}
function sectorSummary(track, run, previous) {
  if (!previous) return null;
  const checkpoints = track.triggers.filter(t => t.type === 'cp');
  const validTimes = attempt => Array.isArray(attempt.splits) && attempt.splits.length === checkpoints.length &&
    [...attempt.splits, attempt.steps].every((time, i) =>
      Number.isSafeInteger(time) && time > (i ? attempt.splits[i - 1] : 0));
  if (!validTimes(previous) || !validTimes(run)) return null;
  if (run.finishGate !== previous.finishGate &&
      (previous.finishGate != null || track.triggers.filter(t => t.type === 'finish').length !== 1)) return null;

  // Older records have times but no gate IDs. Confirm their route from the recorded ghost.
  let previousOrder = previous.splitOrder;
  if (!Array.isArray(previousOrder)) {
    if (checkpoints.length <= 1) previousOrder = checkpoints.map(t => t.idx);
    else previousOrder = previous.splits.map(step => {
      const frame = previous.frames?.[Math.ceil((step - 1) / GHOST_EVERY)];
      if (!Array.isArray(frame) || frame.length < 3) return null;
      const hits = gatesAt(track, frame).filter(t => t.type === 'cp');
      return hits.length === 1 ? hits[0].idx : null;
    });
  }
  if (previousOrder.length !== run.splitOrder.length || run.splitOrder.some((id, i) => id !== previousOrder[i])) return null;

  const ends = [...run.splits, run.steps], oldEnds = [...previous.splits, previous.steps];
  let largest = 0, sector = 0;
  for (let i = 0; i < ends.length; i++) {
    const duration = ends[i] - (i ? ends[i - 1] : 0);
    const oldDuration = oldEnds[i] - (i ? oldEnds[i - 1] : 0);
    if (duration - oldDuration > largest) { largest = duration - oldDuration; sector = i; }
  }
  if (largest === 0) return { label: 'Every part matched or beat your best' };
  const cpName = i => 'CP ' + (checkpoints.findIndex(t => t.idx === run.splitOrder[i]) + 1);
  const from = sector === 0 ? 'Start' : cpName(sector - 1);
  const to = sector === run.splits.length ? 'Finish' : cpName(sector);
  return { label: 'Most time lost', value: from + ' → ' + to, delta: '+' + (largest * DT).toFixed(3) };
}
function finish(gate) {
  if (G.mode === 'ranked' || G.race.state === 'finished') return;
  const r = G.race, def = G.def;
  const earnsCoins = r.state === 'running' && !G.challenge && !def.practice && def.from == null &&
    r.cps.size === G.trk.cpCount && ((G.mode === 'campaign' && TRACKS.includes(def)) || (G.mode === 'daily' && def.daily));
  r.state = 'finished'; r.finishSteps = r.steps; recordFrame(r.frames);
  const cond = { time: G.world.theme.night ? 'night' : 'day', weather: G.world.cond?.weather || 'clear' };
  const result = { handlingVersion: r.handlingVersion ?? HANDLING_VERSION, cond, steps: r.steps, splits: r.splits.slice(), splitOrder: Array.from(r.cps, t => t.idx),
    finishGate: gate.idx, frames: r.frames, car: r.look.slice(),
    drive: { v: 1, inputs: r.inputs.slice(), respawns: r.respawnSteps.slice(), countdown: !!r.countdownRun, rain: car.gripMul !== 1 } };
  r.lastRun = result;
  const ownerRun = result.car[0] === OWNER_CAR_STYLE;
  if (earnsCoins) RushEconomy.awardFinish(result).then(receipt => {
    if (receipt.ok && G.screen === 'race' && r.state === 'finished' && r.lastRun === result) {
      addFinishReward({ kind: 'coins', text: 'Finish bonus', value: '+' + receipt.coins });
    }
  });
  const sec = result.steps * DT, m = medalIndex(def, sec);
  if (earnsCoins) raceCoins(def, m).then(coins => {
    if (coins && G.screen === 'race' && r.state === 'finished' && r.lastRun === result)
      addFinishReward({ kind: 'coins', text: 'Medal bonus', value: '+' + coins });
  });
  if (!def.practice && G.mode !== 'test') dayBonus();
  const nextMedal = m < 0 ? MEDAL_NAMES.length - 1 : m - 1;
  const target = def.medals?.[nextMedal], name = MEDAL_NAMES[nextMedal];
  $('finMedalGap').textContent = !G.challenge && !def.tutorial && !def.practice && Number.isFinite(target) && name
    ? '+' + (sec - target).toFixed(3) + ' to ' + name.toLowerCase() : '';
  captureShareableRun(def, result);
  if (G.mode === 'test' && !def.practice) rememberAuthorRun(def, result);
  setFinishLabel($('retryBtn'), G.challenge ? 'REMATCH' : 'RETRY');
  $('finishHeading').textContent = 'Finish time'; $('finReplayBtn').classList.remove('hidden'); $('finBoardBtn').classList.add('hidden');
  if (G.challenge) {
    const rival = G.challenge, delta = result.steps - rival.run.steps;
    const margin = (Math.abs(delta) * DT).toFixed(3) + ' s';
    ui.finTime.textContent = fmt(result.steps * DT);
    finishMedal(-1, delta === 0 ? 'TIE' : delta < 0 ? 'YOU WON' : rival.name + ' WON');
    if (delta === 0) finishCompare('Dead heat with ' + rival.name);
    else finishCompare(delta < 0 ? 'Ahead of ' + rival.name : 'Behind ' + rival.name, '', (delta < 0 ? '−' : '+') + margin, delta < 0);
    finishNote(rival.name, fmt(rival.run.steps * DT));
    setFinishRewards([]);
    ui.nextBtn.classList.add('hidden');
    $('shareBtn').classList.add('hidden');
    setFinishLabel(ui.finMenuBtn, 'ALL RACES');
    sound.chime(delta <= 0); buzz(40);
    revealFinish(result);
    return;
  }
  const prev = G.best, isBest = !def.practice && (!prev || r.steps < prev.steps);
  const openBefore = TRACKS.map((t, k) => unlocked(k));
  const lost = def.practice ? null : sectorSummary(G.trk, result, prev);
  finishNote(lost?.label || '', lost?.value, lost?.delta);
  if (isBest) {
    // The controls are kept only until the time is checked online (see online.js), not in the saved best.
    const { drive, ...saved } = result;
    G.best = result; store.set(ownerRun ? ownerBestKey(def) : bestKey(def), saved);
    if (ownerRun && G.mode === 'campaign' && m >= 0) {
      const key = trackRecordKey(def);
      Object.assign(ownerCourseMedals, store.get('ownerMedals', {}));
      ownerCourseMedals[key] = Math.min(m, ownerCourseMedals[key] ?? m);
      store.set('ownerMedals', ownerCourseMedals);
    }
    if (!ownerRun && !def.recordId && previousCourseMedals.has(def.id) && m >= 0) {
      const old = previousCourseMedals.get(def.id);
      previousCourseMedals.set(def.id, old < 0 ? m : Math.min(old, m));
    }
  }
  // stats
  stats.finishes++; stats.cars[result.car[0]] = true;
  if (def.daily) {
    if (!stats.dailyDates.includes(def.date)) {
      stats.dailyDates = stats.dailyDates.concat(def.date).slice(-400);
      stats.streak = stats.lastDaily === dayString(-1) ? stats.streak + 1 : (stats.lastDaily === def.date ? stats.streak : 1);
      stats.lastDaily = def.date;
    }
  }
  if (G.mode === 'gallery' || G.mode === 'import' || G.mode === 'test') {
    // Editor publications can append a runoff after the finish gate.
    stats.bigTrack = Math.max(stats.bigTrack, gate.idx + 1);
  }
  if (G.mode === 'tutorial') stats.tutorialDone = true;
  buzz(40);
  saveStats(); checkChallenges();
  const gifts = checkRewards();
  if (!ownerRun && typeof online !== 'undefined') online.submit(def, G.best, isBest);
  sound.chime(true); sound.cheer(isBest && !!prev ? 1 : 0.6);
  ui.finTime.textContent = fmt(sec);
  finishMedal(def.practice || !def.medals ? -1 : m, def.practice ? 'TEST FROM HERE' : !def.medals ? 'TEST DRIVE' : m >= 0 ? MEDAL_NAMES[m] + ' MEDAL' : 'NO MEDAL');
  const owner = ownerRun ? 'Sovereign · private time · ' : '';
  if (def.practice) finishCompare('Practice from the middle · time not saved');
  else if (isBest && prev) finishCompare(owner + 'New personal best', '', '−' + ((prev.steps - r.steps) * DT).toFixed(3), true);
  else if (isBest) finishCompare(owner + 'First time set', '', '', true);
  else finishCompare(owner + 'Best', fmt(prev.steps * DT), '+' + ((r.steps - prev.steps) * DT).toFixed(3), false);
  const nowUnlockedNext = G.mode === 'campaign' && G.trackIdx + 1 < TRACKS.length && unlocked(G.trackIdx + 1);
  setFinishRewards(TRACKS.map((t, k) => !openBefore[k] && unlocked(k) ? (k > 0 && TRACKS[k - 1].world !== t.world
    ? { kind: 'world', text: 'New world', value: THEMES[t.world].name } : { kind: 'track', text: 'New track', value: t.name }) : null).filter(Boolean));
  for (const gift of gifts) addFinishReward({ kind: 'item', text: 'New item', value: gift });
  ui.nextBtn.classList.toggle('hidden', !nowUnlockedNext && G.mode !== 'tutorial');
  setFinishLabel(ui.nextBtn, G.mode === 'tutorial' ? 'START CAMPAIGN' : 'NEXT TRACK');
  if (G.mode === 'tutorial') { finishMedal(-1, 'TRAINING COMPLETE'); finishCompare("You're ready for the campaign", '', '', true); setFinishRewards([]); }
  $('shareBtn').classList.toggle('hidden', !def.daily || ownerRun);
  const exitLabel = { test: 'EDITOR', daily: 'DAILY TRACK', tutorial: 'ALL RACES' }[G.mode];
  setFinishLabel(ui.finMenuBtn, G.mode === 'showcase' ? showcaseExitLabel() : exitLabel || 'TRACKS');
  if (G.mode === 'party') { online.partyFinished(r.steps); return; }
  if (G.mode === 'knockout') Knockout.finished(result);
  revealFinish(result);
}
function revealFinish(result) {
  setTimeout(() => {
    if (!G.overlay && G.screen === 'race' && G.race.state === 'finished' && G.race.lastRun === result) showOverlay('finish');
  }, 1000);
}
// The car drives on controls rounded to 1/1000, and each run keeps them (as runs of equal steps:
// count, throttle, brake, steer, handbrake). The online checker replays them with the same physics.
const roundControl = (v, min) => Math.round(Math.min(1, Math.max(min, Number(v) || 0)) * 1000);
function recordControls(r, inp) {
  const t = roundControl(inp.throttle, 0), b = roundControl(inp.brake, 0), s = roundControl(inp.steer, -1),
        h = roundControl(inp.hand === true ? 1 : inp.hand, 0), list = r.inputs, n = list.length;
  if (n && list[n - 4] === t && list[n - 3] === b && list[n - 2] === s && list[n - 1] === h) list[n - 5]++;
  else list.push(1, t, b, s, h);
  return { throttle: t / 1000, brake: b / 1000, steer: s / 1000, hand: h / 1000 };
}
function simStep(inp, tickEnd) {
  if (G.mode === 'ranked') { RankedRace.tick(inp, tickEnd); return; }
  const r = G.race;
  if (r.look?.[0] === OWNER_CAR_STYLE && !globalThis.StudioUI?.isOwner()) { ownerRaceAccessLost(); return; }
  if (r.state === 'ready') {
    if (inp.throttle <= 0) return;
    r.state = 'running';
  }
  if (r.state === 'countdown') {
    SIM.t = 0;
    physics(car, G.trk, ZERO); r.cd--;
    if (r.cd > 0 && r.cd % CD_STEP === 0) { showCountdown(String(r.cd / CD_STEP)); sound.beep(440, 0.14); }
    if (r.cd <= 0) { r.state = 'running'; showCountdown('GO!'); sound.beep(880, 0.35); }
    return;
  }
  if (r.state === 'running' || r.state === 'finished') {
    if (r.state === 'running') SIM.t = r.steps * DT; else SIM.t += DT;
    physics(car, G.trk, r.state === 'running' ? recordControls(r, inp) : { throttle: 0, brake: 1, steer: 0, hand: 0 });
    if (r.state === 'running') {
      // These are one-tick contacts. The stats pass consumes them before the next render.
      if (car.ev.pads) sound.whoosh(1);
      else if (car.ev.boosts) sound.whoosh(0.7);
      if (r.firstRaceGuide) advanceFirstRaceGuide(r.firstRaceGuide, inp);
      if (r.steps % GHOST_EVERY === 0) recordFrame(r.frames);
      r.steps++;
      trackStats(inp);
      if (G.mode === 'endless') Endless.tick();
      checkGates();
    }
    if (G.mode === 'endless' && !car.loop && car.pos[1] < G.trk.minY - 0.5) {
      // Below every piece of road the car can only come down on the ground. The run ends when it lands
      // (or drops 12 m below the road over a deep valley), and the car stays where it hit the ground.
      const ground = G.world.gh(car.pos[0], car.pos[2]) + 0.45, down = car.pos[1] <= ground;
      if (r.state === 'running' && (down || car.pos[1] < G.trk.minY - EndlessCore.FALL_DEPTH)) Endless.fell();
      if (down) {
        if (len(car.vel) > 2) Endless.landed();
        car.pos[1] = ground; car.vel = [0, 0, 0]; car.prevPos = car.pos.slice();
      }
      return;
    }
    if (car.pos[1] < G.trk.minY - 12 && !car.loop) {
      if (r.state === 'finished') { car.vel = [0, 0, 0]; car.prevPos = car.pos.slice(); }
      else { const hadCp = !!r.lastCp; respawn(false); if (G.mode === 'tutorial') showSplit(hadCp ? 'OOPS! BACK TO THE LAST CHECKPOINT' : 'OOPS! FELL OFF, TRY AGAIN', 'info', 2600); }
    }
    return;
  }
  SIM.t += DT;
  physics(car, G.trk, ZERO);
}

// ---------------------------------------------------------------------
// Stats and challenges
// ---------------------------------------------------------------------
function trackStats(inp) {
  if (G.challenge) {
    const events = car.ev;
    events.loops = events.jumps = events.pads = events.boosts = 0;
    return;
  }
  const v = len(car.vel);
  stats.distance += v * DT; stats.driveTime += DT;
  if (car.grounded && !car.loop && Math.abs(car.vr) > 3.2) stats.drift += v * DT;
  stats.topSpeed = Math.max(stats.topSpeed, v * 3.6);
  if (inp.brake) G.race.usedBrake = true;
  const e = car.ev;
  stats.loops += e.loops; stats.jumps += e.jumps; stats.pads += e.pads; stats.boosts += e.boosts;
  e.loops = e.jumps = e.pads = e.boosts = 0;
  if (++G.statsDirty > 600) { G.statsDirty = 0; saveStats(); checkChallenges(); }
}
function saveStats() {
  // Another tab may have finished a different challenge since this one last saved.
  const saved = store.get('stats', {}).done;
  if (Array.isArray(saved)) stats.done = [...new Set([...stats.done, ...saved])];
  store.set('stats', stats);
}
const worldBronze = w => TRACKS.filter(t => t.world === w).every(t => bestMedal(t) >= 0);
const countMedals = maxIdx => TRACKS.filter(t => { const m = bestMedal(t); return m >= 0 && m <= maxIdx; }).length;
const CHALLENGES = [
  { id: 'first', name: 'First Finish', desc: 'Finish any track', p: () => Math.min(1, stats.finishes) },
  { id: 'valley', name: 'Valley Graduate', desc: 'Bronze or better on all Green Valley tracks', p: () => worldMedals('valley') / TRACKS.filter(t => t.world === 'valley').length },
  { id: 'desert', name: 'Desert Rat', desc: 'Bronze or better on all Desert Canyon tracks', p: () => worldMedals('desert') / TRACKS.filter(t => t.world === 'desert').length },
  { id: 'city', name: 'City Lights', desc: 'Bronze or better on all Night City tracks', p: () => worldMedals('city') / TRACKS.filter(t => t.world === 'city').length },
  { id: 'snow', name: 'Snow Day', desc: 'Bronze or better on all Snow Peaks tracks', p: () => worldMedals('snow') / TRACKS.filter(t => t.world === 'snow').length },
  { id: 'gold', name: 'Golden Touch', desc: 'Earn 5 gold medals (or better)', p: () => countMedals(1) / 5 },
  { id: 'author', name: 'Author Beater', desc: 'Beat any author time', p: () => Math.min(1, countMedals(0)) },
  { id: 'loops', name: 'Loop Lover', desc: 'Drive through 25 loops', p: () => stats.loops / 25 },
  { id: 'jumps', name: 'Frequent Flyer', desc: 'Make 40 big jumps', p: () => stats.jumps / 40 },
  { id: 'drift', name: 'Drift King', desc: 'Drift for 3 km in total', p: () => stats.drift / 3000 },
  { id: 'trip', name: 'Road Trip', desc: 'Drive 100 km in total', p: () => stats.distance / 100000 },
  { id: 'speed', name: 'Speed Demon', desc: 'Reach 300 km/h', p: () => stats.topSpeed / 300 },
  { id: 'cars', name: 'Car Collector', desc: 'Finish a track with Comet, Brick and Dart', p: () => stats.cars.slice(0, 3).filter(Boolean).length / 3 },
  { id: 'daily', name: 'Daily Driver', desc: 'Finish 5 daily tracks', p: () => stats.dailyDates.length / 5 },
  { id: 'builder', name: 'Architect', desc: 'Finish a track with 25+ pieces from the gallery, a shared code, or the editor', p: () => stats.bigTrack / 25 },
];
// ---- rewards: paints, stripes, wheels, stickers and a 4th car, earned by playing
const REWARDS = [
  { kind: 'wheel', i: 1, name: 'BLACK WHEELS', need: 'medals', n: 3 }, { kind: 'paint', i: 9, name: 'LIME PAINT', need: 'medals', n: 4 },
  { kind: 'sticker', i: 2, name: 'STAR STICKER', need: 'medals', n: 6 }, { kind: 'wheel', i: 2, name: 'WHITE WHEELS', need: 'medals', n: 8 },
  { kind: 'paint', i: 10, name: 'NEON PINK PAINT', need: 'medals', n: 10 }, 
  { kind: 'sticker', i: 3, name: 'FLAMES STICKER', need: 'medals', n: 16 }, { kind: 'paint', i: 11, name: 'PEARL PAINT', need: 'medals', n: 20 },
  { kind: 'accent', i: 6, name: 'GOLD STRIPES', need: 'golds', n: 3 }, { kind: 'wheel', i: 4, name: 'GOLD WHEELS', need: 'golds', n: 6 },
  { kind: 'paint', i: 12, name: 'GOLD PAINT', need: 'golds', n: 12 }, { kind: 'sticker', i: 5, name: 'CHECKER STICKER', need: 'authors', n: 1 },
  { kind: 'wheel', i: 3, name: 'RED WHEELS', need: 'challenges', n: 4 }, { kind: 'accent', i: 8, name: 'PINK STRIPES', need: 'challenges', n: 8 },
  { kind: 'sticker', i: 4, name: 'BOLT STICKER', need: 'dailies', n: 3 }, { kind: 'paint', i: 14, name: 'CYAN PAINT', need: 'training', n: 1 },
  { kind: 'paint', i: 13, name: 'MIDNIGHT PAINT', need: 'city', n: 1 }, { kind: 'accent', i: 7, name: 'NEON STRIPES', need: 'city', n: 3 },
  { kind: 'wheel', i: 5, name: 'NEON WHEELS', need: 'city', n: 6 },
];
function rewardProgress(r) {
  return { medals: () => countMedals(3), golds: () => countMedals(1), authors: () => countMedals(0), challenges: () => stats.done.length,
           dailies: () => stats.dailyDates.length, training: () => stats.tutorialDone ? 1 : 0, city: () => worldMedals('city') }[r.need]();
}
const rewardFor = (kind, i) => REWARDS.find(r => r.kind === kind && r.i === i);
const isOpen = (kind, i) => {
  if (kind === 'car' && i === OWNER_CAR_STYLE) return ownerCarAllowed();
  const collectible = packPart(kind, i);
  if (collectible) return garageWalletReady && RushEconomy.available && RushEconomy.owns(collectible.id);
  const item = shopPart(kind, i);
  if (item) return (garageWalletReady && RushEconomy.available) ? RushEconomy.owns(item.id) : carPrefs[garageField(kind)] === i;
  const reward = rewardFor(kind, i); return !reward || rewardProgress(reward) >= reward.n;
};
function needText(r) {
  const have = Math.min(rewardProgress(r), r.n);
  return { medals: 'Earn ' + r.n + ' medals', golds: 'Earn ' + r.n + ' gold medals', authors: 'Beat an author time', challenges: 'Complete ' + r.n + ' challenges',
           dailies: 'Finish ' + r.n + ' daily tracks', training: 'Finish the training', city: 'Earn ' + r.n + ' Night City medal' + (r.n > 1 ? 's' : '') }[r.need] + ' (' + have + '/' + r.n + ')';
}
function checkRewards(quiet) {   // returns the names of rewards that just opened
  if (!stats.rewardsSeen) { stats.rewardsSeen = REWARDS.filter(r => rewardProgress(r) >= r.n).map(r => r.name); saveStats(); return []; }
  const fresh = REWARDS.filter(r => rewardProgress(r) >= r.n && !stats.rewardsSeen.includes(r.name));
  if (!fresh.length) return [];
  stats.rewardsSeen = stats.rewardsSeen.concat(fresh.map(r => r.name)); saveStats();
  if (!quiet) fresh.forEach((r, k) => setTimeout(() => { toast('NEW REWARD: ' + r.name + ' · SEE THE GARAGE'); sound.beep(1568, 0.18); }, 2600 + k * 1800));
  return fresh.map(r => r.name);
}
// ---- coins for racing, besides challenges: medals (once per track and medal), the daily track, and a bonus for
// playing every day (more for each day in a row). Endless Rush stages and Knockout places pay in their own files.
const MEDAL_COINS = [30, 20, 15, 15];   // author, gold, silver, bronze
const STREAK_COINS = [20, 30, 40, 50, 60, 80, 100];
async function raceCoins(def, medal) {
  if (!RushEconomy.available) return 0;
  const key = trackRecordKey(def), where = def.daily ? 'daily:' + def.date : 'medal:' + key;
  let coins = 0;
  if (medal >= 0) for (let k = 3; k >= medal; k--) coins += (await RushEconomy.awardOnce(where + ':' + k, MEDAL_COINS[k])).coins || 0;
  if (def.daily) coins += (await RushEconomy.awardOnce('daily:' + def.date + ':finish', 25)).coins || 0;
  return coins;
}
async function dayBonus() {
  const today = dayString();
  if (!RushEconomy.available || RushEconomy.claimed('day:' + today)) return 0;
  const streak = stats.lastPlay === dayString(-1) ? (stats.playStreak || 0) + 1 : stats.lastPlay === today ? stats.playStreak || 1 : 1;
  const result = await RushEconomy.awardOnce('day:' + today, STREAK_COINS[Math.min(streak, 7) - 1]);
  if (result.coins) {
    stats.playStreak = streak; stats.lastPlay = today; saveStats();
    setTimeout(() => toast('Daily bonus · ' + (streak > 1 ? streak + ' days in a row' : 'first race today') + ' · +' + result.coins + ' coins'), 1800);
  }
  return result.coins || 0;
}
const pendingChallengeCoins = new Set();
async function checkChallenges(restore = false) {
  const fresh = CHALLENGES.filter(c => !stats.done.includes(c.id) && (RushEconomy.claimed(c.id) || c.p() >= 1));
  if (fresh.length) { stats.done = stats.done.concat(fresh.map(c => c.id)); saveStats(); }
  // Include older completed challenges on the first load after updating the game.
  const ids = stats.done.filter(id => Number.isInteger(RushEconomy.rewards[id]) && !RushEconomy.claimed(id) && !pendingChallengeCoins.has(id));
  if (!ids.length) return;
  ids.forEach(id => pendingChallengeCoins.add(id));
  const result = await RushEconomy.award(ids);
  ids.forEach(id => pendingChallengeCoins.delete(id));
  if (!result.ok) {
    if (!restore && fresh.length) toast(fresh.map(c => c.name).join(' · ') + ' complete');
    return;
  }
  if (!result.coins) return;
  const label = result.credited.length === 1 ? CHALLENGES.find(c => c.id === result.credited[0])?.name : '';
  const title = label || result.credited.length + ' challenges complete';
  setTimeout(() => {
    toast(title + ' · +' + result.coins + ' coins');
    if (!restore) sound.beep(1320, 0.2);
  }, restore ? 250 : 1150);
}
function refreshChallenges() {
  $('chBalance').textContent = RushEconomy.available ? String(RushEconomy.balance) : 'Unavailable';
  $('chList').innerHTML = CHALLENGES.map(c => {
    const earned = RushEconomy.claimed(c.id);
    const done = earned || stats.done.includes(c.id) || c.p() >= 1, p = done ? 1 : clamp(c.p(), 0, 1);
    const coins = RushEconomy.rewards[c.id];
    return '<div class="chcard' + (done ? ' done' : '') + '"><div class="chname">' + (done ? '<i class="ic ic-trophy"></i>' : '') + c.name.toUpperCase() + '</div><div class="chdesc">' + c.desc +
      '</div><div class="chbar"><i style="width:' + Math.round(p * 100) + '%"></i></div><div class="chcoins">' +
      (earned ? coins + ' coins earned' : '+' + coins + ' coins') + '</div></div>';
  }).join('');
  const kms = stats.distance / 1000, mins = stats.driveTime / 60;
  const rows = [['Runs started', stats.runs], ['Finishes', stats.finishes], ['Distance', kms.toFixed(1) + ' km'], ['Driving time', mins.toFixed(0) + ' min'],
    ['Top speed', Math.round(stats.topSpeed) + ' km/h'], ['Loops', stats.loops], ['Big jumps', stats.jumps], ['Boost pads', stats.boosts],
    ['Drifting', (stats.drift / 1000).toFixed(2) + ' km'], ['Checkpoint restarts', stats.respawns], ['Daily tracks', stats.dailyDates.length],
    ['Daily streak', stats.streak + ' days'], ['Medals', countMedals(3) + '/' + TRACKS.length], ['Challenges', CHALLENGES.filter(c => stats.done.includes(c.id) || RushEconomy.claimed(c.id)).length + '/' + CHALLENGES.length]];
  $('statList').innerHTML = rows.map(([a, b]) => '<div class="srow2"><span>' + a + '</span><b>' + b + '</b></div>').join('');
}

// ---------------------------------------------------------------------
// Daily track
// ---------------------------------------------------------------------
function dayString(offset = 0) {
  const d = new Date(Date.now() + offset * 864e5);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
const DAY_ONE = Date.UTC(2026, 10, 15);
// Daily #8 starts the four-world rotation. Existing daily records keep their original course.
const FOUR_WORLD_DAILY_START = 8;
function dailyDef(date = dayString(), useLegacyRotation = false) {
  const [y, m, d] = date.split('-').map(Number), num = Math.round((Date.UTC(y, m - 1, d) - DAY_ONE) / 864e5) + 1;
  const legacyWorld = WORLD_ORDER[((num % 3) + 3) % 3];
  const world = num >= FOUR_WORLD_DAILY_START && !useLegacyRotation ? WORLD_ORDER[(num - 1) % WORLD_ORDER.length] : legacyWorld;
  const changed = world !== legacyWorld, suffix = changed ? '-' + world : '';
  const cacheKey = 'daily.' + date + suffix;
  let gen = store.get(cacheKey, null);
  if (!gen || !gen.code) {
    const fallback = changed ? TRACKS.find(t => t.world === world) : ORIGINAL_SUNNY_START;
    gen = generateDaily('daily-' + date, world) || { code: fallback.code, medals: fallback.medals };
    store.set(cacheKey, gen);
  }
  return { id: 'd' + date.replace(/-/g, '') + suffix, partyKey: 'daily:' + date + (changed ? ':' + world : ''),
    name: 'Daily #' + num, num, date, world, code: gen.code, medals: gen.medals, daily: true };
}
function refreshDaily() {
  const def = dailyDef(), b = bestFor(def), m = b ? medalIndex(def, b.steps * DT) : -1;
  G.dailyDef = def;
  $('dNum').textContent = 'DAILY #' + def.num;
  $('dDate').textContent = new Date(def.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase() + ' · ' + THEMES[def.world].name;
  $('dMap').innerHTML = trackMap(def.code);
  $('dMedals').innerHTML = def.medals.map((s, q) => '<div class="row">' + medalDot(q) + MEDAL_NAMES[q] + '<b>' + fmt(s) + '</b></div>').join('');
  $('dBest').innerHTML = b ? (m >= 0 ? medalDot(m) : '') + fmt(b.steps * DT) : '—';
  $('dStreak').innerHTML = stats.streak > 1 && (stats.lastDaily === dayString() || stats.lastDaily === dayString(-1)) ? '<i class="ic ic-flame"></i>' + stats.streak + ' DAY STREAK' : '';
  if (G.def !== def && (!G.def || G.def.id !== def.id)) loadTrack(def);
}
function shareText(def) {
  const b = bestFor(def); if (!b) return '';
  const sec = b.steps * DT, m = medalIndex(def, sec);
  return 'Track Rush ' + def.name + ' — ' + fmt(sec) + (m >= 0 ? ' ' + MEDAL_EMOJI[m] + ' ' + MEDAL_NAMES[m][0] + MEDAL_NAMES[m].slice(1).toLowerCase() : '') +
         ' · ' + recordedClass(b).name.toLowerCase() + ' car';
}
function copyText(text, okMsg) {
  const fallback = () => { $('codeTitle').textContent = 'COPY THIS'; $('codeText').value = text; $('codeErr').textContent = 'Select the text above and copy it.'; $('codeLoadBtn').classList.add('hidden'); showOverlay('codeBox'); $('codeText').select(); };
  try { navigator.clipboard.writeText(text).then(() => toast(okMsg), fallback); } catch (e) { fallback(); }
}

// ---------------------------------------------------------------------
// Sound and music (all made in code)
// ---------------------------------------------------------------------
let actx = null;
const sound = (() => {
  let master, gain, o1, o2, o3, g3, filt, nGain, tireFilter, wGain, wFilt, rGain, muted = false, engineStyle = -1;
  // each car sounds different: wave shapes, pitch, gear spacing and filter
  const ENGINES = [
    { w1: 'sawtooth', w2: 'square', base: 55, gearUp: 10, span: 70, gearAt: 15, filt: 500, sub: 0.5, whistle: 0 },     // COMET
    { w1: 'square', w2: 'sawtooth', base: 40, gearUp: 7, span: 52, gearAt: 13, filt: 380, sub: 0.5, whistle: 0 },      // BRICK: deep rally growl
    { w1: 'sawtooth', w2: 'sawtooth', base: 78, gearUp: 15, span: 120, gearAt: 17, filt: 900, sub: 1.006, whistle: 0 }, // DART: high racing whine
    { w1: 'sawtooth', w2: 'triangle', base: 60, gearUp: 11, span: 85, gearAt: 16, filt: 650, sub: 0.5, whistle: 1 },   // BOLT: turbo with a whistle
    { w1: 'square', w2: 'triangle', base: 46, gearUp: 9, span: 67, gearAt: 13, filt: 490, sub: 0.5, whistle: 0 },      // MANTIS
    { w1: 'triangle', w2: 'sawtooth', base: 65, gearUp: 12, span: 84, gearAt: 14, filt: 750, sub: 1.004, whistle: 0 }, // KESTREL
    { w1: 'sawtooth', w2: 'square', base: 68, gearUp: 14, span: 104, gearAt: 17, filt: 810, sub: 0.5, whistle: 1 },   // TYPHOON
    { w1: 'square', w2: 'triangle', base: 36, gearUp: 7, span: 59, gearAt: 15, filt: 420, sub: 0.5, whistle: 0 },      // SIDEWINDER
    { w1: 'triangle', w2: 'sawtooth', base: 71, gearUp: 12, span: 88, gearAt: 12, filt: 790, sub: 1.005, whistle: 0 }, // PULSAR
    { w1: 'sawtooth', w2: 'triangle', base: 52, gearUp: 13, span: 112, gearAt: 19, filt: 850, sub: 0.5, whistle: 1 }, // NIGHTJAR
    { w1: 'triangle', w2: 'sawtooth', base: 54, gearUp: 15, span: 124, gearAt: 18, filt: 940, sub: 0.5, whistle: 1 }, // SOVEREIGN
  ];
  function init() {
    if (actx) return;
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = settings.volume; master.connect(actx.destination);
      o1 = actx.createOscillator(); o1.type = 'sawtooth'; o2 = actx.createOscillator(); o2.type = 'square';
      filt = actx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
      gain = actx.createGain(); gain.gain.value = 0;
      o1.connect(filt); o2.connect(filt); filt.connect(gain); gain.connect(master); o1.start(); o2.start();
      o3 = actx.createOscillator(); o3.type = 'sine'; g3 = actx.createGain(); g3.gain.value = 0; o3.connect(g3); g3.connect(master); o3.start();   // turbo whistle
      const buf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate), ch = buf.getChannelData(0);
      for (let k = 0; k < ch.length; k++) ch[k] = Math.random() * 2 - 1;
      sound.noise = buf;
      const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
      tireFilter = actx.createBiquadFilter(); tireFilter.type = 'bandpass'; tireFilter.frequency.value = 1700; tireFilter.Q.value = 2.5;
      nGain = actx.createGain(); nGain.gain.value = 0;
      src.connect(tireFilter); tireFilter.connect(nGain); nGain.connect(master); src.start();
      const src2 = actx.createBufferSource(); src2.buffer = buf; src2.loop = true; src2.playbackRate.value = 0.73;   // wind
      const hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320;
      wFilt = actx.createBiquadFilter(); wFilt.type = 'lowpass'; wFilt.frequency.value = 800;
      wGain = actx.createGain(); wGain.gain.value = 0;
      src2.connect(hp); hp.connect(wFilt); wFilt.connect(wGain); wGain.connect(master); src2.start();
      const src3 = actx.createBufferSource(); src3.buffer = buf; src3.loop = true; src3.playbackRate.value = 1.13;   // rain
      const rf = actx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 2600;
      rGain = actx.createGain(); rGain.gain.value = 0;
      src3.connect(rf); rf.connect(rGain); rGain.connect(master); src3.start();
      music.init();
    } catch (e) { actx = null; }
  }
  function update(speed, throttle, drift, on) {
    if (!actx) return;
    const version = G.screen === 'race' && G.mode !== 'ranked' ? G.race.handlingVersion : HANDLING_VERSION;
    const body = G.screen === 'race' ? (G.race.look?.[0] ?? carPrefs.style) : carPrefs.style;
    const style = carClassIndex(body, version), E = ENGINES[style];
    if (engineStyle !== style) { engineStyle = style; o1.type = E.w1; o2.type = E.w2; }
    const sp = Math.abs(speed), gear = Math.min(5, Math.floor(sp / E.gearAt)), f = (sp - gear * E.gearAt) / E.gearAt, t = actx.currentTime;
    const hz = E.base + gear * E.gearUp + f * E.span;
    o1.frequency.setTargetAtTime(hz, t, 0.05); o2.frequency.setTargetAtTime(hz * E.sub, t, 0.05);
    filt.frequency.setTargetAtTime(E.filt + sp * 18 + (throttle ? 400 : 0), t, 0.08);
    gain.gain.setTargetAtTime(muted || !on ? 0 : 0.035 + (throttle ? 0.03 : 0), t, 0.08);
    o3.frequency.setTargetAtTime(900 + sp * 28, t, 0.1);
    g3.gain.setTargetAtTime(muted || !on || !E.whistle ? 0 : (throttle ? 0.006 + clamp(sp / 70, 0, 1) * 0.01 : 0.002), t, 0.12);
    const slip = clamp((drift - 2.5) / 12, 0, 1);
    const wet = !!G.world?.theme.wet;
    const tirePitch = car.onIce ? 2800 : wet ? 1100 : 1650;
    tireFilter.frequency.setTargetAtTime(tirePitch + slip * 700, t, 0.07);
    tireFilter.Q.setTargetAtTime(car.onIce || wet ? 0.8 : 2.4, t, 0.08);
    nGain.gain.setTargetAtTime(muted || !on ? 0 : slip * (car.onIce ? 0.045 : 0.075), t, 0.05);
    rGain.gain.setTargetAtTime(muted || !(G.world && G.world.theme.wet) ? 0 : 0.045, t, 0.4);
    const w = clamp((sp - 12) / 60, 0, 1);
    wGain.gain.setTargetAtTime(muted || !on ? 0 : w * w * 0.09, t, 0.15); wFilt.frequency.setTargetAtTime(500 + sp * 40, t, 0.15);
  }
  function tone(type, hz, vol, dur, slide) {
    if (!actx || muted) return;
    try {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.type = type; o.frequency.value = hz; if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.value = vol; g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.3);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.3);
    } catch (e) { /* ignore */ }
  }
  function whoosh(v) {
    if (!actx || muted || !sound.noise) return;
    try {
      const t = actx.currentTime, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
      s.buffer = sound.noise; f.type = 'bandpass'; f.Q.value = 1.1;
      f.frequency.setValueAtTime(320, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.35);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.17 * v, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + 0.65);
    } catch (e) { /* ignore */ }
  }
  function noiseBurst(t, dur, type, freq, q, vol, attack = 0.02) {
    const s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
    s.buffer = sound.noise; s.loop = true; fl.type = type; fl.frequency.value = freq; fl.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  function chime(up) {   // checkpoint: two quick notes, rising if you are ahead, falling if behind
    if (!actx || muted) return;
    const a = up === false ? [1318, 988] : up === true ? [1175, 1760] : [1175, 1568];
    tone('triangle', a[0], 0.12, 0.09); setTimeout(() => tone('triangle', a[1], 0.12, 0.16), 70);
  }
  function cheer(v) {    // finish: a crowd that swells and claps
    if (!actx || muted || !sound.noise) return;
    try {
      const t = actx.currentTime;
      noiseBurst(t, 2.8 * v + 0.8, 'bandpass', 900, 0.6, 0.09 * v + 0.03, 0.35);
      noiseBurst(t + 0.1, 2.4 * v + 0.6, 'bandpass', 2200, 0.8, 0.04 * v + 0.015, 0.4);
      for (let k = 0; k < 26 * v; k++) noiseBurst(t + 0.2 + Math.random() * 2.2 * v, 0.06, 'highpass', 1800, 0.7, 0.05 * Math.random() + 0.02, 0.004);
      for (let k = 0; k < 3; k++) { const st = t + 0.3 + k * 0.45 + Math.random() * 0.2, o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(420 + Math.random() * 120, st); o.frequency.exponentialRampToValueAtTime(900 + Math.random() * 200, st + 0.35);
        g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.025 * v, st + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, st + 0.45);
        o.connect(g); g.connect(master); o.start(st); o.stop(st + 0.5); }
    } catch (e) { /* ignore */ }
  }
  function crunch(v) { if (!actx || muted || !sound.noise) return; try { noiseBurst(actx.currentTime, 0.22, 'lowpass', 420, 0.8, 0.22 * v, 0.005); } catch (e) { /* ignore */ } }
  return {
    init, update, whoosh, chime, cheer, crunch, beep: (hz, dur) => tone('triangle', hz, 0.13, dur), thud: v => tone('sine', 120, 0.25 * v, 0.25, 45),
    click: () => tone('square', 900, 0.03, 0.04), toggle: () => { muted = !muted; music.mute(muted); toast(muted ? 'SOUND OFF' : 'SOUND ON'); },
    volume: v => { if (master) master.gain.value = v; }, resume: () => { try { actx && actx.resume(); } catch (e) { /* ignore */ } },
  };
})();

// a small step sequencer: bass, arpeggio and drums, one song for the whole game
const music = (() => {
  // one song for the whole game: it never changes between worlds, so there is no jump
  const SONG = { bpm: 118, chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], arp: 'square', base: 130.81, kick: [0, 8], snare: [4, 12], hat: 2 };
  let out = null, step = 0, nextT = 0, timer = 0, muted = false;
  const hz = (base, semi) => base * Math.pow(2, semi / 12);
  function init() {
    out = actx.createGain(); out.gain.value = 0; out.connect(actx.destination);
    out.gain.setTargetAtTime(settings.music * 0.35, actx.currentTime, 0.6);   // the song fades in
    nextT = actx.currentTime + 0.1;
    timer = setInterval(schedule, 40);
  }
  function note(type, f, t, dur, vol, cutoff) {
    const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    if (cutoff) { const fl = actx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cutoff; o.connect(fl); fl.connect(g); } else o.connect(g);
    g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  function hit(t, kind) {
    if (kind === 'kick') { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2); return; }
    if (!sound.noise) return;
    const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain(); s.buffer = sound.noise;
    f.type = kind === 'hat' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'hat' ? 7000 : 1600;
    const v = kind === 'hat' ? 0.07 : 0.22, d = kind === 'hat' ? 0.04 : 0.14;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + d + 0.02);
  }
  function schedule() {
    if (!actx || !out) return;
    const sixteenth = 60 / SONG.bpm / 4;
    if (nextT < actx.currentTime - 0.2) nextT = actx.currentTime + 0.05;
    while (nextT < actx.currentTime + 0.18) {
      if (!muted && settings.music > 0) {
        const s16 = step % 16, chord = SONG.chords[Math.floor(step / 16) % SONG.chords.length];
        if (s16 % 4 === 0 || s16 === 14) note('sawtooth', hz(SONG.base / 2, chord[0]), nextT, sixteenth * 1.8, 0.16, 420);
        if (step % 2 === 0 || SONG.arp === 'triangle') {
          const tone = chord[(step >> (SONG.arp === 'triangle' ? 0 : 1)) % 3] + (s16 >= 8 ? 12 : 0);
          note(SONG.arp, hz(SONG.base * 2, tone), nextT, sixteenth * 1.5, SONG.arp === 'triangle' ? 0.07 : 0.035, SONG.arp === 'sawtooth' ? 1800 : 0);
        }
        if (SONG.kick.includes(s16)) hit(nextT, 'kick');
        if (SONG.snare.includes(s16)) hit(nextT, 'snare');
        if (s16 % SONG.hat === 0) hit(nextT, 'hat');
      }
      nextT += sixteenth; step++;
    }
  }
  return {
    init,
    volume(v) { if (out && actx) out.gain.setTargetAtTime(muted ? 0 : v * 0.35, actx.currentTime, 0.15); },   // slider changes glide, no click
    mute(m) { muted = m; if (out && actx) out.gain.setTargetAtTime(m ? 0 : settings.music * 0.35, actx.currentTime, 0.15); },   // mute fades out
  };
})();

// ---------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------
const $ = id => document.getElementById(id);
const ui = {
  hud: $('hud'), time: $('time'), cpNum: $('cpNum'), cpDots: $('cpDots'), target: $('target'), speedNum: $('speedNum'),
  speedUnit: $('speedUnit'), speedBar: $('speedBar'), boost: $('boostTag'), hint: $('hint'),
  trackLabel: $('trackLabel'), countdown: $('countdown'), finTime: $('finTime'), finMedal: $('finMedal'), finPB: $('finPB'),
  finUnlock: $('finUnlock'), nextBtn: $('nextBtn'), finMenuBtn: $('finMenuBtn'), toast: $('toast'),
};
for (let k = 0; k < 24; k++) { const i = document.createElement('i'); if (k >= 15) i.className = k >= 20 ? 'r' : 'y'; ui.speedBar.appendChild(i); }
// A colour multiplied toward black (f < 1) or toward white (f > 1), as #rrggbb.
function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16), ch = [n >> 16, (n >> 8) & 255, n & 255];
  return '#' + ch.map(c => Math.round(f <= 1 ? c * f : c + (255 - c) * (f - 1)).toString(16).padStart(2, '0')).join('');
}
// A small medal coin, for lists and the HUD.
const medalDot = (k, size = 14) => '<i class="medal" style="--m:' + MEDAL_COLS[k] + ';--md:' + shadeHex(MEDAL_COLS[k], 0.62) +
  ';width:' + size + 'px;height:' + size + 'px"></i>';
// The big medal on the finish sheet: a coin with a star on a ribbon.
function medalBadge(k) {
  const c = MEDAL_COLS[k], d = shadeHex(c, 0.6), l = shadeHex(c, 1.45);
  return '<svg viewBox="0 0 72 92" aria-hidden="true">' +
    '<path d="M16 0h15l11 34H27z" fill="#1f6fe8"/><path d="M41 0h15L45 34H30z" fill="#ff5b1f"/>' +
    '<circle cx="39" cy="62" r="27" fill="rgba(0,0,0,.3)"/>' +
    '<circle cx="35" cy="58" r="27" fill="' + d + '"/><circle cx="35" cy="58" r="21.5" fill="' + c + '"/>' +
    '<path d="M35 43.5l4.4 9 9.9 1.4-7.2 7 1.7 9.8-8.8-4.6-8.8 4.6 1.7-9.8-7.2-7 9.9-1.4z" fill="' + d + '"/>' +
    '<path d="M19 52a17 17 0 0 1 11-10.5" stroke="' + l + '" stroke-width="3.5" stroke-linecap="round" fill="none"/></svg>';
}

// A small top-down map of a track for the menu cards: green start, yellow checkpoints,
// chequered finish. Where the road passes over itself, the upper road is drawn again
// on top so bridges read as bridges. Maps are cached by track code.
const trackMaps = new Map();
function segCross(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) return null;
  const qx = c[0] - a[0], qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null;
}
function trackMap(code) {
  if (trackMaps.has(code)) return trackMaps.get(code);
  let svg = '';
  try {
    const trk = buildTrack(code), pts = trk.path.map(q => q.p);
    if (pts.length > 1) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      const W = 100, H = 64, pad = 8;
      const k = Math.min((W - 2 * pad) / Math.max(x1 - x0, 1), (H - 2 * pad) / Math.max(z1 - z0, 1));
      const ox = (W - (x1 - x0) * k) / 2, oz = (H - (z1 - z0) * k) / 2;
      const map = p => [(p[0] - x0) * k + ox, (p[2] - z0) * k + oz, p[1]];
      // drop points in the middle of straight, even stretches: smaller drawing, faster bridge search
      const all = pts.map(map), P = [all[0]];
      for (let i = 1; i < all.length; i++) {
        const a = P[P.length - 1], b = all[i], c = all[i + 1];
        const la = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (la < 1e-3 && i < all.length - 1) continue;
        if (c && P.length > 1) {
          const lb = Math.hypot(c[0] - b[0], c[1] - b[1]);
          const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
          const ahead = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
          if (lb > 1e-3 && ahead > 0 && Math.abs(turn) < 0.01 * la * lb &&
              Math.abs((b[2] - a[2]) / la - (c[2] - b[2]) / lb) < 0.01) continue;
        }
        P.push(b);
      }
      const n = P.length;
      const xy = p => p[0].toFixed(1) + ',' + p[1].toFixed(1);
      const road = (list, bridge) => { const pl = '" points="' + list.map(xy).join(' ') + '"/>';
        return (bridge ? '<polyline class="tm-b' + pl : '') + '<polyline class="tm-r' + pl + '<polyline class="tm-l' + pl; };
      // the road within L of a point on segment s, following the line
      const piece = (s, t, L) => {
        const mid = [P[s][0] + (P[s + 1][0] - P[s][0]) * t, P[s][1] + (P[s + 1][1] - P[s][1]) * t];
        const walk = (from, step) => {
          const out = []; let left = L, q = mid;
          for (let i = from; i >= 0 && i < n && left > 0; i += step) {
            const p = P[i], dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
            if (dd >= left) { const u = left / dd; out.push([q[0] + (p[0] - q[0]) * u, q[1] + (p[1] - q[1]) * u]); break; }
            out.push(p); left -= dd; q = p;
          }
          return out;
        };
        return [...walk(s, -1).reverse(), mid, ...walk(s + 1, 1)];
      };
      let bridges = '';
      for (let a = 0; a < n - 1; a++) for (let b = a + 2; b < n - 1; b++) {
        const hit = segCross(P[a], P[a + 1], P[b], P[b + 1]); if (!hit) continue;
        const ya = P[a][2] + (P[a + 1][2] - P[a][2]) * hit[0], yb = P[b][2] + (P[b + 1][2] - P[b][2]) * hit[1];
        if (Math.abs(ya - yb) < LV / 2) continue;   // same height: a crossroads
        bridges += ya > yb ? road(piece(a, hit[0], 7), true) : road(piece(b, hit[1], 7), true);
      }
      const tileAt = type => trk.tiles.filter(t => t.type === type && t.c).map(t => map(t.c));
      const dot = (p, cls, r) => '<circle class="' + cls + '" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + r + '"/>';
      const fin = tileAt('finish')[0] || P[n - 1], st = tileAt('start')[0] || P[0];
      const fx = (fin[0] - 3.5).toFixed(1), fy = (fin[1] - 3.5).toFixed(1);
      svg = '<svg class="tmap" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + road(P) + bridges +
        tileAt('cp').map(p => dot(p, 'tm-c', 1.9)).join('') + dot(st, 'tm-s', 3.4) +
        '<g transform="translate(' + fx + ' ' + fy + ')"><rect class="tm-f" width="7" height="7"/><path d="M0 0h3.5v3.5H0zM3.5 3.5H7V7H3.5z" fill="#0d121e"/></g></svg>';
    }
  } catch (e) { svg = ''; }
  trackMaps.set(code, svg);
  return svg;
}

// ---------------------------------------------------------------------
// The finish sheet. Every mode fills it with these, so they all share one layout.
// ---------------------------------------------------------------------
const escHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// A button's label. The key or pad button that presses it is shown next to it (refreshFinishInputHints).
function setFinishLabel(button, text) { button.firstElementChild.textContent = text; }
// Your result against something: a label, a value and how it compares ('good', 'bad' or plain).
function finishCompare(label, value = '', delta = '', good = null) {
  ui.finPB.className = good === true ? 'good' : good === false ? 'bad' : '';
  ui.finPB.innerHTML = label ? '<span>' + escHTML(label) + '</span>' + (value ? '<b>' + escHTML(value) + '</b>' : '') +
    (delta ? '<em>' + escHTML(delta) + '</em>' : '') : '';
}
// One line of detail under the result, for example where time was lost.
function finishNote(label, value = '', delta = '') {
  $('finSector').innerHTML = label ? '<span>' + escHTML(label) + '</span>' + (value ? '<b>' + escHTML(value) + '</b>' : '') +
    (delta ? '<em>' + escHTML(delta) + '</em>' : '') : '';
}
// The medal earned (or none). Fills the line under the time and the big medal beside it.
function finishMedal(m, text) {
  const award = $('finAward'), emblem = $('finEmblem');
  award.style.setProperty('--medal', m >= 0 ? MEDAL_COLS[m] : '#ffffff');
  award.classList.toggle('won', m >= 0);
  ui.finMedal.textContent = text;
  emblem.innerHTML = m >= 0 ? medalBadge(m) : '';
}
// Rewards, one per row: { kind: 'track' | 'world' | 'item' | 'coins' | 'info', text, value }.
const finishRewards = [];
function drawFinishRewards() {
  ui.finUnlock.innerHTML = finishRewards.map(r => '<div class="fin-reward ' + r.kind + '"><i aria-hidden="true"></i><span>' +
    escHTML(r.text) + '</span>' + (r.value != null && r.value !== '' ? '<b>' + escHTML(r.value) + '</b>' : '') + '</div>').join('');
}
function setFinishRewards(list = []) { finishRewards.length = 0; finishRewards.push(...list); drawFinishRewards(); }
function addFinishReward(reward) { finishRewards.push(reward); drawFinishRewards(); }

const SCREENS = ['menu', 'modes', 'ranked', 'tracks', 'garage', 'editor', 'studio', 'daily', 'challenges', 'replay', 'party'];
const OVERLAYS = ['pause', 'settings', 'finish', 'codeBox', 'photoBox', 'board', 'ghostHub'];
const usesMenuGrid = screen => screen === 'menu' || screen === 'modes' || screen === 'ranked' || screen === 'studio';
function setScreenVisibility(name) {
  if (name === 'editor' && !G.editor) { openDraft(); return; }
  G.screen = name;
  for (const s of SCREENS) { const el = $(s); if (el) el.classList.toggle('hidden', s !== name); }
  ui.hud.classList.toggle('hidden', name !== 'race');
  ui.hud.classList.toggle('rival', !!G.challenge);
  $('touch').classList.toggle('on', name === 'race' && activeInput === 'touch');
  if (name !== 'race') releaseDrivingInput();
  hideOverlay();
}
function showScreen(name) {
  if (name === 'editor' && !G.editor) { openDraft(); return; }
  if (G.screen === 'studio' && name !== 'studio') globalThis.StudioUI?.clearSecrets();
  const keepGrid = usesMenuGrid(name) && usesMenuGrid(G.screen) && G.world?.homeGrid;
  setScreenVisibility(name);
  if (name !== 'race' && name !== 'replay') { G.race.state = 'idle'; G.race.paused = false; ui.countdown.className = ''; }
  if (usesMenuGrid(name) && !keepGrid) prepareMenuGrid();
  if (name === 'menu') refreshMenu();
  if (name === 'tracks') refreshTracks();
  if (name === 'modes') { $('modes').dataset.preview = 'campaign'; refreshModes(); }
  if (name === 'garage') startGarage();
  if (name === 'daily') refreshDaily();
  if (name === 'challenges') refreshChallenges();
  if (!keepGrid) G.cam.snap = true;
}
function showOverlay(name) {
  G.overlay = name;
  for (const o of OVERLAYS) $(o).classList.toggle('hidden', o !== name);
  document.body.classList.add('ovl'); releaseDrivingInput();
  if (name === 'finish') {
    refreshFinishTag();
    refreshFinishInputHints();
    const sheet = $('finishSheet');
    sheet.scrollTop = 0;
    sheet.focus({ preventScroll: true });
  }
}
// Your name plate on the finish sheet, in your driver tag's colour.
function refreshFinishTag() {
  const badge = $('finDriverTag'), color = RushCollection.colorFor(RushEconomy.tagColorId), name = getRacingName();
  badge.style.color = color || '';
  badge.innerHTML = (name ? '<b>' + escHTML(name) + '</b>' : '') + (RushEconomy.tagName ? '<span>' + escHTML(RushEconomy.tagName) + '</span>' : '');
}
function refreshFinishInputHints() {
  for (const [button, key, padKey] of [
    [$('retryBtn'), 'R', 'A'], [ui.nextBtn, 'N', 'Y'],
    [$('finish').querySelector('[data-act="replay"]'), 'V', ''], [ui.finMenuBtn, 'ESC', 'B'],
  ]) {
    let hint = button.querySelector('kbd');
    if (!hint) { hint = document.createElement('kbd'); button.appendChild(hint); }
    const shortcut = activeInput === 'keyboard' ? key : activeInput === 'pad' ? padKey : '';
    hint.textContent = shortcut; hint.hidden = !shortcut;
  }
}
function hideOverlay() { G.overlay = null; for (const o of OVERLAYS) $(o).classList.add('hidden'); document.body.classList.remove('ovl'); }
function releaseTouch() {   // let go of every touch button, so the car doesn't keep driving after a menu opens
  touchPointers.clear();
  for (const k in touch) touch[k] = k === 'axis' ? 0 : false;
  document.querySelectorAll('#touch .down').forEach(b => b.classList.remove('down'));
  const kn = document.getElementById('tKnob'); if (kn) kn.style.transform = '';
}
let toastT = 0;
function toast(text, bad) {
  ui.toast.textContent = text; ui.toast.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { ui.toast.className = ''; }, 2400);
}
function showCountdown(t) { const el = ui.countdown; el.textContent = t; el.className = t === 'GO!' ? 'go' : ''; void el.offsetWidth; el.classList.add('pop'); }
let splitT = 0;
function showSplit(text, cls, ms = 2200) {
  const el = $('split'); el.firstElementChild.textContent = text; el.className = text ? 'show ' + cls : '';
  clearTimeout(splitT); if (text) splitT = setTimeout(() => { el.className = ''; }, ms);
}
function flash() { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = 0.7; void f.offsetWidth; f.style.transition = 'opacity .35s'; f.style.opacity = 0; }

// ---- main menu
function menuCourse() { return stats.finishes > 0 ? SHOWCASE : TRACKS[0]; }
function prepareMenuGrid() {
  if (!G.world?.homeGrid) loadTrack(TRACKS[0], { cond: { time: 'day', weather: 'clear' }, homeGrid: true });
  else resetRun();
  car.spin = 0;
  G.cam.orbit = 0;
  G.cam.shake = 0;
  const look = store.get('car', null) || ownerCarSelected ? equippedRaceLook(true) : [2, 4, 4, 3, 1];
  G.menuCarModel = carModelFor(...look);
}
function refreshMenu() {
  const medals = TRACKS.map(t => bestMedal(t));
  const earned = medals.filter(m => m >= 0).length;
  const gold = medals.filter(m => m >= 0 && m <= 1).length;
  const completed = CHALLENGES.filter(c => stats.done.includes(c.id)).length;
  $('menuProgress').innerHTML = '<span><b>' + earned + '/' + TRACKS.length + '</b> TRACKS WITH A MEDAL</span> ' +
    '<span><b>' + gold + '</b> GOLD OR BETTER</span> <span><b>' + completed + '/' + CHALLENGES.length + '</b> CHALLENGES</span>';
}
// ---- track select
let tabWorld = TRACKS[G.trackIdx].world;
function refreshTracks() {
  $('tracks').classList.toggle('community-view', tabWorld === 'community');
  $('communityImport').classList.toggle('hidden', tabWorld !== 'community');
  const tabs = WORLD_ORDER.map(w => {
    const first = TRACKS.findIndex(t => t.world === w);
    return '<button class="wtab' + (w === tabWorld ? ' on' : '') + '" data-world="' + w + '">' + THEMES[w].name + (unlocked(first) ? '' : '<i class="ic ic-lock after"></i>') + '</button>';
  });
  $('worldTabs').innerHTML = tabWorld === 'community' ? '' : tabs.join('');
  $('tracksTitle').textContent = tabWorld === 'community' ? 'COMMUNITY TRACKS' : 'CHOOSE A TRACK';
  const cityNight = tabWorld === 'city';
  $('condBar').innerHTML = [['day', '<i class="ic ic-sun"></i>DAY'], ['night', '<i class="ic ic-moon"></i>NIGHT']].map(([v, l]) => '<button class="seg' + ((cityNight ? 'night' : settings.time) === v ? ' on' : '') + (cityNight && v === 'day' ? ' off' : '') + '" data-ck="time" data-cv="' + v + '">' + l + '</button>').join('') +
    '<span class="cgap"></span>' + [['clear', 'CLEAR'], ['rain', '<i class="ic ic-rain"></i>RAIN'], ['fog', '<i class="ic ic-fog"></i>FOG']].map(([v, l]) => '<button class="seg' + (settings.weather === v ? ' on' : '') + '" data-ck="weather" data-cv="' + v + '">' + l + '</button>').join('');
  if (tabWorld !== 'community') {
    const def = !G.world.homeGrid && TRACKS.includes(G.def) && G.def.world === tabWorld ? G.def :
      TRACKS[G.trackIdx].world === tabWorld ? TRACKS[G.trackIdx] : TRACKS.find(t => t.world === tabWorld);
    const cond = userCond(def);
    if (G.def !== def || !sameCond(G.world.cond, cond)) loadTrack(def, { cond });
  }
  $('trackCards').className = tabWorld === 'community' ? '' : 'tgrid';
  if (tabWorld === 'community') { online.renderGallery($('trackCards')); return; }
  const ownerSelected = equippedRaceLook(true)[0] === OWNER_CAR_STYLE;
  $('trackCards').innerHTML = TRACKS.map((t, k) => {
    if (t.world !== tabWorld) return '';
    const open = unlocked(k), b = bestFor(t), m = bestMedal(t, b);
    const privateBest = ownerSelected ? store.get(ownerBestKey(t), null) : null;
    const displayedBest = ownerSelected ? privateBest : b;
    const medalSource = m >= 0 && (!b || medalIndex(t, b.steps * DT) !== m)
      ? (ownerCourseMedals[trackRecordKey(t)] === m ? 'SOLO' : 'PRIOR LAYOUT') : '';
    const head = '<div class="thead"><div class="ttl"><div class="tnum">' + String(k + 1).padStart(2, '0') + '</div>' +
      (open ? '<button class="tname track-start" aria-label="Race ' + t.name + '">' + t.name.toUpperCase() + '</button>' :
              '<div class="tname">' + t.name.toUpperCase() + '</div>') + '</div>' + trackMap(t.code) + '</div>';
    // medal targets: the ones you have already beaten are lit
    const targets = t.medals.map((s, q) => '<span' + (m >= 0 && q >= m ? ' class="got"' : '') + '>' + medalDot(q, 10) +
      (s < 60 ? fmt(s).slice(2) : fmt(s)) + '</span>').join('');
    if (!open) return '<div class="tcard locked" data-track="' + k + '">' + head + '<div class="tmedals">' + targets + '</div>' +
      '<div class="tlock"><i class="ic ic-lock"></i><span>' + lockText(k) + '</span></div></div>';
    return '<div class="tcard" data-track="' + k + '">' + head +
      '<div class="tstat"><div class="tbest"><small>' + (ownerSelected ? 'PRIVATE BEST' : 'YOUR BEST') + '</small>' +
        (displayedBest ? fmt(displayedBest.steps * DT) : '<span class="none">NO TIME YET</span>') + '</div>' +
        (m >= 0 ? '<div class="tmedal">' + medalDot(m, 16) + '<span>' + MEDAL_NAMES[m] + (medalSource ? '<small>' + medalSource + '</small>' : '') + '</span></div>' : '') + '</div>' +
      '<div class="tmedals">' + targets + '</div>' +
      '<button class="tlb" data-board="' + k + '" aria-label="' + t.name + ' leaderboard"><i class="ic ic-trophy"></i>LEADERBOARD</button></div>';
  }).join('');
}
$('condBar').addEventListener('click', e => {
  const b = e.target.closest('[data-ck]'); if (!b || b.classList.contains('off')) return;
  settings[b.dataset.ck] = b.dataset.cv; store.set('settings', settings); sound.click(); refreshTracks();
});
$('worldTabs').addEventListener('click', e => {
  const b = e.target.closest('.wtab'); if (!b) return;
  tabWorld = b.dataset.world; sound.click(); refreshTracks();
  if (tabWorld !== 'community') { const d = TRACKS[TRACKS.findIndex(t => t.world === tabWorld)]; loadTrack(d, { cond: userCond(d) }); }
});
$('trackCards').addEventListener('click', e => {
  const lb = e.target.closest('[data-board]');
  if (lb) { sound.click(); online.openBoard(TRACKS[+lb.dataset.board], lb); return; }
  if (tabWorld === 'community') { online.galleryClick(e); return; }
  const b = e.target.closest('.tcard'); if (!b) return;
  const k = +b.dataset.track;
  if (!unlocked(k)) { toast(lockText(k).charAt(0) + lockText(k).slice(1).toLowerCase() + ' to unlock this track', true); return; }
  G.trackIdx = k; store.set('lastTrack', TRACKS[k].id); sound.click();
  startRace(TRACKS[k], 'campaign');
});
// ---- garage
const CLASS_TEXT = ['Good at everything and easy to drive. A great first car.',
                    'Sticks to the road through tight corners. Gives up a little top speed.',
                    'The fastest car on a long straight. Brake early: it slides wide in the bends.',
                    'Throws the tail out on the drift button and catches the slide easily.',
                    'Grips on ice and snow like no other car, and pulls hard out of slow corners.',
                    'Turns in the moment you steer and can change direction in the air.',
                    'Gets the biggest push from every boost pad.',
                    'Steers best in the air: line up landings after every jump.',
                    'The quickest car from a standstill and up ramps. Lower top speed.',
                    'Huge top speed and the strongest brakes. Slow to pick up speed.',
                    'Owner-only solo car. Quickest launch, highest top speed and shortest braking distance.'];
// Garage bars: each quality scored 1-10 against the other cars.
const CAR_QUALITIES = [['Top speed', c => c.MAXV], ['Acceleration', c => c.ENGINE], ['Grip', c => c.GRIP], ['Steering', c => c.YAW],
  ['Drift', c => c.DRIFTYAW * c.CATCH / c.DRIFTGRIP], ['Boost', c => c.BOOST ?? 48], ['Air control', c => c.AIR ?? 1.5],
  ['Ice grip', c => c.ICEGRIP], ['Brakes', c => c.BRAKE ?? 46]];
function carScores(cls) {
  return CAR_QUALITIES.map(([label, get]) => {
    const all = CARS_V6.slice(0, OWNER_CAR_STYLE).map(get), lo = Math.min(...all), hi = Math.max(...all);
    return [label, clamp(Math.round(1 + 9 * (get(cls) - lo) / Math.max(1e-9, hi - lo)), 1, 10)];
  });
}
const garageAccents = ['White','Black','Yellow','Red','Blue','Orange','Gold','Neon green','Pink'].concat(RushCollection.ofKind('accent').map(item => item.name));
let garageStyle = null, garagePage = 'body', garageItem = null;
let garageWalletReady = false, garageBusy = false, garageManualOrbit = false;
let garageFraming = null;
let garagePack = 'garage', crateItemId = null, crateWon = false, crateOwnedOnly = false;
const shopPart = (kind, index) => RushEconomy.catalog.find(item => item.kind === kind && item.index === index);
const packPart = (kind, index) => RushCollection.items.find(item => item.kind === kind && item.index === index);
const garageField = kind => kind === 'car' ? 'style' : kind;
const packFor = item => item.kind === 'car' ? 'body' : 'garage';
const crateSelection = () => RushCollection.items.find(item => item.id === crateItemId);
const partType = item => ({car:'Car', paint:item.rear ? 'Gradient' : 'Solid paint', wheel:'Wheels', accent:'Stripes', tag:'Nametag', tagColor:'Nametag color'})[item.kind];
const partEquipped = item => item.kind === 'tag' ? RushEconomy.tagId === item.id : item.kind === 'tagColor' ? RushEconomy.tagColorId === item.id : item.kind === 'car' ? soloBody() === item.index : carPrefs[garageField(item.kind)] === item.index;
const shopName = item => item.kind === 'tag' ? item.name + ' nametag' : item.name + ({ wheel: ' wheels', accent: ' stripes', tagColor: ' nametag color', car: '' }[item.kind] ??
  (PAINTS[item.index]?.rear ? ' gradient' : ' paint'));
const garageMessage = text => { $('garageFeedback').textContent = text; };
function equippedRaceLook(allowOwner = false) {
  return ['car','paint','accent','wheel','sticker'].map(kind => {
    if (allowOwner && kind === 'car' && soloBody() === OWNER_CAR_STYLE) return OWNER_CAR_STYLE;
    const index = carPrefs[garageField(kind)], item = packPart(kind, index);
    if (item && (!garageWalletReady || !RushEconomy.available || !RushEconomy.owns(item.id))) return 0;
    return index;
  });
}

function ownerCarAccessChanged() {
  if (!ownerCarAllowed() && typeof ownerRaceAccessLost === 'function') ownerRaceAccessLost();
  if (G.screen === 'garage') {
    if (garageStyle === OWNER_CAR_STYLE || garageStyle === carPrefs.style) garageStyle = soloBody();
    refreshGarage();
  } else if (usesMenuGrid(G.screen) && ownerCarSelected) {
    G.menuCarModel = carModelFor(...equippedRaceLook(true));
  }
}
function startGarage() {
  garageStyle = soloBody(); garagePage = 'body'; garageManualOrbit = false;
  globalThis.StudioUI?.refreshOwnerAccess();
  // Park beyond the start gantry so its pillars and the grandstand cannot
  // pass between the orbiting camera and the car, even on tall phones.
  if (G.world?.homeGrid) {
    const start = G.trk.start;
    const bay = G.trk.tiles.find(t => t.kind === 'straight' && t.type === 'road' && dot(sub(t.c, start.c), start.d) >= 2 * S);
    if (bay) placeCar(car, bay, 0);
  }
  G.cam.orbit = 0.82; garageFraming = null; garageMessage(''); refreshGarage();
  $('garageTitle').focus({ preventScroll: true });
}
// The shop: today's 4 items and this week's 3 premium items (or all 3 as a bundle). Offers change by date.
const shopOffers = () => { const o = RushEconomy.offers(); return o.daily.concat(o.weekly); };
const shopEntry = id => shopOffers().find(entry => entry.id === id) || null;
function timeLeft(ms) {
  const h = Math.floor(ms / 3600000), d = Math.floor(h / 24);
  return d >= 1 ? d + 'd ' + (h % 24) + 'h' : h >= 1 ? h + 'h ' + Math.floor(ms / 60000) % 60 + 'm' : Math.max(1, Math.ceil(ms / 60000)) + 'm';
}
function refreshGarageShop() {
  const o = RushEconomy.offers();
  if (!shopEntry(garageItem)) garageItem = o.daily[0]?.id;
  const item = shopEntry(garageItem);
  const owned = RushEconomy.owns(item.id), equipped = owned && partEquipped(item);
  const canBuy = garageWalletReady && RushEconomy.available && RushEconomy.balance >= item.price;
  const card = entry => {
    const has = RushEconomy.owns(entry.id);
    const state = has ? (partEquipped(entry) ? 'Equipped' : 'Owned') : entry.price + ' coins';
    const swatch = entry.kind === 'paint' ? ' style="background:' + paintSwatch(entry.index) + '"' :
      entry.kind === 'accent' || entry.kind === 'tagColor' ? ' style="background:' + entry.color + '"' :
      entry.kind === 'wheel' && entry.rim ? ' style="background:radial-gradient(circle, rgb(' + entry.hub.map(v => v * 255 | 0) + ') 32%, rgb(' + entry.rim.map(v => v * 255 | 0) + ') 34%)"' : '';
    return '<button data-garage-item="' + entry.id + '" aria-pressed="' + (item === entry) + '" class="rarity-' + (entry.rarity || 'common') + '"><i class="shop-mark ' + entry.kind +
      '" aria-hidden="true"' + swatch + '>' + (entry.kind === 'tag' ? 'ID' : '') + '</i><span>' + shopName(entry) + '</span><small>' + state + '</small></button>';
  };
  const bundle = RushEconomy.bundlePrice(), missing = o.weekly.filter(entry => !RushEconomy.owns(entry.id)).length;
  $('garageStock').innerHTML =
    '<div class="shop-head"><b>DAILY SHOP</b><span>New items in ' + timeLeft(o.dailyEndsIn) + '</span></div>' + o.daily.map(card).join('') +
    '<div class="shop-head weekly"><b>WEEKLY SHOP</b><span>Changes in ' + timeLeft(o.weeklyEndsIn) + '</span></div>' + o.weekly.map(card).join('') +
    (missing > 1 ? '<button class="shop-bundle" data-garage-bundle="1"' + (!garageWalletReady || !RushEconomy.available || RushEconomy.balance < bundle || garageBusy ? ' disabled' : '') +
      '>Buy all ' + missing + ' for ' + bundle + ' coins <small>Save 20%</small></button>' : '');
  $('garageSelected').textContent = shopName(item);
  const detail = item.kind === 'tag' || item.kind === 'tagColor' ? 'Shown next to your name on leaderboards' : 'On the preview car';
  $('garagePrice').textContent = !garageWalletReady ? 'Opening wallet…' : !RushEconomy.available ? 'Wallet unavailable in this browser.' :
    owned ? (equipped ? 'Equipped' : 'Owned') : canBuy ? detail + ' · ' + item.price + ' coins' :
    'Need ' + (item.price - RushEconomy.balance) + ' more coins. Earn coins by racing: Endless Rush, Knockout, the daily track and challenges.';
  const action = $('garageBuy');
  action.disabled = garageBusy || !garageWalletReady || !RushEconomy.available || (owned ? equipped && item.kind !== 'tag' : !canBuy);
  action.textContent = garageBusy ? 'Saving…' : !owned ? 'Buy for ' + item.price + ' coins' :
    equipped ? (item.kind === 'tag' ? 'Remove nametag' : 'Equipped') : 'Equip';
}

function refreshGarageIdentity() {
  const owned = RushEconomy.catalog.concat(RushCollection.items).filter(item => RushEconomy.owns(item.id));
  for (const [id,kind,value,label] of [['garageTag','tag',RushEconomy.tagId,'No nametag'], ['garageTagColor','tagColor',RushEconomy.tagColorId,'Default color']]) {
    const select = $(id);
    select.innerHTML = '<option value="">' + label + '</option>' + owned.filter(item => item.kind === kind)
      .map(item => '<option value="' + item.id + '">' + item.name + '</option>').join('');
    select.value = value || '';
    select.disabled = garageBusy || !garageWalletReady || !RushEconomy.available;
  }
}
function refreshGarageCrates() {
  const pack = RushCollection.packs.find(p => p.id === garagePack);
  const pool = RushCollection.items.filter(i => i.pack !== false && (!pack.kinds || pack.kinds.includes(i.kind)));
  const owned = pool.filter(i => RushEconomy.owns(i.id)).length;
  const item = crateSelection(), inspect = !!item;
  $('crateBrowse').classList.toggle('hidden', inspect);
  $('crateInspect').classList.toggle('hidden', !inspect);
  $('crateFooter').classList.toggle('hidden', garagePage !== 'crates' || inspect);
  if (inspect) {
    const have = RushEconomy.owns(item.id);
    const panel = $('crateInspect');
    panel.dataset.rarity = item.rarity;
    panel.classList.toggle('crate-won', crateWon);
    $('crateKicker').textContent = (crateWon ? 'Unlocked · ' : '') + item.rarity + ' · ' + partType(item);
    $('crateRevealName').textContent = item.name;
    $('crateDetail').textContent = item.kind === 'car' ? CLASS_TEXT[item.index] :
      have ? 'In your collection' : 'One possible reward in the ' + pack.name + '.';
    const equip = $('crateEquip');
    equip.classList.toggle('hidden', !have);
    equip.disabled = garageBusy || partEquipped(item);
    equip.textContent = partEquipped(item) ? 'Equipped' : 'Equip';
    $('crateContinue').textContent = 'Back to ' + pack.name;
    return;
  }
  $('crateSwitch').innerHTML = RushCollection.packs.map(p =>
    '<button data-pack="' + p.id + '" aria-pressed="' + (p.id === pack.id) + '"><i class="crate-box" aria-hidden="true"></i><span>' +
    p.name + '</span><small>' + p.price + ' coins</small></button>').join('');
  $('cratePool').textContent = pack.id === 'body' ? 'One new car per pack.' : 'One new paint, wheel set, stripe color, nametag or nametag color per pack.';
  $('crateCount').textContent = owned + ' of ' + pool.length + ' owned';
  $('crateOdds').innerHTML = RushEconomy.odds(pack.id).filter(row => pack.weights[row.rarity]).map(row =>
    '<span data-rarity="' + row.rarity + '">' + row.rarity + ' <b>' + Number(row.percent.toFixed(1)) + '%</b></span>').join('');
  $('crateOwned').setAttribute('aria-pressed', String(crateOwnedOnly));
  const entries = crateOwnedOnly ? pool.filter(i => RushEconomy.owns(i.id)) : pool;
  $('crateContents').innerHTML = entries.map(i =>
    '<button data-crate-item="' + i.id + '" data-rarity="' + i.rarity + '"><span>' + i.name + '</span><small>' +
    partType(i) + ' · ' + i.rarity + (RushEconomy.owns(i.id) ? ' · Owned' : '') + '</small></button>').join('') ||
    '<p>Nothing owned from this pack yet.</p>';
  const available = garageWalletReady && RushEconomy.available, complete = owned === pool.length;
  const short = Math.max(0, pack.price - RushEconomy.balance);
  $('crateFunds').textContent = !garageWalletReady ? 'Opening wallet…' : !available ? 'Wallet unavailable in this browser.' :
    complete ? 'You own every item in this pack.' : short ? 'Need ' + short + ' more coins. Earn coins in Endless Rush, Knockout, the daily track, medals and challenges.' : '';
  const open = $('garageOpenCrate');
  open.disabled = garageBusy || !available || complete || short > 0;
  open.textContent = garageBusy ? 'Opening…' : complete ? 'Collection complete' : 'Open one · ' + pack.price + ' coins';
}
function garagePaintChoices(gradients) {
  return PAINTS.map((paint, k) => {
    if (Boolean(paint.rear) !== gradients) return '';
    const locked = !isOpen('paint', k), equipped = !locked && carPrefs.paint === k, item = shopPart('paint', k);
    const state = equipped ? 'Equipped' : locked ? (item ? item.price + ' coins' : packPart('paint', k) ? 'Garage Pack' : 'Locked') : '';
    const label = paintName(k) + (gradients ? ' gradient' : ' paint') + (state ? ', ' + state : '');
    return '<button data-paint="' + k + '" aria-pressed="' + equipped + '" aria-label="' + label + '" title="' + label + '">' +
      '<i aria-hidden="true" style="background:' + paintSwatch(k) + '"></i><span>' + paintName(k) +
      (state ? '<small>' + state + '</small>' : '') + '</span></button>';
  }).join('');
}
function refreshGarage() {
  if (garageStyle === null || (garageStyle === OWNER_CAR_STYLE && !ownerCarAllowed())) garageStyle = soloBody();
  const focus = document.activeElement, st = garageStyle, cls = classFor(st), open = isOpen('car', st);
  $('garageBalance').textContent = garageWalletReady && RushEconomy.available ? RushEconomy.balance : '–';
  for (const b of $('garageTabs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.garagePage === garagePage));
  for (const [page, id] of [['body','garageBody'],['livery','garageLivery'],['shop','garageShop'],['crates','garageCrates']]) $(id).classList.toggle('hidden', page !== garagePage);
  $('garagePurchase').classList.toggle('hidden', garagePage !== 'shop');
  $('crateFooter').classList.toggle('hidden', garagePage !== 'crates' || !!crateItemId);
  $('styleName').textContent = CAR_STYLES[st];
  $('garageBodyState').textContent = open ? 'Equipped' : 'Locked';
  const visible = ownerCarAllowed() ? CAR_STYLES : CAR_STYLES.slice(0, OWNER_CAR_STYLE);
  $('garageLineup').innerHTML = visible.map((name, k) => {
    const locked = !isOpen('car', k);
    const sprite = k === OWNER_CAR_STYLE ? 'class="owner-car"' : 'style="--car-position:' + (100 * k / (OWNER_CAR_STYLE - 1)) + '%"';
    return '<button data-car-style="' + k + '" ' + sprite + ' aria-pressed="' + (k === st) + '" aria-label="' + name +
      (locked ? ', locked' : ', ' + classFor(k).name) + '">' + name +
      (locked ? '<small>Locked</small>' : '') + '</button>';
  }).join('');
  $('className').textContent = cls.name + (cls.special ? ' · BEST AT: ' + cls.special.toUpperCase() : '');
  const packBody = packPart('car', st);
  $('classText').textContent = open || packBody ? CLASS_TEXT[st] : needText(rewardFor('car', st)) + ' to unlock this car.';
  $('garageBodyPack').classList.toggle('hidden', open || !packBody);
  $('classStats').innerHTML = carScores(cls).map(([label, score]) =>
    '<div class="cst" aria-label="' + label + ' ' + score + ' of 10"><span>' + label + '</span><b><i style="width:' + score * 10 + '%"' +
    (score >= 9 ? ' class="top"' : '') + '></i></b><em>' + score + '</em></div>').join('');
  $('rewardCount').textContent = REWARDS.filter(r => rewardProgress(r) >= r.n).length + ' / ' + REWARDS.length + ' challenge & medal rewards';

  const swatches = (kind, list, names, color) => list.map((entry, k) => {
    const locked = !isOpen(kind, k), active = !locked && carPrefs[kind] === k;
    const label = names[k] + (active ? ', equipped' : locked ? (packPart(kind, k) ? ', Garage Pack' : ', locked') : '');
    return '<button class="sw' + (active ? ' on' : '') + (locked ? ' lock' : '') + '" data-' + kind + '="' + k +
      '" aria-label="' + label + '" title="' + label + '" aria-pressed="' + active + '" style="background:' + color(entry) + '"></button>';
  }).join('');
  $('gradients').innerHTML = garagePaintChoices(true);
  $('paints').innerHTML = garagePaintChoices(false);
  $('accents').innerHTML = swatches('accent', ACCENTS, garageAccents, c => c);
  $('wheels').innerHTML = swatches('wheel', WHEELS, WHEELS.map(w => w.name), w => 'radial-gradient(circle, rgb(' + w.hub.map(v => v * 255 | 0) +
    ') 28%, rgb(' + w.rim.map(v => v * 255 | 0) + ') 30%, rgb(' + w.rim.map(v => v * 255 | 0) + ') 62%, #17181c 64%)');
  $('stickers').innerHTML = STICKERS.map((s,k) => '<button class="seg' + (k === carPrefs.sticker ? ' on' : '') +
    (isOpen('sticker', k) ? '' : ' lock') + '" data-sticker="' + k + '" aria-pressed="' + (k === carPrefs.sticker) + '">' +
    (isOpen('sticker', k) ? '' : '<i class="ic ic-lock"></i>') + s + '</button>').join('');
  refreshGarageShop();
  if (garagePage === 'livery') refreshGarageIdentity();
  if (garagePage === 'crates') refreshGarageCrates();
  const preview = garagePage === 'shop' ? shopEntry(garageItem) : garagePage === 'crates' ? crateSelection() : null;
  G.carModel = carModelFor(preview?.kind === 'car' ? preview.index : st, preview?.kind === 'paint' ? preview.index : carPrefs.paint, preview?.kind === 'accent' ? preview.index : carPrefs.accent,
    preview?.kind === 'wheel' ? preview.index : carPrefs.wheel, carPrefs.sticker);
  const color = RushCollection.colorFor(preview?.kind === 'tagColor' ? preview.id : RushEconomy.tagColorId);
  const tag = (preview?.kind === 'tag' ? preview.name : RushEconomy.tagName) || (color ? getRacingName() || 'Driver' : '');
  $('garagePreviewTag').textContent = tag;
  $('garagePreviewTag').style.color = color;
  $('garagePreviewTag').style.borderLeftColor = color;
  $('garagePreviewTag').classList.toggle('hidden', !tag);
  // Stock buttons and swatches were rebuilt; keep keyboard focus on the same choice.
  const key = focus?.dataset && ['paint','accent','wheel','sticker','garageItem','carStyle','pack','crateItem'].find(k => focus.dataset[k] != null);
  if (key) {
    const attr = {garageItem:'garage-item', carStyle:'car-style', crateItem:'crate-item'}[key] || key;
    $('garage').querySelector('[data-' + attr + '="' + focus.dataset[key] + '"]')?.focus({ preventScroll:true });
  }
}
function garageSetPage(page) {
  garagePage = page; garageMessage(''); refreshGarage();
  $('garage').querySelector('.garage-scroll').scrollTop = 0;
  $('garageBench').scrollTop = 0;
}
$('garage').addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || (e.target.tagName === 'SUMMARY' && ['Enter','Space'].includes(e.code))) {
    e.stopPropagation();
  }
});
function changeCar(fn) { fn(); store.set('car', carPrefs); applyCar(); refreshGarage(); sound.click(); }
function selectBody(style) {
  ownerCarSelected = style === OWNER_CAR_STYLE;
  if (ownerCarSelected) store.set('ownerCar', true);
  else {
    store.del('ownerCar');
    carPrefs.style = style;
    store.set('car', carPrefs);
  }
}
function chooseStyle(style) {
  if (!Number.isInteger(style) || style < 0 || style >= CAR_STYLES.length || (style === OWNER_CAR_STYLE && !ownerCarAllowed())) return;
  garageStyle = style; sound.click(); garageMessage('');
  if (isOpen('car', garageStyle)) { selectBody(garageStyle); applyCar(); }
  refreshGarage();
}
function stepStyle(dir) {
  const count = ownerCarAllowed() ? CAR_STYLES.length : OWNER_CAR_STYLE;
  chooseStyle((garageStyle + dir + count) % count);
}
function showCrateItem(packId, item = null, won = false) {
  garagePack = packId; crateItemId = item?.id || null; crateWon = won;
  garageSetPage('crates');
  if (item) $('crateRevealName').focus({preventScroll:true});
  else $('crateSwitch').querySelector('[data-pack="' + packId + '"]').focus({preventScroll:true});
}
$('garageBodyPack').addEventListener('click', () => showCrateItem('body'));
$('crateSwitch').addEventListener('click', e => {
  const button = e.target.closest('[data-pack]');
  if (button && !garageBusy) showCrateItem(button.dataset.pack);
});
$('crateContents').addEventListener('click', e => {
  const button = e.target.closest('[data-crate-item]');
  if (button && !garageBusy) showCrateItem(garagePack, RushCollection.items.find(i => i.id === button.dataset.crateItem));
});
$('crateOwned').addEventListener('click', () => { crateOwnedOnly = !crateOwnedOnly; refreshGarage(); });
$('crateContinue').addEventListener('click', () => showCrateItem(garagePack));
$('garageOpenCrate').addEventListener('click', async () => {
  if (garageBusy || crateItemId || $('garageOpenCrate').disabled) return;
  const pack = garagePack;
  garageBusy = true; garageMessage(''); refreshGarage();
  try {
    const result = await RushEconomy.openPack(pack);
    if (result.ok) {
      garagePack = pack; crateItemId = result.item.id; crateWon = true;
      if (G.screen === 'garage' && garagePage === 'crates') {
        $('garage').querySelector('.garage-scroll').scrollTop = 0; $('garageBench').scrollTop = 0;
      }
    } else if (G.screen === 'garage' && garagePage === 'crates') {
      garageMessage(result.reason === 'funds' ? 'Insufficient coins.' : result.reason === 'empty' ? 'Collection complete.' : 'Could not open this pack.');
    }
  } catch (_) { garageMessage('Could not open this pack.'); }
  finally {
    garageBusy = false;
    if (G.screen === 'garage') {
      refreshGarage();
      if (garagePage === 'crates' && crateWon) $('crateRevealName').focus({preventScroll:true});
    }
  }
});
async function equipGarageIdentity(kind, id) {
  return kind === 'tag' ? RushEconomy.equipTag(id) : RushEconomy.equipTagColor(id);
}
async function equipCollectionItem(item) {
  if (garageBusy || !RushEconomy.owns(item.id)) return;
  garageBusy = true; garageMessage(''); refreshGarage();
  try {
    if (item.kind === 'tag' || item.kind === 'tagColor') {
      const result = await equipGarageIdentity(item.kind, item.id);
      if (!result.ok) { garageMessage('Could not equip this item.'); return; }
    } else {
      if (item.kind === 'car') { selectBody(item.index); garageStyle = item.index; }
      else carPrefs[garageField(item.kind)] = item.index;
      store.set('car', carPrefs); applyCar();
    }
    garageMessage(item.name + ' equipped.');
  } finally { garageBusy = false; if (G.screen === 'garage') refreshGarage(); }
}
$('crateEquip').addEventListener('click', () => { const item = crateSelection(); if (item) equipCollectionItem(item); });
for (const [id,kind] of [['garageTag','tag'], ['garageTagColor','tagColor']]) {
  $(id).addEventListener('change', async () => {
    if (garageBusy || !garageWalletReady) return;
    const value = $(id).value || null;
    garageBusy = true;
    try {
      const result = await equipGarageIdentity(kind, value);
      garageMessage(result.ok ? (kind === 'tag' ? 'Nametag updated.' : 'Nametag color updated.') : 'Could not save this change.');
    } finally { garageBusy = false; if (G.screen === 'garage') refreshGarage(); }
  });
}
$('garageLineup').addEventListener('click', e => {
  const button = e.target.closest('[data-car-style]');
  if (button) chooseStyle(Number(button.dataset.carStyle));
});
$('stylePrev').addEventListener('click', () => stepStyle(-1));
$('styleNext').addEventListener('click', () => stepStyle(1));
function pick(kind, key, e) {
  const b = e.target.closest('[data-' + kind + ']'); if (!b) return;
  const k = +b.dataset[kind];
  if (!isOpen(kind, k)) {
    const part = shopPart(kind, k) || packPart(kind, k), offer = part && shopEntry(part.id);
    if (offer) { garageItem = offer.id; garageSetPage('shop'); $('garageStock').querySelector('[data-garage-item="' + offer.id + '"]').focus(); }
    else if (part && part.kind !== 'car' && (shopPart(kind, k) || part.pack === false)) garageMessage(shopName(part) + ' is sold in the shop. It is not in today\u2019s shop: check back tomorrow.');
    else if (part) showCrateItem(packFor(part), part);
    else { const r = rewardFor(kind, k); garageMessage(needText(r)); }
    return;
  }
  garageMessage(''); changeCar(() => { carPrefs[key] = k; });
}
$('paints').addEventListener('click', e => pick('paint', 'paint', e));
$('gradients').addEventListener('click', e => pick('paint', 'paint', e));
$('accents').addEventListener('click', e => pick('accent', 'accent', e));
$('wheels').addEventListener('click', e => pick('wheel', 'wheel', e));
$('stickers').addEventListener('click', e => pick('sticker', 'sticker', e));
$('garageTabs').addEventListener('click', e => { const b = e.target.closest('[data-garage-page]'); if (b) garageSetPage(b.dataset.garagePage); });
$('garageStock').addEventListener('click', async e => {
  const bundle = e.target.closest('[data-garage-bundle]');
  if (bundle && !bundle.disabled && !garageBusy) {
    garageBusy = true; refreshGarage();
    let message = 'Could not save this change.';
    try {
      const result = await RushEconomy.purchaseBundle();
      if (result.ok) message = result.reason === 'owned' ? 'You already own this week\u2019s items.' : 'Bundle bought: ' + result.items.map(shopName).join(', ') + '.';
      else if (result.reason === 'funds') message = 'Insufficient coins.';
    } finally { garageBusy = false; if (G.screen === 'garage') { refreshGarage(); garageMessage(message); } }
    return;
  }
  const b = e.target.closest('[data-garage-item]'); if (!b) return;
  garageItem = b.dataset.garageItem; garageMessage(''); refreshGarage(); sound.click();
});
$('garageBuy').addEventListener('click', async () => {
  if (garageBusy || $('garageBuy').disabled) return;
  const item = shopEntry(garageItem);
  if (!item) return;
  const owned = RushEconomy.owns(item.id);
  const remove = owned && item.kind === 'tag' && partEquipped(item);
  if (owned && item.kind !== 'tag') { equipCollectionItem(item); return; }
  garageBusy = true; refreshGarage();
  let message;
  try {
    if (!owned || item.kind === 'tag') {
      const result = owned ? await RushEconomy.equipTag(remove ? null : item.id) : await RushEconomy.purchase(item.id);
      message = result.ok ? !owned ? shopName(item) + ' is now owned.' : remove ? 'Nametag removed.' : item.name + ' equipped.' :
        result.reason === 'funds' ? 'Insufficient coins.' : 'Could not save this change.';
    } else {
      carPrefs[item.kind] = item.index; store.set('car', carPrefs); applyCar();
      message = shopName(item) + ' equipped.';
    }
  } catch (_) {
    message = 'Could not save this change.';
  } finally {
    garageBusy = false;
    if (G.screen === 'garage') { refreshGarage(); if (garagePage === 'shop' && garageItem === item.id) garageMessage(message || 'Could not save this change.'); }
  }
});
for (const [id, dir] of [['garageOrbitLeft',-1],['garageOrbitRight',1]]) {
  $(id).addEventListener('click', () => { garageManualOrbit = true; G.cam.orbit += dir * Math.PI / 4; });
}
function garageFrame() {
  if (garageFraming?.width === innerWidth && garageFraming.height === innerHeight) return garageFraming;
  const aspect = innerWidth / Math.max(1, innerHeight), portrait = aspect <= 1 || (innerWidth <= 540 && aspect <= 1.2);
  const bench = $('garageBench').getBoundingClientRect();
  const start = portrait ? 0 : bench.right;
  const distance = portrait ? clamp(8.5 / aspect, 10, 24) : clamp(8.6 * innerHeight / Math.max(1, innerWidth - start), 8.5, 26);
  garageFraming = { width: innerWidth, height: innerHeight, aspect, portrait, distance, shiftX: start / innerWidth };
  return garageFraming;
}
RushEconomy.ready.then(async available => {
  // Mantis, Kestrel and Typhoon moved into the Body Pack: players who already drove one keep it.
  if (!stats.packCarsKept && RushEconomy.available) {
    const kept = [[4, 'car-mantis'], [5, 'car-kestrel'], [6, 'car-typhoon']].filter(([i]) => stats.cars[i] || carPrefs.style === i).map(([, id]) => id);
    const result = kept.length ? await RushEconomy.grant(kept) : { ok: true };
    if (result.ok) { stats.packCarsKept = true; saveStats(); }
  }
  garageWalletReady = true;
  if (available) {
    const invalid = RushEconomy.catalog.concat(RushCollection.items).filter(item =>
      ['car','paint','wheel','accent'].includes(item.kind) && carPrefs[garageField(item.kind)] === item.index && !RushEconomy.owns(item.id));
    if (invalid.length) {
      for (const item of invalid) carPrefs[garageField(item.kind)] = 0;
      store.set('car', carPrefs);
    }
    if (usesMenuGrid(G.screen) && (invalid.length || store.get('car', null) || ownerCarSelected)) G.menuCarModel = carModelFor(...equippedRaceLook(true));
  }
  if (G.screen === 'garage') refreshGarage();
});
RushEconomy.subscribe(() => { if (G.screen === 'garage') refreshGarage(); });
// ---- settings
const SETTING_OPTS = {
  quality: [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH']],
  camera: [[0, 'FAR'], [1, 'NEAR'], [2, 'BUMPER']],
  ghost: [[true, 'ON'], [false, 'OFF']],
  units: [['kmh', 'KM/H'], ['mph', 'MPH']],
  touchSteer: [['buttons', 'BUTTONS'], ['slider', 'SLIDER']],
  autoGas: [[false, 'OFF'], [true, 'ON']],
};
function refreshSettings() {
  for (const [k, opts] of Object.entries(SETTING_OPTS)) {
    const list = k === 'quality' ? [['auto', 'AUTO']].concat(opts) : opts, cur = k === 'quality' && settings.autoQuality ? 'auto' : settings[k];
    $('set_' + k).innerHTML = list.map(([v, label]) => '<button class="seg' + (cur === v ? ' on' : '') + '" data-k="' + k + '" data-v="' + JSON.stringify(v).replace(/"/g, '&quot;') + '">' + label + '</button>').join('');
  }
  document.querySelectorAll('.touchonly').forEach(el => el.classList.toggle('hidden', !isTouch));
  $('qualityNote').textContent = settings.autoQuality ? 'Auto picks the best graphics your device can run smoothly (now: ' + settings.quality.toUpperCase() + ').' : '';
  $('set_volume').value = Math.round(settings.volume * 100);
  $('set_music').value = Math.round(settings.music * 100);
  $('padStatus').textContent = pad.connected ? 'Controller connected: ' + pad.name : 'No controller found. Plug one in and press any button.';
}
let settingsBack = null;
function nameFeedback(message, invalid = false) {
  $('setName').ariaInvalid = String(invalid);
  const status = $('nameStatus');
  status.dataset.error = String(invalid);
  status.textContent = message;
}
function openSettings(back) {
  settingsBack = back;
  $('setName').value = getRacingName();
  nameFeedback('');
  refreshSettings();
  showOverlay('settings');
  $('settings').scrollTop = 0;
  $('settingsTitle').focus({ preventScroll: true });
}
function saveSettingsName() {
  const input = $('setName');
  if (blockedRacingName(input.value)) {
    nameFeedback('That name is not allowed. Please choose another one.', true);
    input.focus();
    return;
  }
  const name = setRacingName(input.value);
  if (!name) {
    nameFeedback('Enter at least one visible character.', true);
    input.focus();
    return;
  }
  input.value = name;
  nameFeedback('Username saved as ' + name + '.');
  $('saveName').focus({ preventScroll: true });
}
$('saveName').addEventListener('click', saveSettingsName);
$('setName').addEventListener('input', () => nameFeedback(''));
$('settings').addEventListener('keydown', e => {
  if (e.target === $('setName') && e.key === 'Enter') {
    if (e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!e.repeat) saveSettingsName();
  } else if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('button')) {
    e.stopPropagation();  // Keep the browser's normal button activation inside Settings.
  } else if (e.key === 'Tab') {
    if (e.shiftKey && (e.target === $('setName') || e.target === $('settingsTitle'))) {
      e.preventDefault(); $('settingsDone').focus();
    } else if (!e.shiftKey && e.target === $('settingsDone')) {
      e.preventDefault(); $('setName').focus();
    }
  }
});
$('settings').addEventListener('click', e => {
  const b = e.target.closest('.seg'); if (!b) return;
  const k = b.dataset.k, v = JSON.parse(b.dataset.v);
  if (k === 'quality') { if (v === 'auto') settings.autoQuality = true; else { settings.autoQuality = false; settings.quality = v; } setQuality(settings.quality); }
  else settings[k] = v;
  store.set('settings', settings);
  if (k === 'touchSteer' || k === 'autoGas') applyTouchLayout();
  sound.click(); refreshSettings();
});
$('set_volume').addEventListener('input', e => { settings.volume = e.target.value / 100; sound.volume(settings.volume); store.set('settings', settings); });
$('set_music').addEventListener('input', e => { settings.music = e.target.value / 100; music.volume(settings.music); store.set('settings', settings); });
// Settings → Privacy → Delete my online data: a second press confirms.
$('forgetBtn').addEventListener('click', async () => {
  const button = $('forgetBtn'), status = $('forgetStatus');
  if (!button.classList.contains('confirm')) {
    button.classList.add('confirm'); button.textContent = 'PRESS AGAIN TO DELETE';
    status.textContent = 'This removes your name, times, ghosts, tracks and likes from the online leaderboards. It cannot be undone. Your progress on this device stays.';
    return;
  }
  button.disabled = true; status.textContent = 'Deleting…';
  try {
    const result = await online.forgetMe();
    status.textContent = 'Done. Your online data was deleted (' + result.removed + ' entries). New times will start a fresh entry.';
  } catch (e) { status.textContent = e?.message || 'Could not delete right now. Try again later.'; }
  button.disabled = false; button.classList.remove('confirm'); button.textContent = 'DELETE MY ONLINE DATA';
});
$('settingsDone').addEventListener('click', () => {
  if (settingsBack === 'pause') showOverlay('pause'); else hideOverlay();
  const selector = settingsBack === 'pause' ? '[data-act="pset"]' : '[data-act="settings"]';
  document.querySelector(selector)?.focus({ preventScroll: true });
});

// ---- buttons with data-act
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  sound.init(); sound.resume(); sound.click();
  act(b.dataset.act, b);
});
const draftActions = new Set(['undo','redo','editorAppend','clear','view','copy','load','publish','codeLoad','testHere','test','studioManage']);
function act(a, el) {
  if (draftActions.has(a) && (!editingDraft() || (a === 'codeLoad' ? G.overlay !== 'codeBox' : !!G.overlay))) return;
  switch (a) {
    case 'quickRace':
      if (menuCourse() === SHOWCASE) startRace(SHOWCASE, 'showcase');
      else { G.trackIdx = 0; tabWorld = TRACKS[0].world; startRace(TRACKS[0], 'campaign'); }
      break;
    case 'play': showScreen('modes'); $('modesTitle').focus({ preventScroll: true }); break;
    case 'ranked': rankedUI.enter(); break;
    case 'training': hideOverlay(); startRace(TRAINING, 'tutorial'); break;
    case 'fullscreen': goFullscreen(); break;
    case 'rotateOk': document.body.classList.add('rotateok'); break;
    case 'campaign': if (tabWorld === 'community') tabWorld = TRACKS[G.trackIdx].world; showScreen('tracks'); break;
    case 'community':
      tabWorld = 'community'; showScreen('tracks'); online.connect(true); online.loadTracks(); break;
    case 'retryOnline': online.connect(true); break;
    case 'daily': showScreen('daily'); break;
    case 'dailyGo': startRace(G.dailyDef || dailyDef(), 'daily'); break;
    case 'dailyBoard': online.openBoard(G.dailyDef || dailyDef(), el); break;
    case 'share': { const def = G.def && G.def.daily ? G.def : (G.dailyDef || dailyDef()); const t = shareText(def); if (t) copyText(t, 'Result copied. Paste it to your friends!'); else toast('Finish the daily track first', true); break; }
    case 'challenges': showScreen('challenges'); break;
    case 'garage': showScreen('garage'); break;
    case 'editor': openDraft('editor'); break;
    case 'ownerSignIn': globalThis.StudioUI?.enter(); break;
    case 'studioManage': globalThis.StudioUI?.manage(); break;
    case 'studioBack': globalThis.StudioUI?.back(); break;
    case 'studioRetryTracks': online.loadTracks(true); break;
    case 'ghostHub': openGhostHub(); break;
    case 'ghostBack': closeGhostHub(); break;
    case 'showcaseRace': startRace(SHOWCASE, 'showcase'); break;
    case 'showcaseEdit': openDraft('editor.showcase', SHOWCASE); break;
    case 'ghostImport': openGhostInput($('ghostImport').value); break;
    case 'ghostGo': acceptGhost(); break;
    case 'shareGhost': shareFinishedRun(); break;
    case 'ghostMake': makeGhostInvite(); break;
    case 'ghostCopy': copyGhostInvite(); break;
    case 'ghostPortable': usePortableGhostCode(); break;
    case 'settings': openSettings(null); break;
    case 'back': backToMenu(); break;
    case 'resume': resume(); break;
    case 'restart': restart(); break;
    case 'pset': openSettings('pause'); break;
    case 'quit': quitRace(); break;
    case 'retry': restart(); break;
    case 'replay': if (G.mode !== 'endless') startReplay('finish'); break;
    case 'endless': startEndless(); break;
    case 'knockout': Knockout.start(); break;
    case 'endlessBoard': online.openEndlessBoard(dayString(), el); break;
    case 'next':
      if (G.mode === 'knockout') { Knockout.start(); break; }
      if (G.mode === 'tutorial') { G.trackIdx = 0; tabWorld = 'valley'; startRace(TRACKS[0], 'campaign'); break; }
      G.trackIdx++; store.set('lastTrack', TRACKS[G.trackIdx].id); startRace(TRACKS[G.trackIdx], 'campaign'); break;
    case 'undo': editorUndo(); break;
    case 'redo': editorRedo(); break;
    case 'editorAppend': selectPiece(null); break;
    case 'clear': editorClear(); break;
    case 'view': G.editor.all = !G.editor.all; $('viewBtn').classList.toggle('on', G.editor.all); break;
    case 'copy': copyText(G.editor.toks.join(' '), 'Track code copied. Share it with a friend!'); break;
    case 'load': $('codeTitle').textContent = 'TRACK CODE'; $('codeLoadBtn').classList.remove('hidden'); $('codeText').value = G.editor.toks.join(' '); $('codeErr').textContent = ''; showOverlay('codeBox'); $('codeText').focus(); break;
    case 'publish': online.publishTrack(); break;
    case 'codeLoad': loadCode(); break;
    case 'codeClose': hideOverlay(); break;
    case 'photoClose': hideOverlay(); break;
    case 'testHere': testDrive(true); break;
    case 'test': testDrive(); break;
    case 'rpPlay': rpToggle(); break;
    case 'rpRestart': if (G.replay) { seekReplay(0); G.replay.playing = true; refreshReplayButtons(); } break;
    case 'rpSpeed': if (G.replay) { G.replay.speed = G.replay.speed === 1 ? 0.5 : G.replay.speed === 0.5 ? 0.25 : 1; refreshReplayButtons(); } break;
    case 'rpHide': $('replay').classList.add('hideui'); break;
    case 'rpExit': exitReplay(); break;
    case 'boardClose': closeBoardOverlay(); break;
  }
}
function closeBoardOverlay() {
  const board = $('board').querySelector('.leaderboard-panel') && online._O.board;
  hideOverlay();
  if (!board) return;
  if (board.endless && G.screen === 'race' && G.race.state === 'finished') { showOverlay('finish'); return; }
  let trigger = board.trigger;
  if (G.screen === 'daily') trigger = $('dBoardBtn');
  else if (G.screen === 'tracks') {
    // The gallery and campaign cards can be redrawn while the board is open.
    const galleryKey = trigger?.closest?.('[data-g]')?.dataset.g;
    if (galleryKey) {
      const card = Array.from($('trackCards').querySelectorAll('[data-g]')).find(c => c.dataset.g === galleryKey);
      trigger = card?.querySelector('[data-gact="board"]');
    } else trigger = $('trackCards').querySelector('[data-board="' + TRACKS.indexOf(board.def) + '"]');
    trigger ||= $('tracks').querySelector('.back');
  }
  trigger?.focus({ preventScroll: true });
}
function backToMenu() {
  const from = G.screen;
  if (from === 'studio') { globalThis.StudioUI?.back(); return; }
  if (from === 'ranked') { rankedUI.back(); return; }
  if (from === 'garage') { garageStyle = null; applyCar(); }
  if (from === 'party' && typeof online !== 'undefined') online.leaveParty();
  if (from === 'tracks' || from === 'daily' || from === 'party') {   // race types live under PLAY
    showScreen('modes'); return;
  }
  showScreen('menu');
  const menuAction = { modes: 'play', garage: 'garage', editor: 'editor', challenges: 'challenges' }[from];
  if (menuAction) $('menu').querySelector('[data-act="' + menuAction + '"]').focus({ preventScroll: true });
}
function goFullscreen() {
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  const fail = () => toast('Full screen is not available here', true);
  if (!req) { fail(); return; }
  try {
    const pr = req.call(el);
    if (pr && pr.then) pr.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* not supported */ } }, fail);
  } catch (e) { fail(); }
}
function buzz(ms) { if (activeInput === 'touch' && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* not allowed */ } } }
const modeChooser = $('modes');
function previewModeEntry(event) {
  const row = event.target.closest('.mode-entry');
  if (!G.overlay && row?.dataset.previewKey && !row.classList.contains('hidden') && modeChooser.dataset.preview !== row.dataset.previewKey) {
    modeChooser.dataset.preview = row.dataset.previewKey;
  }
}
modeChooser.addEventListener('focusin', previewModeEntry);
modeChooser.addEventListener('pointerover', event => {
  if (event.pointerType === 'mouse' || (event.pointerType === 'pen' && event.buttons === 0)) previewModeEntry(event);
});
function visibleModeEntries() {
  return Array.from(modeChooser.querySelectorAll('.mode-entry')).filter(row => !row.disabled && !row.classList.contains('hidden'));
}
function moveModePreview(direction) {
  const rows = visibleModeEntries();
  if (!rows.length) return;
  const index = rows.findIndex(row => row.dataset.previewKey === modeChooser.dataset.preview);
  const row = rows[(Math.max(index, 0) + direction + rows.length) % rows.length];
  modeChooser.dataset.preview = row.dataset.previewKey;
  row.focus();
}
function activateModePreview() {
  const rows = visibleModeEntries();
  const row = rows.find(row => row.dataset.previewKey === modeChooser.dataset.preview) || rows[0];
  row?.click();
}
// Ranked and community tracks need the game's server (the Netlify relay in netlify/functions).
// Some hosts serve only the files, such as Netlify drag-and-drop or a game portal. Check once at start:
// if the server is missing, hide those two modes instead of showing a screen that can never connect.
// Only the game's own sites have the relay; anywhere else (a game portal, a file) it is missing without asking.
const relayHost = /^(track--rush\.vercel\.app|track-rush[\w-]*\.vercel\.app|localhost|127\.0\.0\.1)$/.test(location.hostname);
const gameServer = { state: relayHost && location.protocol !== 'file:' ? 'unknown' : 'missing' };
if (gameServer.state === 'unknown') (async () => {
  try {
    const r = await fetch(new URL('api/ranked/v1/state', location.href).pathname,
      { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    gameServer.state = /^application\/json/i.test(r.headers.get('content-type') || '') ? 'present' : 'missing';
  } catch (e) { /* offline or slow: keep the modes, they show their own message */ }
  if (G.screen === 'modes') refreshModes();
})();
function refreshModes() {
  const noServer = gameServer.state === 'missing';
  $('mRankedCard').classList.toggle('hidden', noServer);
  if (noServer && modeChooser.dataset.preview === 'ranked') modeChooser.dataset.preview = 'campaign';
  let medals = 0; TRACKS.forEach(t => { if (bestMedal(t) >= 0) medals++; });
  $('mCampaign').textContent = medals + '/' + TRACKS.length + ' TRACKS WITH A MEDAL';
  const endlessDay = Endless.bestToday, endlessEver = Endless.bestEver;
  $('endlessBest').textContent = endlessDay ? 'BEST TODAY ' + Endless.distanceText(endlessDay) + (endlessEver > endlessDay ? ' · ALL-TIME ' + Endless.distanceText(endlessEver) : '')
    : endlessEver ? 'ALL-TIME BEST ' + Endless.distanceText(endlessEver) : '';
  const tb = bestFor(TRAINING);
  $('mTraining').innerHTML = stats.tutorialDone ? 'DONE<i class="ic ic-check after"></i>' + (tb ? ' · BEST ' + fmt(tb.steps * DT) : '') : 'START HERE IF YOU ARE NEW';
  try {
    const d = dailyDef(), b = bestFor(d), m = b ? medalIndex(d, b.steps * DT) : -1;
    $('mDailyCard').dataset.world = d.world;
    modeChooser.dataset.world = d.world;
    $('previewDailyName').textContent = THEMES[d.world].name.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
    $('previewDailyCourse').textContent = d.name;
    $('mDailyBest').textContent = b ? ' · BEST ' + fmt(b.steps * DT) + (m >= 0 ? ' ' + MEDAL_EMOJI[m] : '') : '';
    $('mDaily').hidden = false;
  } catch (e) {
    delete modeChooser.dataset.world;
    delete $('mDailyCard').dataset.world;
    $('previewDailyName').textContent = '';
    $('previewDailyCourse').textContent = 'Daily Track';
    $('mDailyBest').textContent = '';
    $('mDaily').hidden = true;
  }
  const status = online.galleryStatus;
  if (status === 'live') {
    const count = online.galleryCount();
    $('mCommunity').textContent = count + ' TRACK' + (count === 1 ? '' : 'S') + ' TO PLAY';
  } else {
    $('mCommunity').textContent = { idle: 'STAFF PICKS AND PLAYER TRACKS', loading: 'CONNECTING…', cached: 'CACHED TRACKS',
      offline: 'OFFLINE', slow: 'SERVER IS SLOW', error: 'STAFF PICKS' }[status] || 'STAFF PICKS AND PLAYER TRACKS';
  }
}
function showcaseExitLabel() {
  return { menu: 'MENU', modes: 'ALL RACES', ghostHub: 'GHOST HUB', tracks: 'TRACKS' }[G.showcaseBack];
}
function pause() {
  if (G.mode === 'ranked') { rankedUI.confirmLeave(); return; }
  if (G.race.state === 'running' || G.race.state === 'countdown' || G.race.state === 'ready') {
    if (G.mode === 'party') { quitRace(); return; }   // party races keep going for the others
    G.race.paused = true;
    $('pauseQuit').firstElementChild.textContent = G.mode === 'test' ? 'BACK TO EDITOR' : G.mode === 'showcase' ? 'BACK TO ' + showcaseExitLabel() : ['daily', 'tutorial', 'challenge'].includes(G.mode) ? 'QUIT TO MENU' : 'QUIT TO TRACKS';
    // the track and your best time on it, so a pause shows what you are chasing
    const def = G.def, timed = def && def.name && !['endless', 'knockout', 'tutorial', 'test'].includes(G.mode);
    const best = timed ? bestFor(def) : null, m = best ? medalIndex(def, best.steps * DT) : -1;
    $('pauseInfo').innerHTML = timed ? escHTML(def.name.toUpperCase()) + (best ? (m >= 0 ? medalDot(m, 13) : ' · ') + 'BEST<b>' + fmt(best.steps * DT) + '</b>' : '') : '';
    showOverlay('pause');
  }
}
function resume() { G.race.paused = false; hideOverlay(); }
function quitRace() {
  if (G.mode === 'ranked') { rankedUI.confirmLeave(); return; }
  G.race.paused = false;
  if (G.mode === 'showcase') {
    if (G.showcaseBack === 'ghostHub') { showScreen('modes'); openGhostHub(); }
    else showScreen(G.showcaseBack);
    return;
  }
  if (G.challenge) {
    G.challenge = null;
    G.mode = 'campaign';
    applyCar();
    showScreen('modes');
    return;
  }
  if (G.mode === 'test') { enterEditor(); return; }
  if (G.mode === 'endless') { Endless.clear(); G.mode = 'campaign'; showScreen('modes'); return; }
  if (G.mode === 'knockout') { Knockout.clear(); G.mode = 'campaign'; showScreen('modes'); return; }
  if (G.mode === 'daily') { showScreen('daily'); return; }
  if (G.mode === 'tutorial') { showScreen('modes'); return; }
  if (G.mode === 'party') { online.backToParty(); return; }
  if (G.mode === 'gallery' || G.mode === 'import') { tabWorld = 'community'; showScreen('tracks'); return; }
  tabWorld = G.def.world; loadTrack(G.def, { cond: userCond(G.def) }); showScreen('tracks');
}

// ---------------------------------------------------------------------
// Training tips: each one appears when the car reaches a part of the track
// ---------------------------------------------------------------------
function keyName(k) {
  const pd = activeInput === 'pad', t = activeInput === 'touch';
  return {
    gas: pd ? 'RT' : t ? 'GAS' : '↑ or W',
    steer: pd ? 'the left stick' : t ? (settings.touchSteer === 'slider' ? 'the steering slider' : '◀ ▶') : '← → or A D',
    brake: pd ? 'LT' : t ? 'BRAKE' : '↓ or S', drift: pd ? 'A' : t ? 'DRIFT' : 'SPACE', cp: pd ? 'X' : t ? '↺' : 'ENTER',
  }[k];
}
function advanceFirstRaceGuide(guide, input) {
  if (!guide.moving && input.throttle > 0 && car.speed > 1) {
    guide.moving = true;
    if (!stats.sunnyControls) { stats.sunnyControls = 1; saveStats(); }
  }
  if (!guide.moving || !guide.turn || stats.sunnyControls === 2) return;
  const tile = groundAt(G.trk, car.pos)?.t;
  guide.approaching = !!tile && tile.idx >= guide.turn.idx - 2 && tile.idx <= guide.turn.idx;
  if (guide.approaching && input.steer * (guide.turn.right ? 1 : -1) > 0.15) {
    stats.sunnyControls = 2;
    saveStats();
  }
}
function firstRaceCue(r) {
  const guide = r.firstRaceGuide;
  if (!guide || stats.sunnyControls === 2 || r.state === 'finished' || G.overlay) return '';
  // Keep helping a stationary driver after GO, even on a second attempt.
  if (!guide.moving && (!stats.sunnyControls || r.state === 'ready' || r.steps >= 120)) {
    if (activeInput === 'touch' && settings.autoGas) return touch.brake ? 'Release BRAKE to drive' : 'Auto gas is on';
    return 'Hold ' + keyName('gas') + ' to drive';
  }
  if (!guide.approaching) return '';
  const right = guide.turn.right, direction = right ? 'right' : 'left';
  if (activeInput === 'pad') return 'Move the left stick ' + direction;
  if (activeInput === 'touch' && settings.touchSteer === 'slider') return 'Slide ' + direction + ' to turn';
  const control = activeInput === 'touch' ? (right ? '▶' : '◀') : (right ? 'D or →' : 'A or ←');
  return 'Turn ' + direction + ' · ' + control;
}
const TIPS = [   // 'at' and 'until' are piece numbers on the training track
  { at: 0, until: 2, icon: '<i class="ic ic-flag solo"></i>', text: () => (settings.autoGas && activeInput === 'touch' ? 'Auto gas is on. ' : 'Hold ' + keyName('gas') + ' to drive. ') + 'Steer with ' + keyName('steer') },
  { at: 2, until: 5, icon: '<i class="ic ic-gate solo"></i>', text: () => 'Drive through every blue CHECKPOINT gate' },
  { at: 5, until: 7, icon: '<i class="ic ic-stop solo"></i>', text: () => 'Tight turn! Tap ' + keyName('brake') + ' to slow down first' },
  { at: 7, until: 10, icon: '<i class="ic ic-drift solo"></i>', text: () => 'Hold ' + keyName('drift') + ' into the turn. Steer back to catch the slide.' },
  { at: 10, until: 13, icon: '<i class="ic ic-bolt solo"></i>', text: () => 'Orange pads give you a BOOST' },
  { at: 13, until: 17, icon: '<i class="ic ic-ramp solo"></i>', text: () => 'Carry speed up the ramp. In the air, point the nose where you’re moving.' },
  { at: 17, until: 21, icon: '<i class="ic ic-respawn solo"></i>', text: () => 'Fell off? Press ' + keyName('cp') + ' to go back to the last checkpoint' },
  { at: 21, until: 24, icon: '<i class="ic ic-turn solo"></i>', text: () => 'Wide turn: you can take it almost at full speed' },
  { at: 24, until: 28, icon: '<i class="ic ic-loop solo"></i>', text: () => (settings.autoGas && activeInput === 'touch' ? 'LOOP! Don\'t brake, keep your speed up' : 'LOOP! Keep holding ' + keyName('gas') + ' all the way round') },
  { at: 28, until: 99, icon: '<i class="ic ic-flag solo"></i>', text: () => 'Cross the FINISH line!' },
];
function updateTips() {
  const el = $('tip');
  if (G.mode !== 'tutorial' || G.screen !== 'race' || G.race.state === 'finished' || G.overlay) { if (el.dataset.k) { el.className = ''; el.dataset.k = ''; } return; }
  const T = G.tut || (G.tut = { reached: 0, done: {} });
  if (G.race.state === 'countdown') { T.reached = 0; T.done = {}; }
  const g = car.loop ? { t: car.loop.t } : groundAt(G.trk, car.pos);
  if (g && g.t && g.t.idx != null && G.race.state === 'running') T.reached = Math.max(T.reached, g.t.idx);
  let tip = null;
  if (G.race.state === 'countdown' || G.race.steps < 70) tip = null;
  else TIPS.forEach((t, k) => {
    if (t.done && !T.done[k] && t.done()) T.done[k] = true;
    if (t.at <= T.reached && T.reached < t.until && !T.done[k]) tip = { k: 'tip' + k, icon: t.icon, text: t.text() };
  });
  const key = tip ? tip.k + tip.text : '';
  if (key === el.dataset.k) return;
  el.dataset.k = key;
  if (!tip) { el.className = ''; return; }
  el.innerHTML = '<span class="ticon">' + tip.icon + '</span><span class="ttext"></span>';
  el.lastChild.textContent = tip.text;
  el.className = ''; void el.offsetWidth; el.className = 'show';
}

// ---------------------------------------------------------------------
// Replays and photo mode
// ---------------------------------------------------------------------
function startReplay(from) {
  if (G.mode === 'ranked') return;
  ui.countdown.className = ''; showSplit('', '');
  if (from === 'photo') {   // freeze the current moment
    const frames = []; recordFrame(frames);
    openReplay(from, { frames, steps: 0, car: G.race.look || carLook() });
  } else {
    const run = G.race.lastRun || G.best;
    if (!run?.frames?.length) { toast('No run to replay yet', true); return; }
    openReplay(from, run);
  }
}
function startBoardReplay(def, run, driverName, onReturn) {
  if (G.mode === 'ranked' || G.replay || !run?.frames?.length || !Number.isSafeInteger(run.steps) || run.steps < 1) return false;
  const cond = run.cond || { time: def.world === 'city' ? 'night' : 'day', weather: 'clear' };
  const sameWorld = !G.world.homeGrid && G.screen !== 'editor' && G.def.code === def.code &&
    G.def.world === def.world && sameCond(G.world.cond || {}, cond);
  const track = sameWorld ? G.trk : buildTrack(def.code);
  if (track.errors.length || !track.start) { toast('This track cannot be opened', true); return false; }
  const world = sameWorld ? G.world : buildWorld(track, def.world, { cond });
  const origin = { screen: G.screen, def: G.def, track: G.trk, world: G.world, cam: G.cam, onReturn };
  // A spectator borrows the scene and camera. The active race, car and selected course stay intact.
  if (!sameWorld) setWorld(world);
  Object.assign(G, { def, trk: track, world, cam: { ...G.cam, snap: true, shake: 0, kick: 0 } });
  openReplay('board', run, origin, driverName);
  $('rpTitle').focus({ preventScroll: true });
  return true;
}
function openReplay(from, run, origin = null, driverName = '') {
  const frames = run.frames, every = run.every || GHOST_EVERY;
  const steps = run.steps ?? (frames.length - 1) * every;
  const look = run.car || (origin ? [0, 0, 0] : carLook());
  const distance = new Float64Array(frames.length);
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    distance[i] = distance[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const spots = [], path = G.trk.path;
  for (let k = 2; k < path.length - 2; k += 5) {
    const p = path[k].p, q = path[Math.min(path.length - 1, k + 2)].p, dir = norm([q[0] - p[0], 0, q[2] - p[2]]), side = rightOf(dir);
    const s = (k / 5) % 2 ? 1 : -1, dist = 13 + (k % 7);
    spots.push(add(add(p, mul(side, s * dist)), [0, 3 + (k % 5), 0]));
  }
  const yaw = origin ? Math.atan2(frames[0][3], frames[0][5]) : car.yaw;
  G.replay = { from, frames, steps, every, distance, origin, hasFinish: frames.length > Math.ceil(steps / every),
               length: steps * DT, t: 0, playing: from !== 'photo', speed: 1, cam: from === 'photo' ? 'free' : 'auto',
               camT: 0, auto: 0, spot: null, spots, yaw: yaw + Math.PI * 0.8, pitch: 0.25, dist: 9,
               model: carModelFor(look[0], look[1], look[2], look[3] || 0, look[4] || 0), raceSim: SIM.t };
  $('rpPlayBtn').classList.toggle('hidden', from === 'photo');
  $('rpTimeline').classList.toggle('hidden', from === 'photo');
  $('rpSpeedBtn').classList.toggle('hidden', from === 'photo');
  $('rpRestartBtn').classList.toggle('hidden', from === 'photo');
  $('rpTitle').textContent = origin ? driverName + ' · ' + G.def.name : from === 'photo' ? 'PHOTO MODE' : 'REPLAY';
  $('replay').classList.remove('hideui');
  showScreen('replay');
  refreshReplayCams(); refreshReplayButtons(); showReplayTime(G.replay);
}
function refreshReplayButtons() {
  $('rpPlayBtn').firstElementChild.innerHTML = '<i class="ic solo ic-' + (G.replay.playing ? 'pause' : 'play') + '"></i>';
  $('rpPlayBtn').ariaLabel = G.replay.playing ? 'Pause replay' : 'Play replay';
  $('rpSpeedBtn').firstElementChild.textContent = G.replay.speed + 'x';
}
function showReplayTime(rp) {
  $('rpTime').textContent = rp.length ? fmt(rp.t) + ' / ' + fmt(rp.length) : '';
  $('rpTimeline').value = rp.length ? Math.round(rp.t / rp.length * 1000) : 0;
}
function refreshReplayCams() {
  const rp = G.replay, cams = rp.from === 'photo' ? [['free', 'FREE']] : [['auto', 'AUTO'], ['chase', 'CHASE'], ['track', 'TRACKSIDE'], ['orbit', 'ORBIT'], ['free', 'FREE']];
  $('rpCams').innerHTML = cams.map(([k, n]) => '<button class="seg' + (rp.cam === k ? ' on' : '') + '" data-cam="' + k + '">' + n + '</button>').join('');
}
$('rpCams').addEventListener('click', e => { const b = e.target.closest('[data-cam]'); if (b && G.replay) { G.replay.cam = b.dataset.cam; G.replay.spot = null; G.cam.snap = true; refreshReplayCams(); } });
function seekReplay(time) {
  const rp = G.replay;
  rp.t = clamp(time, 0, rp.length);
  rp.spot = null; G.cam.snap = true; showReplayTime(rp);
}
$('rpTimeline').addEventListener('input', e => { if (G.replay) { G.replay.playing = false; seekReplay(e.target.value / 1000 * G.replay.length); refreshReplayButtons(); } });
function rpToggle() { const rp = G.replay; if (!rp?.length) return; rp.playing = !rp.playing; if (rp.playing && rp.t >= rp.length) seekReplay(0); refreshReplayButtons(); showReplayTime(rp); }
function exitReplay() {
  const rp = G.replay; if (!rp) return;
  G.replay = null;
  SIM.t = rp.raceSim;
  if (rp.origin) {
    const origin = rp.origin;
    if (G.world !== origin.world) setWorld(origin.world);
    Object.assign(G, { def: origin.def, trk: origin.track, world: origin.world, cam: origin.cam });
    setScreenVisibility(origin.screen);
    origin.onReturn?.();
    return;
  }
  setScreenVisibility('race'); G.cam.snap = true;
  if (rp.from === 'photo') showOverlay('pause'); else showOverlay('finish');
}
function replayPose(rp) {
  // Recording begins after tick one. The explicit finish may shorten the last interval;
  // older compressed leaderboard runs sometimes end at the last regular sample instead.
  const fr = rp.frames, tick = rp.t / DT, last = fr.length - 1;
  const i0 = rp.t >= rp.length ? last : Math.min(last, Math.floor(Math.max(0, tick - 1) / rp.every));
  const i1 = Math.min(last, i0 + 1), start = 1 + i0 * rp.every;
  const span = rp.hasFinish && i1 === last ? rp.steps - start : rp.every;
  const t = i1 > i0 && span > 0 ? clamp((tick - start) / span, 0, 1) : 0;
  const a = fr[i0], c = fr[i1], L = k => lerp(a[k], c[k], t);
  const pos = [L(0), L(1), L(2)], F = norm([L(3), L(4), L(5)]), N = norm([L(6), L(7), L(8)]);
  const speed = i1 > i0 && span > 0 ? (rp.distance[i1] - rp.distance[i0]) / (span * DT) : 0;
  return { pos, F, N, speed, spin: lerp(rp.distance[i0], rp.distance[i1], t) / 0.46 };
}
async function offerPhoto(replay, shot) {
  const countPhoto = !G.challenge && replay.from !== 'board';
  const dl = await capability('downloads');
  if (G.replay !== replay) return;
  let saved = false;
  if (dl) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    try { await dl.save({ filename: 'track-rush-' + stamp + '.png', data: shot.bytes }); saved = true; }
    catch (e) { if (e && e.code === 'declined') return; }
  }
  if (!saved && G.replay !== replay) return;
  if (countPhoto) { stats.photos++; saveStats(); checkChallenges(); }
  if (G.replay !== replay) return;
  if (saved) toast('Photo saved');
  else { $('photoImg').src = shot.url; showOverlay('photoBox'); }
}
const capCache = {};
function capability(name) {
  if (!window.claude || typeof window.claude.use !== 'function') {
    if (!window.trackRushBackend || name === 'downloads') return Promise.resolve(null);
    return window.trackRushBackend().then(net => net?.[name] || null);
  }
  if (!capCache[name]) {
    capCache[name] = Promise.resolve().then(() => window.claude.use(name)).catch(() => {
      delete capCache[name]; return null;
    });
  }
  return capCache[name];
}

// ---------------------------------------------------------------------
// Track editor
// ---------------------------------------------------------------------
function makeEditorState(slot, saved, name) {
  return { slot, name: saved.publication?.name || name, publication: saved.publication || null, toks: saved.code.split(' '), theme: saved.theme, selected: null, undo: [], redo: [],
    issue: null, marker: null, yaw: 0.8, pitch: 0.75, dist: 120, all: false, clearArm: 0 };
}
const editorDrafts = new Map();
// The Track Editor is free for everyone. (Track Studio access now only matters for the owner car.)
const builderAllowed = () => true;
const editingDraft = () => G.screen === 'editor' && !!G.editor && builderAllowed();
function releaseDraft() { G.editor = null; editorDrafts.clear(); authorRuns.clear(); }

function openDraft(slot = 'editor', template) {
  if (G.editor) editorDrafts.set(G.editor.slot, G.editor);
  if (!editorDrafts.has(slot)) {
    const seed = template ? { code: template.code, theme: template.world } : editorSeed;
    const ed = makeEditorState(slot, store.get(slot, seed), template ? template.name + (template.revision ? '' : ' (copy)') : 'My Track');
    if (template?.revision && !ed.publication) ed.publication = { id: template.id, revision: template.revision };
    editorDrafts.set(slot, ed);
  }
  G.editor = editorDrafts.get(slot);
  enterEditor();
}
function editorDef() { if (!builderAllowed() || !G.editor) return null; return { id: 'custom', custom: true, name: G.editor.name, world: G.editor.theme, code: G.editor.toks.join(' '), medals: null }; }
function enterEditor() { if (!G.editor) { openDraft(); return; } loadTrack(editorDef(), { editor: true }); showScreen('editor'); refreshEditor(); }
const pieceNames = new Map([['S', 'Start'], ...PIECES.map(p => [p.t, p.name])]);
function editorTimeline() {
  const ed = G.editor, list = $('pieceList'), selected = ed.selected, warning = ed.issue;
  const scroll = list.scrollLeft;
  list.innerHTML = ed.toks.map((tok, i) => '<button class="trackToken' + (warning?.indices.includes(i) ? ' conflict' : '') +
    '" data-index="' + i + '" aria-pressed="' + (i === selected) + '"' + (i === 0 ? ' disabled' : '') +
    '><b>#' + (i + 1) + '</b>' + pieceNames.get(tok) + '</button>').join('');
  list.scrollLeft = scroll;
  const append = $('appendMode');
  append.setAttribute('aria-pressed', String(selected === null));
  append.classList.toggle('conflict', !!warning?.indices.some(i => i >= ed.toks.length));
  const hint = $('editHint');
  hint.textContent = warning?.message || (selected === null ? 'Append pieces at the end, or select an earlier piece to replace it.'
    : 'Replacing #' + (selected + 1) + ' · ' + pieceNames.get(ed.toks[selected]) + ' — choose a piece from the palette.');
  hint.classList.toggle('warn', !!warning);
  $('undoBtn').disabled = !ed.undo.length && ed.toks.length <= 1;
  $('redoBtn').disabled = !ed.redo.length;
  $('testHereBtn').querySelector('b').textContent = selected === null ? 'FROM HERE' : 'TEST #' + (selected + 1);
  $('viewBtn').classList.toggle('on', ed.all);
}
function selectPiece(index) {
  if (!editingDraft()) return;
  const ed = G.editor;
  if (index !== null && (index < 1 || index >= ed.toks.length)) return;
  ed.selected = index; ed.issue = null; ed.all = false;
  updateEditorMarker();
  editorTimeline();
  const chip = index === null ? $('appendMode') : $('pieceList').children[index];
  chip.focus({ preventScroll: true });
  if (index === null) $('pieceList').scrollLeft = $('pieceList').scrollWidth;
  else chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('pieceList').addEventListener('click', e => {
  const item = e.target.closest('[data-index]');
  if (item && !item.disabled) selectPiece(Number(item.dataset.index));
});
function updateEditorMarker() {
  const ed = G.editor, trk = G.trk;
  const tile = ed.selected === null ? null : trk.tiles.find(t => t.idx === ed.selected) ||
    (DECOS.has(ed.toks[ed.selected]) && trk.tiles.filter(t => t.idx < ed.selected).pop());
  if (tile?.kind === 'arc') ed.marker = { pos: arcPoint(tile, 0.5), dir: arcTangent(tile, 0.5) };
  else if (tile) ed.marker = { pos: tile.kind === 'loop' ? loopPoint(tile, Math.PI) : [tile.c[0], (tile.y0 + tile.y1) / 2, tile.c[2]], dir: tile.d };
  else {
    const end = ed.selected === null ? trk.end : buildTrack(ed.toks.slice(0, ed.selected)).end;
    const dv = DIRS[end.d];
    ed.marker = { pos: [end.i * S, end.h * LV, end.j * S], dir: [dv[0], 0, dv[1]] };
  }
}
const roadPieces = new Set(['F','C','E','L','R','LL','RR','U','D','^','v']);
function refreshEditor() {
  if (!editingDraft()) return;
  const ed = G.editor, group = ed.paletteGroup || 'road';
  const btn = p => '<button class="piece" data-piece="' + p.t + '"><b aria-hidden="true">' + p.key + '</b>' + p.name + '</button>';
  ed.copyN ||= 5;
  $('studioManage').hidden = globalThis.StudioUI.role() !== 'admin';
  for (const tab of $('paletteGroups').querySelectorAll('[data-group]')) tab.setAttribute('aria-pressed', String(tab.dataset.group === group));
  $('editorUtilities').hidden = group !== 'tools';
  $('palette').setAttribute('aria-label', group === 'tools' ? 'Sequence tools' : group + ' pieces');
  if (group === 'tools') {
    $('palette').innerHTML = '<div class="pgroup">Copy a sequence from the end of the course.</div><div class="ptools"><button class="piece" data-tool="less" aria-label="Copy fewer pieces">−</button><button class="piece wide" data-tool="copy">Copy last ' + ed.copyN + '</button>' +
      '<button class="piece" data-tool="more" aria-label="Copy more pieces">+</button></div><button class="piece" data-tool="paste"' + (ed.clip?.length ? '' : ' disabled') + '>Paste' + (ed.clip?.length ? ' (' + ed.clip.length + ')' : '') + '</button>';
  } else {
    const pieces = PIECES.filter(p => group === 'scenery' ? p.deco : !p.deco && roadPieces.has(p.t) === (group === 'road'));
    $('palette').innerHTML = (group === 'scenery' ? '<div class="pgroup">Place beside the preceding road piece.</div>' : '') + pieces.map(btn).join('');
  }
  $('themeBtns').innerHTML = WORLD_ORDER.map(w => '<button class="seg' + (w === ed.theme ? ' on' : '') + '" data-theme="' + w + '">' + THEMES[w].name.split(' ')[0] + '</button>').join('');
  const trk = G.trk;
  $('estatus').innerHTML = trk.tiles.length + ' pieces · ' + trk.cpCount + ' checkpoints · ' + (trk.hasFinish ? '<span class="ok">has a finish</span>' : '<span class="warn">add a Finish to test drive</span>') + ' · height ' + trk.end.h;
  if (ed.slot !== 'editor') $('estatus').insertAdjacentText('afterbegin', ed.name + ' · ');
  updateEditorMarker(); editorTimeline();
  refreshPublishStatus();
}
function saveEditor() { if (!editingDraft()) return; store.set(G.editor.slot, { code: G.editor.toks.join(' '), theme: G.editor.theme, ...(G.editor.publication && {publication:{...G.editor.publication,name:G.editor.name}}) }); }
function editorRebuild() { if (!editingDraft()) return; saveEditor(); loadTrack(editorDef(), { editor: true }); refreshEditor(); }
function commitPieces(toks, selected) {
  if (!editingDraft()) return;
  const ed = G.editor, trk = buildTrack(toks);
  if (trk.errors.length) {
    const conflict = trk.conflicts?.[0];
    let indices;
    if (conflict) indices = [conflict.first, conflict.second];
    else {
      // An earlier replacement may push a later ramp past the allowed height.
      let lo = 0, hi = toks.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (buildTrack(toks.slice(0, mid + 1)).errors.length) hi = mid;
        else lo = mid + 1;
      }
      indices = [lo];
    }
    const message = conflict ? 'Pieces #' + (conflict.first + 1) + ' and #' + (conflict.second + 1) + ' would collide. Choose a different piece.'
      : 'Piece #' + (indices[0] + 1) + ' · ' + trk.errors[0] + '. Choose a different piece.';
    ed.issue = { indices, message }; editorTimeline();
    const visible = indices.find(i => i < ed.toks.length);
    if (visible != null) $('pieceList').children[visible].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    sound.beep(180, 0.12); return false;
  }
  ed.issue = null;
  if (ed.toks.join(' ') === trk.code) { ed.selected = selected; updateEditorMarker(); editorTimeline(); return true; }
  ed.undo.push({ toks: ed.toks, selected: ed.selected }); if (ed.undo.length > 60) ed.undo.shift();
  ed.redo.length = 0;
  invalidateAuthorRun();
  ed.toks = toks; ed.selected = selected; sound.click(); editorRebuild();
  const chip = $('pieceList').children[selected ?? toks.length - 1];
  chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}
function addPiece(tok) {
  if (!editingDraft()) return;
  const ed = G.editor, toks = ed.toks.slice();
  if (ed.selected === null) toks.push(tok); else toks[ed.selected] = tok;
  commitPieces(toks, ed.selected);
}
function restoreEditor(history, opposite, fallback) {
  if (!editingDraft()) return;
  const ed = G.editor, change = history.pop() || fallback;
  if (!change) return;
  opposite.push({ toks: ed.toks, selected: ed.selected });
  if (opposite.length > 60) opposite.shift();
  invalidateAuthorRun();
  ed.toks = change.toks; ed.selected = change.selected; ed.issue = null; editorRebuild();
  $('pieceList').children[ed.selected ?? ed.toks.length - 1].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function editorUndo() {
  if (!editingDraft()) return;
  const ed = G.editor;
  const fallback = !ed.undo.length && ed.toks.length > 1 ? { toks: ed.toks.slice(0, -1), selected: null } : null;
  restoreEditor(ed.undo, ed.redo, fallback);
}
function editorRedo() { if (!editingDraft()) return; restoreEditor(G.editor.redo, G.editor.undo); }
function editorClear() {
  if (!editingDraft()) return;
  const ed = G.editor;
  if (Date.now() - ed.clearArm < 2500) { ed.clearArm = 0; $('clearBtn').firstElementChild.textContent = 'CLEAR'; commitPieces(['S'], null); return; }
  ed.clearArm = Date.now(); $('clearBtn').firstElementChild.textContent = 'SURE?';
  setTimeout(() => { $('clearBtn').firstElementChild.textContent = 'CLEAR'; }, 2500);
}
function loadCode() {
  if (!editingDraft()) return;
  const text = $('codeText').value.trim().replace(/\s+/g, ' ');
  if (text.length > 6000 || text.split(' ').length > 1024) { $('codeErr').textContent = 'Use a course with at most 1,024 pieces.'; return; }
  const trk = buildTrack(text);
  if (!text || trk.errors.length) { $('codeErr').textContent = 'That code does not work: ' + (trk.errors[0] || 'it is empty'); return; }
  hideOverlay(); commitPieces(trk.toks, null); toast('Track loaded');
}
function withRunoff(code) { return buildTrack(code + ' F F').errors.length || !code.endsWith('E') ? code : code + ' F F'; }
function testDrive(fromHere) {
  if (!editingDraft()) return;
  if (!fromHere && !G.trk.hasFinish) { toast('Add a Finish piece first, or use FROM HERE', true); return; }
  const def = editorDef(); def.code = withRunoff(def.code);
  if (fromHere) {
    def.practice = true;
    const spot = G.editor.selected ?? G.editor.toks.length - 1;
    const from = G.trk.tiles.filter(t => t.kind === 'straight' && ['road', 'cp', 'boost', 'ice'].includes(t.type) && t.idx <= spot - 2).pop();
    if (from) def.from = from.idx;
    else toast('Testing this section from the start');
  }
  startRace(def, 'test');
}
$('paletteGroups').addEventListener('click', e => {
  const tab = e.target.closest('[data-group]');
  if (!tab || !editingDraft()) return;
  G.editor.paletteGroup = tab.dataset.group;
  refreshEditor();
});
$('palette').addEventListener('click', e => {
  if (!editingDraft()) return;
  const b = e.target.closest('.piece'); if (!b || b.disabled) return;
  const tool = b.dataset.tool, ed = G.editor;
  if (tool === 'less' || tool === 'more') { ed.copyN = clamp(ed.copyN + (tool === 'more' ? 1 : -1), 1, 30); sound.click(); refreshEditor(); return; }
  if (tool === 'copy') { editorCopy(); return; }
  if (tool === 'paste') { editorPaste(); return; }
  addPiece(b.dataset.piece);
});
function editorCopy() {
  if (!editingDraft()) return;   // copy the last pieces (not Start or Finish) so they can be added again
  const ed = G.editor, body = ed.toks.slice(1).filter(t => t !== 'E');
  if (!body.length) { toast('Add some pieces first', true); return; }
  ed.clip = body.slice(-ed.copyN); sound.click(); refreshEditor();
  toast('Copied the last ' + ed.clip.length + ' piece' + (ed.clip.length > 1 ? 's' : '') + ' · press PASTE to add them');
}
function editorPaste() {
  if (!editingDraft()) return;
  const ed = G.editor; if (!ed.clip || !ed.clip.length) return;
  if (commitPieces(ed.toks.concat(ed.clip), null)) toast('Pasted ' + ed.clip.length + ' pieces at the end');
}
$('themeBtns').addEventListener('click', e => {
  if (!editingDraft()) return;
  const b = e.target.closest('.seg');
  if (b && G.editor.theme !== b.dataset.theme) { invalidateAuthorRun(); G.editor.theme = b.dataset.theme; sound.click(); editorRebuild(); }
});

// ---------------------------------------------------------------------
// Input: keyboard, touch and game controller
// ---------------------------------------------------------------------
const keys = {}, touch = { gas: false, brake: false, left: false, right: false, drift: false, axis: 0 };
const touchPointers = new Map();
const drivingKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space']);
const steeringKeys = new Set(['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
const steerEvents = [];
let simulatedSteer = 0;
let inputSuspended = false;
function manualSteer() {
  if (activeInput === 'touch') return settings.touchSteer === 'slider' ? touch.axis : Number(touch.right) - Number(touch.left);
  return Number(!!(keys.ArrowRight || keys.KeyD)) - Number(!!(keys.ArrowLeft || keys.KeyA));
}
function noteSteering(e) {
  if (inputSuspended || G.screen !== 'race' || G.overlay || activeInput === 'pad') return;
  const value = manualSteer(), previous = steerEvents[steerEvents.length - 1];
  if (value === (previous ? previous.value : simulatedSteer)) return;
  const now = performance.now();
  const time = e.timeStamp > 0 && e.timeStamp <= now ? e.timeStamp : now;
  steerEvents.push({ time: Math.max(time, previous ? previous.time : 0), value });
}
// Keyboard and touch events have timestamps. Apply only the part of each
// held turn that belongs to this physics tick, even between two slow frames.
function steeringDuring(start, end) {
  let time = start, integral = 0;
  while (steerEvents.length && steerEvents[0].time <= end) {
    const event = steerEvents.shift(), until = Math.max(start, event.time);
    integral += (until - time) * simulatedSteer;
    time = until;
    simulatedSteer = event.value;
  }
  return time === start ? simulatedSteer : (integral + (end - time) * simulatedSteer) / (end - start);
}
function clearSteeringHistory() { steerEvents.length = 0; simulatedSteer = 0; }
function setInputDevice(device) {
  if (device === activeInput) return;
  if (activeInput === 'touch') releaseTouch();
  if (activeInput === 'pad') blockHeldPadControls();
  for (const key in keys) keys[key] = false;
  clearSteeringHistory();
  activeInput = device;
  if (device !== 'pad') lastNonPadInput = device;
  document.body.classList.toggle('touch', device === 'touch');
  $('touch').classList.toggle('on', device === 'touch' && G.screen === 'race');
  if (G.overlay === 'finish') refreshFinishInputHints();
}
function releaseDrivingInput() {
  for (const key in keys) keys[key] = false;
  clearSteeringHistory();
  releaseTouch();
  blockHeldPadControls();
}
const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Escape', 'Backspace'];
window.addEventListener('keydown', e => {
  if (!G.overlay && (G.screen === 'studio' || e.target?.closest?.('#communityImport'))) {
    if (e.code === 'Escape' && !e.repeat && !e.isComposing) {
      e.preventDefault();
      if (G.screen === 'studio') globalThis.StudioUI?.back();
      else { $('communityImport').open = false; $('communityImport').querySelector('summary').focus(); }
    }
    return;
  }
  if (G.overlay === 'ghostHub') {
    if (e.code === 'Escape') { e.preventDefault(); closeGhostHub(); }
    else if (['Enter', 'Space'].includes(e.code) && !e.target?.closest?.('#ghostHub')) e.preventDefault();
    return;
  }
  if (G.overlay === 'board') {
    const panel = $('board');
    if (e.code === 'Escape' && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat) closeBoardOverlay();
    } else if (e.code === 'Tab' && panel.querySelector('.leaderboard-panel')) {
      const buttons = Array.from(panel.querySelectorAll('button')).filter(b => !b.disabled && !b.closest('.hidden'));
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (first && (e.shiftKey ? !buttons.includes(e.target) || e.target === first : e.target === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    } else if (['Enter', 'Space'].includes(e.code) && !e.target?.closest?.('#board')) e.preventDefault();
    return;
  }
  if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) {
    if (e.code === 'Escape' && !e.repeat && !e.isComposing) { e.preventDefault(); onKey('Escape'); }
    return;
  }
  if (inputSuspended || e.isComposing) return;
  if (G.screen === 'ranked' && !G.overlay) {
    if (!e.repeat) setInputDevice('keyboard');
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) backToMenu();
    } else if (e.code === 'Enter' && e.target === $('rankTitle')) {
      e.preventDefault();
      if (!e.repeat) rankedUI.pad(false, false, true, false);
    }
    return; // Keep native activation for buttons and the rank ladder, and arrow-key scrolling.
  }
  if (G.overlay === 'finish' && e.target?.closest?.('#finishSheet')) {
    const activateButton = ['Enter', 'Space'].includes(e.code) && e.target.closest('button');
    const scrollSheet = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.code);
    if (activateButton || scrollSheet) {
      if (!e.repeat) setInputDevice('keyboard');
      return;
    }
  }
  if (!G.overlay && ['menu', 'modes', 'tracks', 'daily', 'replay', 'garage'].includes(G.screen) && ['Enter', 'Space'].includes(e.code)) {
    const focusedButton = e.target?.closest?.('button');
    if (focusedButton && focusedButton.closest('.screen')?.id === G.screen && !focusedButton.closest('.hidden')) {
      if (G.screen === 'modes' && focusedButton.dataset.previewKey) modeChooser.dataset.preview = focusedButton.dataset.previewKey;
      if (!e.repeat) setInputDevice('keyboard');
      return;   // Let the browser activate the focused button.
    }
  }
  if (G.screen === 'modes' && !G.overlay && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
    e.preventDefault();
    if (!e.repeat) {
      setInputDevice('keyboard');
      moveModePreview(e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1);
    }
    return;
  }
  if (G.screen === 'editor' && e.target?.tagName === 'BUTTON' && (e.code === 'Space' || (e.code === 'Enter' && e.target.matches?.(':focus-visible')))) return;
  if (GAME_KEYS.includes(e.code) || (G.screen === 'race' && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code))) e.preventDefault();
  sound.init(); sound.resume();
  if (e.repeat) return;
  if (G.screen !== 'race' || G.overlay || drivingKeys.has(e.code)) setInputDevice('keyboard');
  if (!G.overlay && drivingKeys.has(e.code)) {
    keys[e.code] = true;
    if (steeringKeys.has(e.code)) noteSteering(e);
  }
  if (G.screen === 'editor' && !G.overlay && (e.ctrlKey || e.metaKey)) {
    if (!['KeyC', 'KeyV', 'KeyZ', 'KeyY'].includes(e.code)) return;
    e.preventDefault();
    if (e.code === 'KeyC') editorCopy();
    else if (e.code === 'KeyV') editorPaste();
    else if (e.code === 'KeyZ' && !e.shiftKey) editorUndo();
    else editorRedo();
    return;
  }
  onKey(e.code, e.key);
});
function onKey(code, key = '') {
  const r = G.race;
  if (G.overlay === 'settings') { if (code === 'Escape') $('settingsDone').click(); return; }
  if (G.overlay === 'board') { if (code === 'Escape') closeBoardOverlay(); return; }
  if (G.overlay === 'photoBox' || G.overlay === 'codeBox') { if (code === 'Escape') hideOverlay(); return; }
  if (G.screen === 'replay') {
    const rp = G.replay;
    if (code === 'Escape') exitReplay();
    else if (code === 'Space') rpToggle();
    else if (code === 'KeyH') $('replay').classList.toggle('hideui');
    else if (code === 'ArrowLeft' && rp.length) seekReplay(rp.t - 2);
    else if (code === 'ArrowRight' && rp.length) seekReplay(rp.t + 2);
    else if (code === 'KeyC') { const order = ['auto', 'chase', 'track', 'orbit', 'free']; rp.cam = rp.from === 'photo' ? 'free' : order[(order.indexOf(rp.cam) + 1) % order.length]; rp.spot = null; refreshReplayCams(); }
    return;
  }
  if (G.screen === 'race') {
    if (G.overlay === 'pause') { if (code === 'Escape' || code === 'KeyP') resume(); return; }
    if (code === 'Escape' || code === 'KeyP') { if (r.state === 'finished') quitRace(); else pause(); return; }
    if (code === 'Enter') respawn();
    if (code === 'KeyR' && G.mode !== 'party') restart();
    if (code === 'KeyC') { settings.camera = (settings.camera + 1) % 3; store.set('settings', settings); toast('CAMERA: ' + SETTING_OPTS.camera[settings.camera][1]); }
    if (code === 'KeyM') sound.toggle();
    if (code === 'KeyN' && r.state === 'finished' && !ui.nextBtn.classList.contains('hidden')) act('next');
    if (code === 'KeyV' && r.state === 'finished') act('replay');
    return;
  }
  if (G.screen === 'editor') {
    if (code === 'Escape') { backToMenu(); return; }
    if (code === 'Backspace') { editorUndo(); return; }
    if (code === 'Enter') { testDrive(); return; }
    const p = PIECES.find(q => q.key === key.toUpperCase());
    if (p) addPiece(p.t);
    return;
  }
  if (code === 'Escape' && G.screen !== 'menu') backToMenu();
  if (code === 'Enter' && G.screen === 'menu') return act('play');
  if (code === 'Enter' && G.screen === 'daily') act('dailyGo');
  if (code === 'Enter' && G.screen === 'modes') activateModePreview();
}
window.addEventListener('keyup', e => {
  keys[e.code] = false;
  if (activeInput === 'keyboard' && steeringKeys.has(e.code)) noteSteering(e);
});
function suspendInput() {
  inputSuspended = true;
  releaseDrivingInput();
  if (G.screen === 'race' && !G.overlay && G.mode !== 'ranked') pause();
}
window.addEventListener('blur', suspendInput);
window.addEventListener('focus', () => { inputSuspended = !!document.hidden; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendInput();
  else inputSuspended = document.hasFocus ? !document.hasFocus() : false;
});

// game controller (Xbox / PlayStation layout)
const pad = { connected: false, index: null, name: '', prev: [], values: [], axis: 0, blocked: new Set(), blockAxis: false };
function blockHeldPadControls() {
  for (const k of [0, 5, 6, 7, 14, 15]) if (pad.values[k] > 0.05) pad.blocked.add(k);
  if (Math.abs(pad.axis) > 0.15) pad.blockAxis = true;
}
function resetPad() {
  pad.connected = false; pad.index = null; pad.prev = []; pad.values = []; pad.axis = 0; pad.blocked.clear(); pad.blockAxis = false;
  document.body.classList.remove('haspad');
  if (activeInput === 'pad') {
    const racing = G.screen === 'race' && !G.overlay && G.race.state !== 'finished';
    if (racing && G.mode !== 'party' && G.mode !== 'ranked') pause();
    // A disconnected controller must not engage mobile auto-gas in a live party.
    setInputDevice(racing && (G.mode === 'party' || G.mode === 'ranked') ? 'keyboard' : lastNonPadInput);
  }
}
window.addEventListener('gamepadconnected', () => { toast('Controller connected'); });
window.addEventListener('gamepaddisconnected', e => {
  if (pad.index === (e.gamepad?.index ?? 0)) { resetPad(); toast('Controller disconnected', true); }
});
function pollPad() {
  let list = [];
  try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { return null; }
  const gp = (list[pad.index]?.connected && list[pad.index]) || [...list].find(p => p && p.connected);
  if (!gp) { if (pad.connected) resetPad(); return null; }
  if (!pad.connected || pad.index !== (gp.index ?? 0)) {
    if (pad.connected) resetPad();
    pad.connected = true; pad.index = gp.index ?? 0; pad.name = (gp.id || 'controller').split('(')[0].trim();
    document.body.classList.add('haspad');
  }
  const previousAxis = pad.axis;
  pad.axis = gp.axes[0] || 0;
  pad.values = gp.buttons.map(b => b.value || (b.pressed ? 1 : 0));
  const btn = k => pad.values[k] || 0;
  const pressed = k => btn(k) > 0.5 && !(pad.prev[k] > 0.5);
  for (const k of pad.blocked) if (btn(k) <= 0.05) pad.blocked.delete(k);
  if (Math.abs(pad.axis) <= 0.15) pad.blockAxis = false;
  if (inputSuspended || G.overlay) blockHeldPadControls();
  if (inputSuspended) { pad.prev = pad.values; return ZERO; }
  const stickMoved = Math.abs(pad.axis) > 0.15 && (Math.abs(previousAxis) <= 0.15 || Math.sign(previousAxis) !== Math.sign(pad.axis));
  if (stickMoved || pad.values.some((v, k) => v > 0.08 && !(pad.prev[k] > 0.08))) setInputDevice('pad');
  if (G.overlay === 'ghostHub') {
    if (pressed(1)) closeGhostHub();
    else if (pressed(0) && ghostHub.page === 'preview') acceptGhost();
    pad.prev = pad.values;
    return ZERO;
  }
  // buttons: 0 A, 1 B, 2 X, 3 Y, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 12–15 D-pad up/down/left/right
  if (!G.overlay && (G.screen === 'ranked' || (G.mode === 'ranked' && rankedUI.confirming()))) {
    const previous = pressed(12) || pressed(14), next = pressed(13) || pressed(15);
    const activate = pressed(0) || pressed(9), back = pressed(1) || pressed(8);
    if (previous !== next || activate || back) rankedUI.pad(previous, next, activate, back);
    pad.prev = pad.values;
    return ZERO;
  }
  if (!G.overlay && G.screen === 'modes') {
    const previous = pressed(12) || pressed(14), next = pressed(13) || pressed(15);
    if (previous !== next) moveModePreview(previous ? -1 : 1);
  }
  if (!G.overlay && ['menu', 'modes', 'tracks'].includes(G.screen) && (pressed(0) || pressed(9))) {
    sound.init(); sound.resume(); blockHeldPadControls();
    if (G.screen === 'menu') act(pressed(9) ? 'quickRace' : 'play');
    else if (G.screen === 'modes') {
      if (pressed(0)) activateModePreview(); else act('campaign');
    } else if (tabWorld !== 'community') {
      const available = Array.from($('trackCards').querySelectorAll('[data-track]')).filter(b => !b.classList.contains('locked'));
      const selected = available.find(b => Number(b.dataset.track) === G.trackIdx) || available[0];
      selected?.click();
    }
    pad.prev = pad.values;
    return ZERO;
  }
  if (G.screen === 'race' && pressed(9) && (!G.overlay || G.overlay === 'pause')) {
    sound.init(); sound.resume(); onKey('Escape');
  }
  if (G.screen === 'race' && !G.overlay) {
    if (pressed(2)) onKey('Enter'); if (pressed(3)) onKey('KeyR'); if (pressed(8)) onKey('KeyC');
  } else if (G.overlay === 'finish') {
    if (pressed(0)) act('retry'); if (pressed(1)) act('quit'); if (pressed(3) && !ui.nextBtn.classList.contains('hidden')) act('next');
  } else if (G.overlay === 'pause') {
    if (pressed(0)) resume(); if (pressed(1)) quitRace();
  } else if (G.screen === 'replay') {
    if (pressed(0)) rpToggle(); if (pressed(1)) exitReplay();
  }
  pad.prev = pad.values;
  const driveButton = k => pad.blocked.has(k) ? 0 : btn(k);
  let sx = pad.blockAxis ? 0 : pad.axis;
  sx = Math.abs(sx) < 0.15 ? 0 : Math.sign(sx) * Math.pow((Math.abs(sx) - 0.15) / 0.85, 1.4);
  if (driveButton(14) || driveButton(15)) sx = Number(!!driveButton(15)) - Number(!!driveButton(14));
  return { throttle: driveButton(7), brake: driveButton(6), steer: sx, hand: driveButton(0) > 0.5 || driveButton(5) > 0.5 };
}
function readInput() {
  const p = pollPad();
  if (inputSuspended || G.overlay) return ZERO;
  if (activeInput === 'pad') return p || ZERO;
  if (activeInput === 'touch') {
    return { throttle: touch.gas || (settings.autoGas && !touch.brake) ? 1 : 0, brake: Number(touch.brake), steer: manualSteer(), hand: touch.drift };
  }
  return { throttle: (keys.ArrowUp || keys.KeyW) ? 1 : 0, brake: (keys.ArrowDown || keys.KeyS) ? 1 : 0,
           steer: manualSteer(), hand: !!keys.Space };
}
const touchActions = { tLeft: 'left', tRight: 'right', tGas: 'gas', tBrake: 'brake', tDrift: 'drift', tSteerPad: 'axis' };
function moveTouchAxis(e) {
  const r = $('tSteerPad').getBoundingClientRect(), half = Math.max(1, r.width / 2 - 44);
  const x = clamp((e.clientX - (r.left + r.width / 2)) / half, -1, 1);
  touch.axis = Math.sign(x) * Math.max(0, (Math.abs(x) - 0.06) / 0.94);
  $('tKnob').style.transform = 'translateX(' + (x * half) + 'px)';
}
function syncTouchButton(el) {
  if (!el || el.id === 'tSteerPad') return;
  const held = [...touchPointers.values()].some(p => p.held === el);
  touch[touchActions[el.id]] = held;
  el.classList.toggle('down', held);
}
const isTouchArrow = el => el?.id === 'tLeft' || el?.id === 'tRight';
document.addEventListener('pointerdown', e => {
  if (inputSuspended) return;
  if (e.pointerType === 'mouse') { if (G.screen !== 'race' || G.overlay) setInputDevice('keyboard'); return; }
  if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
  if (G.screen !== 'race' || G.overlay) { setInputDevice('touch'); return; }
  const switching = activeInput !== 'touch';
  // Hit-test the hidden controls before transferring a hybrid device to touch.
  if (switching) $('touch').classList.add('on');
  const target = switching && document.elementFromPoint ? document.elementFromPoint(e.clientX, e.clientY) : e.target;
  const el = target?.closest?.('button') || target?.closest?.('#tSteerPad');
  if (!el || !el.closest('#touch')) {
    if (switching) $('touch').classList.remove('on');
    return;
  }
  setInputDevice('touch');
  e.preventDefault(); sound.init(); sound.resume();
  if (el.id === 'tCp') { respawn(); return; }
  if (el.id === 'tPause') { pause(); return; }
  const action = touchActions[el.id];
  if (!action || (action === 'axis' && [...touchPointers.values()].some(p => p.held === el))) return;
  touchPointers.set(e.pointerId, { capture: el, held: el });
  try { el.setPointerCapture(e.pointerId); } catch (err) { /* Document still receives the contact. */ }
  if (action === 'axis') moveTouchAxis(e);
  else syncTouchButton(el);
  if (action === 'axis' || isTouchArrow(el)) noteSteering(e);
}, true);
document.addEventListener('pointermove', e => {
  const pointer = touchPointers.get(e.pointerId);
  if (!pointer) return;
  if (pointer.capture.id === 'tSteerPad') moveTouchAxis(e);
  else if (isTouchArrow(pointer.capture) && document.elementFromPoint) {
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('button');
    const next = isTouchArrow(hit) ? hit : null;
    if (next === pointer.held) return;
    const previous = pointer.held;
    pointer.held = next;
    syncTouchButton(previous); syncTouchButton(next);
  } else return;
  noteSteering(e);
}, true);
function endTouch(e) {
  const pointer = touchPointers.get(e.pointerId);
  if (!pointer || (e.type === 'lostpointercapture' && e.target !== pointer.capture)) return;
  touchPointers.delete(e.pointerId);
  if (pointer.capture.id === 'tSteerPad') { touch.axis = 0; $('tKnob').style.transform = ''; }
  else syncTouchButton(pointer.held);
  if (pointer.capture.id === 'tSteerPad' || isTouchArrow(pointer.capture)) noteSteering(e);
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(event, endTouch, true);
function applyTouchLayout() {
  $('touch').classList.toggle('slider', settings.touchSteer === 'slider');
  $('touch').classList.toggle('autogas', !!(settings.autoGas));
}
applyTouchLayout();
document.addEventListener('contextmenu', e => {
  if (isTouch && (e.target === canvas || e.target?.closest?.('#touch'))) e.preventDefault();
});
document.body.classList.toggle('touch', activeInput === 'touch');
if (window.self === window.top && (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) document.body.classList.add('canfs');
for (const ev of ['fullscreenchange', 'webkitfullscreenchange'])
  document.addEventListener(ev, () => document.body.classList.toggle('fs', !!(document.fullscreenElement || document.webkitFullscreenElement)));
// drag to turn the camera (editor and free replay camera), wheel to zoom
const ptrs = new Map();
let pinch0 = 0;
const camDragging = () => G.screen === 'editor' || (G.screen === 'replay' && G.replay && G.replay.cam === 'free');
function zoomBy(f) {
  if (G.screen === 'editor') G.editor.dist = clamp(G.editor.dist * f, 40, 600);
  else if (G.screen === 'replay' && G.replay) G.replay.dist = clamp(G.replay.dist * f, 3.5, 60);
}
canvas.addEventListener('pointerdown', e => {
  if (G.screen === 'replay' && $('replay').classList.contains('hideui')) { $('replay').classList.remove('hideui'); return; }
  if (!camDragging()) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { canvas.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
});
canvas.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId), cur = { x: e.clientX, y: e.clientY };
  ptrs.set(e.pointerId, cur);
  if (ptrs.size >= 2) {   // two fingers: pinch to zoom
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0 > 0 && d > 0) zoomBy(pinch0 / d);
    pinch0 = d; return;
  }
  const o = G.screen === 'editor' ? G.editor : G.replay; if (!o) return;
  o.yaw -= (cur.x - prev.x) * 0.006; o.pitch = clamp(o.pitch + (cur.y - prev.y) * 0.005, G.screen === 'editor' ? 0.2 : -0.3, 1.45);
});
const ptrUp = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0; };
canvas.addEventListener('pointerup', ptrUp); canvas.addEventListener('pointercancel', ptrUp);
canvas.addEventListener('wheel', e => { if (camDragging() || G.screen === 'editor') { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.001)); } }, { passive: false });

// ---------------------------------------------------------------------
// Cameras
// ---------------------------------------------------------------------
function chaseCam(dt, pos, F, N, inLoop, speed, mode) {
  const cam = G.cam, k = rate => cam.snap ? 1 : 1 - Math.exp(-dt * rate);
  // follow where the car points, and partly where it is moving, so drifts swing into view
  let hd = inLoop ? F : norm([F[0], 0, F[2]]);
  const live = G.screen === 'race';   // the replay camera must not read the live car
  if (!inLoop && live && car.grounded && speed > 6) hd = norm(lerp3(hd, norm([car.vel[0], 0, car.vel[2]]), 0.3 * clamp((speed - 6) / 20, 0, 1)));
  cam.fwd = cam.snap || !cam.fwd ? hd : norm(lerp3(cam.fwd, hd, k(inLoop ? 14 : 8)));
  cam.upv = cam.snap || !cam.upv ? (inLoop ? N : UP) : norm(lerp3(cam.upv, inLoop ? N : UP, k(8)));
  cam.kick = cam.snap ? 0 : lerp(cam.kick, car.onBoost ? 1 : 0, k(car.onBoost ? 9 : 2));     // boost: wider view for a moment
  const turn = inLoop || !live || !car.grounded ? 0 : clamp(car.yawVel * speed * 0.0011, -0.045, 0.045);
  cam.roll = cam.snap ? turn : lerp(cam.roll, turn, k(3));                                     // lean a little into turns
  const up = cam.upv, side = cross(cam.fwd, up), leanUp = norm(sub(up, mul(side, cam.roll)));
  if (mode === 2) {
    cam.landingLook = 0;
    cam.pos = add(add(pos, mul(F, 2.3)), mul(N, 0.95)); cam.target = add(cam.pos, F); cam.up = N;
    cam.fov = 72 + clamp(speed, 0, 80) * 0.18 + cam.kick * 7; cam.snap = false; return;
  }
  const back = inLoop ? 5.4 : (mode === 1 ? 6.6 : 9.5) + clamp(speed - 30, 0, 45) * 0.02 + cam.kick * 0.6;
  const height = inLoop ? 3.3 : mode === 1 ? 2.6 : 3.8;
  const want = add(sub(pos, mul(cam.fwd, back)), mul(up, height)), look = add(add(pos, mul(cam.fwd, inLoop ? 3 : 4)), mul(up, inLoop ? 1.0 : 1.3));
  if (live && mode === 0 && !inLoop) {
    // Keep the aim centered on the car's heading. Ease only its height on descent.
    const descent = car.grounded ? 0 : clamp(-car.vel[1] * 0.07, 0, 0.95);
    cam.landingLook = cam.snap ? descent : lerp(cam.landingLook || 0, descent, k(6));
    look[1] -= cam.landingLook;
  } else cam.landingLook = 0;
  const fov = 66 + clamp(speed, 0, 80) * 0.22 + cam.kick * 7 + (inLoop ? 6 : 0);
  cam.pos = cam.snap ? want : lerp3(cam.pos, want, k(inLoop ? 22 : 12));
  cam.target = cam.snap ? look : lerp3(cam.target, look, k(20));
  cam.fov = cam.snap ? fov : lerp(cam.fov, fov, k(5)); cam.up = inLoop ? up : leanUp; cam.snap = false;
}
function replayCam(dt, pose) {
  const rp = G.replay, cam = G.cam, { pos, F, N } = pose;
  let mode = rp.cam;
  if (mode === 'auto') {
    rp.camT += dt;
    const seq = ['track', 'chase', 'track', 'orbit', 'track', 'low'];
    if (rp.camT > 4.5) { rp.camT = 0; rp.auto = (rp.auto + 1) % seq.length; rp.spot = null; cam.snap = true; }
    mode = seq[rp.auto];
  }
  if (mode === 'chase') return chaseCam(dt, pos, F, N, N[1] < 0.5, pose.speed, 0);
  let eye, target = add(pos, mul(N, 0.8)), up = UP, fov = 60;
  if (mode === 'track') {
    const ahead = add(pos, mul(F, 25));
    if (!rp.spot || len(sub(rp.spot, pos)) > 60) {
      let best = null, bd = 1e9;
      for (const s of rp.spots) { const d = len(sub(s, ahead)); if (d < bd) { bd = d; best = s; } }
      rp.spot = best || add(pos, [10, 5, 10]);
    }
    eye = rp.spot; const d = len(sub(eye, pos)); fov = clamp(2 * Math.atan(7 / d) * 180 / Math.PI, 18, 70);
  } else if (mode === 'orbit') {
    rp.yaw += dt * 0.5;
    let offset = [Math.cos(rp.yaw) * 10, 3.5, Math.sin(rp.yaw) * 10];
    if (rp.from === 'board') {
      // Keep the lens over the recorded road surface and inside the curve of a loop.
      const height = dot(offset, N), across = sub(offset, mul(N, height));
      const radius = lerp(10, 5, smooth(0.1, 0.75, 1 - N[1]));
      offset = add(mul(across, Math.min(1, radius / Math.max(0.01, len(across)))), mul(N, Math.max(3.5, height)));
    }
    eye = add(pos, offset);
  } else if (mode === 'low') {
    eye = add(add(sub(pos, mul(F, 3.5)), mul(norm(cross(F, N)), 2.6)), mul(N, 0.5)); target = add(pos, mul(F, 6)); up = N; fov = 75;
  } else {   // free camera around the car
    eye = add(pos, [Math.cos(rp.yaw) * Math.cos(rp.pitch) * rp.dist, Math.sin(rp.pitch) * rp.dist + 1, Math.sin(rp.yaw) * Math.cos(rp.pitch) * rp.dist]);
    fov = 55;
  }
  cam.pos = eye; cam.target = target; cam.up = up; cam.fov = fov; cam.snap = false;
}
function updateCamera(dt, pos, F, N, speed) {
  const cam = G.cam, k = rate => cam.snap ? 1 : 1 - Math.exp(-dt * rate);
  let want, look, fov = 66;
  if (G.screen === 'race') return chaseCam(dt, pos, F, N, !!car.loop, speed, settings.camera);
  if (usesMenuGrid(G.screen)) {
    // Watch the grid from across the track, with the roof and the parked car
    // to the right of the menu. A shallow orbit keeps both in the frame.
    const start = G.trk.start, away = mul(start.r, -(G.world.standSide || 1));
    cam.orbit += dt * 0.10;
    const angle = 0.55 + 0.10 * Math.sin(cam.orbit);
    want = add(add(start.c, mul(away, 30 * Math.cos(angle))), mul(start.d, -30 * Math.sin(angle)));
    want[1] = start.y0 + 6.1 + 0.38 * Math.sin(cam.orbit * 0.7);
    look = add(start.c, mul(start.d, 3.45));
    look[1] = start.y0 + 2.55;
    fov = 60;
  } else if (G.screen === 'tracks' || G.screen === 'daily' || G.screen === 'challenges' || G.screen === 'party') {
    cam.orbit += dt * 0.1;
    const s = G.trk.start, side = G.world.standSide || 0;
    let dir;
    if (side) { const away = mul(s.r, -side), a = Math.sin(cam.orbit * 0.9) * 1.2; dir = [away[0] * Math.cos(a) + away[2] * Math.sin(a), 0, -away[0] * Math.sin(a) + away[2] * Math.cos(a)]; }
    else dir = [Math.cos(cam.orbit), 0, Math.sin(cam.orbit)];
    want = [s.c[0] + dir[0] * 30, s.y0 + 8 + Math.sin(cam.orbit * 0.7) * 2, s.c[2] + dir[2] * 30];
    look = [s.c[0], s.y0 + 2.5, s.c[2]]; fov = 60;
  } else if (G.screen === 'garage') {
    if (!garageManualOrbit) cam.orbit += dt * 0.14;
    const { aspect, portrait, distance, shiftX } = garageFrame();
    const arm = [Math.cos(cam.orbit), 0.29, Math.sin(cam.orbit)];
    look = add(pos, [0, 0.8, 0]); want = add(look, mul(arm, distance)); fov = 48;
    const backward = norm(arm), right = norm(cross(UP, backward)), up = cross(backward, right);
    const halfHeight = distance * len(arm) * Math.tan(fov * Math.PI / 360);
    // Truck the camera and its target together to keep the whole car inside the open part of the screen.
    const shift = portrait ? mul(up, -0.43 * halfHeight) : mul(right, -shiftX * halfHeight * aspect);
    want = add(want, shift); look = add(look, shift);
  } else if (G.screen === 'editor') {
    const ed = G.editor, trk = G.trk;
    let tgt;
    if (ed.all) { const ks = [...trk.occ.keys()].map(q => q.split(',').map(Number)); tgt = [(Math.min(...ks.map(q => q[0])) + Math.max(...ks.map(q => q[0]))) / 2 * S, 0, (Math.min(...ks.map(q => q[1])) + Math.max(...ks.map(q => q[1]))) / 2 * S]; }
    else tgt = ed.marker.pos;
    const dist = ed.all ? Math.max(ed.dist, 260) : ed.dist;
    look = tgt; fov = 55;
    want = add(tgt, [Math.cos(ed.yaw) * Math.cos(ed.pitch) * dist, Math.sin(ed.pitch) * dist, Math.sin(ed.yaw) * Math.cos(ed.pitch) * dist]);
  }
  const rate = G.screen === 'editor' ? 8 : 3;
  cam.pos = cam.snap ? want : lerp3(cam.pos, want, k(rate));
  cam.target = cam.snap ? look : lerp3(cam.target, look, k(rate * 2));
  cam.fov = fov; cam.up = UP; cam.snap = false;
}

// ---------------------------------------------------------------------
// Per-frame effects and HUD
// ---------------------------------------------------------------------
function effects(dt, M, speed) {
  const racing = G.screen === 'race' && G.race.state !== 'idle';
  const drifting = racing && car.grounded && !car.loop && Math.abs(car.vr) > 3.2 && speed > 6;
  const skidding = racing && car.grounded && !car.loop && (drifting || (car.braking && speed > 12));
  const info = G.carModel.info;
  const wet = G.world.theme.wet, slip = clamp((Math.abs(car.vr) - 3) / 12, 0, 1);
  for (let k = 0; k < 2; k++) {
    const w = info.wheels[2 + k], wp = xform(M, [w[0], 0.0, w[2]]);
    if (!skidding) { G.skidLast[k] = null; continue; }
    if (!G.skidLast[k]) { G.skidLast[k] = wp; continue; }
    if (len(sub(wp, G.skidLast[k])) > 0.6) { addSkid(G.skidLast[k], wp, car.visN, car.onIce ? [0.55, 0.7, 0.85] : [0.05, 0.05, 0.06]); G.skidLast[k] = wp; }
    if (drifting && !wet && Math.random() < dt * (10 + 28 * slip)) {
      const tint = car.onIce ? [0.81, 0.90, 1.0] : [0.87, 0.86, 0.84];
      spawn(add(wp, [0, 0.18, 0]), add(mul(car.vel, 0.15), [(Math.random() - 0.5) * 2, 0.9 + Math.random(), (Math.random() - 0.5) * 2]),
        car.onIce ? 0.4 : 0.75 + slip * 0.55, 0.3, 1.4 + slip * 0.7, tint, 0.15 + slip * 0.21, 0.5);
    }
  }
  if (car.impact > 0) {
    const impact = clamp(car.impact / 18, 0, 1);
    const tint = wet || car.onIce ? [0.81, 0.90, 1.0] : [0.87, 0.86, 0.84];
    for (const w of info.wheels) {
      const patch = xform(M, [w[0], 0.12, w[2]]);
      const outward = norm(sub(patch, car.pos));
      const spray = add(mul(car.vel, 0.12), add(mul(outward, 1.5 + 2.5 * impact), UP));
      spawn(patch, spray, 0.35 + slip * 0.4, 0.24, 1 + slip, tint, (wet ? 0.18 : 0.09) + slip * 0.16, 0.2);
    }
    G.cam.shake = Math.min(1, G.cam.shake + impact);
    sound.thud(Math.min(1, car.impact / 15));
    if (car.impact > 9 && slip > 0.2) sound.crunch(impact * slip);
    if (car.impact > 8) buzz(25);
    car.impact = 0;
  }
  if (racing && wet && car.grounded && !car.loop && speed > 14 && Math.random() < dt * (18 + 16 * slip)) {
    for (let k = 2; k < 4; k++) { const w = info.wheels[k], wp = xform(M, [w[0], 0.1, w[2] - 0.4]);
      spawn(wp, add(mul(car.vel, 0.25), [(Math.random() - 0.5) * 2, 1.2 + Math.random(), (Math.random() - 0.5) * 2]), 0.7, 0.35, 2.4, [0.85, 0.88, 0.92], 0.22, 0.4); }
  }
  if (car.onBoost && Math.random() < dt * 40) for (const e of info.exhaust) {
    spawn(xform(M, e), add(mul(car.vel, 0.6), [(Math.random() - 0.5), Math.random() * 0.5, (Math.random() - 0.5)]), 0.25, 0.25, 0.4, [1.8, 0.9, 0.25], 0.9);
  }
  G.smokeT += dt;
  if (G.smokeT > 0.35) { G.smokeT = 0; for (const p of G.world.smoke) spawn(p, [0.6 + Math.random() * 0.4, 1.6, 0.2], 4, 0.8, 2.6, [0.85, 0.85, 0.88], 0.35, 0.3); }
  updateParts(dt);
}
function updateHUD(speed) {
  const r = G.race, steps = r.state === 'finished' ? r.finishSteps : r.steps;
  ui.time.textContent = fmt(steps * DT);
  ui.cpNum.textContent = r.cps.size + '/' + G.trk.cpCount;
  [...ui.cpDots.children].forEach((d, k) => d.classList.toggle('on', k < r.cps.size));
  const kmh = speed * 3.6, shown = settings.units === 'mph' ? kmh * 0.6214 : kmh;
  ui.speedNum.textContent = Math.round(shown); ui.speedUnit.textContent = settings.units === 'mph' ? 'MPH' : 'KM/H';
  const on = Math.round(clamp(kmh / 300, 0, 1) * 24);
  [...ui.speedBar.children].forEach((d, k) => d.classList.toggle('on', k < on));
  ui.boost.classList.toggle('on', car.onBoost);
  const def = G.def;
  const firstCue = firstRaceCue(r);
  ui.target.parentNode.classList.toggle('firstRaceCue', !!firstCue);
  if (G.mode === 'ranked') ui.target.textContent = r.state === 'submitted' ? 'FINISHED' : 'RANKED 1v1';
  else if (firstCue) ui.target.textContent = firstCue;
  else if (r.state === 'ready') ui.target.textContent = keyName('gas').toUpperCase() + ' TO START';
  else if (G.challenge) ui.target.textContent = G.challenge.name + ' · ' + fmt(G.challenge.run.steps * DT);
  else if (G.mode === 'knockout') ui.target.textContent = Knockout.hudText();
  else if (def.medals) {
    const pb = G.best ? G.best.steps * DT : Infinity, next = [3, 2, 1, 0].find(q => pb > def.medals[q]);
    ui.target.innerHTML = next != null ? medalDot(next) + MEDAL_NAMES[next] + ' TARGET<b>' + fmt(def.medals[next]) + '</b>' : medalDot(0) + 'ALL MEDALS EARNED';
  } else ui.target.innerHTML = G.mode === 'party' ? 'PARTY RACE' : G.mode === 'tutorial' ? 'TRAINING' : 'TEST DRIVE';
  ui.hint.style.opacity = (G.mode !== 'ranked' && !r.firstRaceGuide && r.runs <= 1 && r.steps < 120 * 8 && activeInput === 'keyboard') ? 1 : 0;
  if (G.mode === 'endless') Endless.hud();
}

// ---------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------
function ghostFrom(b, steps, pinned = false) {
  if (!b || !b.frames || !b.frames.length || b.frames[0].length !== 9) return null;
  const fr = b.frames, every = b.every || GHOST_EVERY;
  // Pinned replays record tick 1 and then every N ticks, followed by the exact finish pose.
  const f = Math.max(0, steps - (pinned ? 1 : 0)) / every;
  const i0 = pinned && steps >= b.steps ? fr.length - 1 : Math.min(fr.length - 1, Math.floor(f));
  const i1 = Math.min(fr.length - 1, i0 + 1);
  const t = pinned && i1 === fr.length - 1 && i1 !== i0
    ? clamp((steps - (1 + i0 * every)) / Math.max(1, b.steps - (1 + i0 * every)), 0, 1)
    : clamp(f - i0, 0, 1);
  const a = fr[i0], c = fr[i1], L = k => lerp(a[k], c[k], t);
  return m4FU([L(0), L(1), L(2)], norm([L(3), L(4), L(5)]), norm([L(6), L(7), L(8)]));
}

setQuality(settings.quality);
checkRewards(true);
applyCar();
showScreen('menu');
// Brand-new players go straight into their first race (the guided Sunny Start) instead of a menu: web
// players decide within the first minute whether to stay. Returning players and challenge links (#ghost=)
// open the menu as before, and Esc still leads to it.
// It happens once: someone who only played Ranked or challenges is not sent back on every visit.
if (!stats.finishes && !stats.tutorialDone && !stats.autoStarted && !(stats.done && stats.done.length) &&
    !store.get(bestKey(TRACKS[0]), null) && !location.hash) {
  stats.autoStarted = true;
  store.set('stats', stats);
  startRace(TRACKS[0], 'campaign');
}
RushEconomy.ready.then(() => {
  checkChallenges(true);
  if (G.screen === 'challenges') refreshChallenges();
});
RushEconomy.subscribe(() => {
  if (G.screen === 'challenges') refreshChallenges();
  if (G.overlay === 'finish') refreshFinishTag();
});

// if the game runs slowly, lower the graphics by itself (only while Graphics is on AUTO)
const perf = { t: 0, n: 0, cool: 6 };
function watchFps(dt) {
  if (!settings.autoQuality || document.hidden || G.overlay) { perf.t = 0; perf.n = 0; return; }
  perf.t += dt; perf.n++;
  if (perf.t < 4) return;
  const fps = perf.n / perf.t; perf.t = 0; perf.n = 0;
  if (fps < 38 && settings.quality !== 'low' && G.time > perf.cool) {
    settings.quality = settings.quality === 'high' ? 'medium' : 'low';
    setQuality(settings.quality); store.set('settings', settings); perf.cool = G.time + 8;
    toast('Graphics set to ' + settings.quality.toUpperCase() + ' so the game runs smoothly');
  }
}
let acc = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  G.time += dt;
  const inp = readInput();
  const rp = G.replay;
  let pos, F, N, speed, spin = car.spin, steerVis = -car.steer * 0.42;
  if (G.screen === 'replay' && rp) {
    if (rp.playing && rp.length) { rp.t += dt * rp.speed; if (rp.t >= rp.length) { rp.t = rp.length; rp.playing = false; refreshReplayButtons(); } }
    const pose = replayPose(rp);
    pos = pose.pos; F = pose.F; N = pose.N; speed = pose.speed;
    spin = pose.spin;
    if (rp.length) SIM.t = rp.t;
    showReplayTime(rp);
    replayCam(dt, pose);
  } else {
    if (!G.race.paused && G.overlay !== 'codeBox') {
      acc += dt;
      let n = 0;
      const timedSteering = G.screen === 'race' && !G.overlay && !inputSuspended && activeInput !== 'pad';
      if (timedSteering && !steerEvents.length) simulatedSteer = inp.steer;
      while (acc >= DT && n < 30) {
        const start = now - acc * 1000;
        const steer = timedSteering ? steeringDuring(start, start + DT * 1000) : inp.steer;
        simStep(steer === inp.steer ? inp : { ...inp, steer }, start + DT * 1000);
        acc -= DT; n++;
      }
      if (n >= 30) acc = 0;
    }
    const a = G.race.paused ? 1 : acc / DT;
    pos = lerp3(car.prevPos, car.pos, a); F = norm(lerp3(car.prevF, car.visF, a)); N = norm(lerp3(car.prevN, car.visN, a));
    speed = len(car.vel);
    car.roll = lerp(car.roll, clamp(car.latAcc * 0.0016, -0.09, 0.09), 1 - Math.exp(-8 * dt));
    car.pitch = lerp(car.pitch, clamp(-car.longAcc * 0.0013, -0.05, 0.05), 1 - Math.exp(-8 * dt));
    updateCamera(dt, pos, F, N, speed);
  }
  const M = m4FU(pos, F, N);
  if (G.screen !== 'replay' && !G.race.paused) effects(dt, M, speed);
  const cam = G.cam;
  cam.shake *= Math.exp(-5 * dt); cam.rt += dt;
  const racingNow = G.screen === 'race' && G.race.state !== 'idle', liveRace = racingNow && !G.race.paused && !G.overlay;
  const t = cam.rt, nz = (a, b, c, o) => Math.sin(t * a + o) * 0.5 + Math.sin(t * b + o * 2.3) * 0.3 + Math.sin(t * c + o * 4.1) * 0.2;
  const rumble = liveRace && car.grounded ? (clamp((speed - 42) / 30, 0, 1) * 0.03 + cam.kick * 0.045) * (car.onIce ? 0.4 : 1) : 0;
  const farChase = racingNow && settings.camera === 0 && !car.loop;
  const sh = cam.shake * 0.4 + rumble;
  const verticalShake = farChase ? cam.shake * 0.12 + rumble : sh;
  const dip = racingNow ? mul(cam.up, car.susp * 0.55) : [0, 0, 0];
  if (farChase) dip[1] = cam.up[1] * car.susp * 0.25;
  const eye = add(add(cam.pos, dip), [nz(41, 23, 67, 0) * sh, nz(37, 29, 53, 1) * verticalShake, nz(31, 19, 61, 2) * sh]);
  const showCar = G.screen !== 'editor';
  const contactTrack = car.loop && G.screen !== 'replay' ? null : G.trk;
  const ghosts = [];
  if (G.screen === 'race' && G.mode === 'ranked') {
    const opponent = RankedRace.ghost(eye, cam.target);
    if (opponent) ghosts.push(opponent);
  }
  if (G.screen === 'race' && G.mode === 'knockout' && G.race.state !== 'idle') {
    const steps = G.race.state === 'finished' ? G.race.finishSteps : G.race.steps;
    Knockout.ghosts(ghosts, pos, steps + (G.race.state === 'running' && !G.race.paused ? acc / DT : 0), (run, at) => ghostFrom(run, at));
  }
  if (G.screen === 'race' && G.mode !== 'knockout' && (settings.ghost || G.challenge) && G.race.state !== 'idle') {
    const steps = G.race.state === 'finished' ? G.race.finishSteps : G.race.steps;
    const add1 = (b, tint) => {
      const pinned = G.challenge && b === G.rivalGhost;
      const clock = pinned && G.race.state === 'running' && !G.race.paused ? steps - 1 + acc / DT : steps;
      const gm = ghostFrom(b, clock, pinned); if (!gm) return;
      const d = len(sub([gm[12], gm[13], gm[14]], pos)), lk = b.car || [0, 0, 0];
      // Your own best-run ghost is invisible while it sits on top of your car (it blurred into it at the
      // start), then fades in. A rival's ghost stays visible beside you, as before.
      const a = b === G.best ? 0.45 * clamp((d - 3) / 6, 0, 1) : 0.45 * clamp((d - 1.5) / 5, 0.25, 1);
      if (a < 0.02) return;
      ghosts.push({ M: gm, a, model: carModelFor(lk[0], lk[1], lk[2], lk[3] || 0, lk[4] || 0), tint });
    };
    if (G.mode !== 'party') add1(G.best);
    if (G.rivalGhost) add1(G.rivalGhost, [2.1, 1.1, 0.6]);
  }
  let cursor = null;
  if (G.screen === 'editor') {
    const marker = G.editor.marker;
    cursor = { M: m4FU(add(marker.pos, [0, 0.8 + Math.sin(G.time * 4) * 0.3, 0]), marker.dir, UP), tint: [1, 1, 1] };
  }
  const carModel = usesMenuGrid(G.screen) ? G.menuCarModel
    : G.screen === 'replay' && rp ? rp.model : G.carModel;
  // glowing brake lights and boost flames
  const glows = [], night = !!(G.world && G.world.theme.night);
  let head = null;
  if (night && showCar) {
    head = { pos: xform(M, [0, 0.8, 2.6]), dir: norm(sub(F, mul(N, 0.12))), on: 1 };
    for (const hp of carModel.info.heads) {
      const p = xform(M, add(hp, [0, 0, 0.12]));
      glows.push({ p, size: 0.36, col: [1.0, 0.95, 0.82] }, { p, size: 1.3, col: [0.17, 0.16, 0.13] });
    }
    if (!racingNow) for (const tp of carModel.info.tails) {
      const p = xform(M, add(tp, [0, 0, -0.12]));
      glows.push({ p, size: 0.24, col: [0.6, 0.07, 0.04] }, { p, size: 0.6, col: [0.14, 0.01, 0.01] });
    }
  }
  if (racingNow && showCar) {
    const info = carModel.info, bodyUp = [0, car.susp, 0];
    const braking = (inp.brake > 0 && car.speed > 1) || car.braking || G.race.state === 'finished';
    if (night || braking) for (const tp of info.tails) {
      const p = xform(M, add(add(tp, bodyUp), [0, 0, -0.12]));
      if (braking) glows.push({ p, size: 0.3, col: [1.0, 0.3, 0.2] }, { p, size: 0.85, col: [0.26, 0.02, 0.015] });
      else glows.push({ p, size: 0.24, col: [0.6, 0.07, 0.04] }, { p, size: 0.6, col: [0.14, 0.01, 0.01] });
    }
    if (cam.kick > 0.25) for (const e of info.exhaust) {
      const f = cam.kick * (0.75 + Math.random() * 0.4);
      glows.push({ p: xform(M, add(e, [0, 0, -0.25])), size: 0.55 + f * 0.6, col: mul([1.0, 0.5, 0.12], f) });
      glows.push({ p: xform(M, add(e, [0, 0, -0.1])), size: 0.3, col: mul([0.35, 0.55, 1.0], f) });
    }
  }
  const streaks = liveRace && G.race.state === 'running' ? clamp((speed - 54) / 26, 0, 1) * 0.30 + cam.kick * 0.28 : 0;
  const vig = G.screen === 'race' ? 0.12 + cam.kick * 0.16 : 0.35;
  if (Math.abs(vig - (G.vigOp ?? -1)) > 0.02) { G.vigOp = vig; $('vig').style.opacity = vig.toFixed(2); }
  const peers = typeof online !== 'undefined' && G.screen === 'race' && G.mode === 'party' ? online.peerCars(dt) : [];
  if (G.mode === 'endless' && G.screen === 'race') Endless.frame(G.race.paused ? 0 : dt);
  G.pv = renderFrame({
    eye, target: cam.target, up: cam.up, fov: cam.fov, time: G.time, simTime: SIM.t, dt,
    flatMenuLight: usesMenuGrid(G.screen),
    shadowCenter: G.screen === 'editor' ? cam.target : pos,
    car: showCar ? { model: carModel, M, spin, steer: G.screen === 'replay' ? 0 : steerVis, roll: G.screen === 'replay' ? 0 : car.roll, pitch: G.screen === 'replay' ? 0 : car.pitch,
                     susp: racingNow ? car.susp : 0 } : null,
    ghosts, peers, contactTrack, cursor, glows, streaks, head,
  });
  if (G.screen === 'replay' && rp?.photoPending) { rp.photoPending = false; offerPhoto(rp, capturePNG()); }
  if (G.screen === 'race') updateHUD(speed);
  updateTips();
  watchFps(dt);
  if (typeof online !== 'undefined') online.tick(dt);
  sound.update(car.speed, inp.throttle && G.race.state === 'running', G.race.state === 'running' && car.grounded && !car.loop ? Math.abs(car.vr) : 0,
               G.screen === 'race' && !G.race.paused);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for testing from the browser console
window.game = { G, car, simStep, startRace, restart, respawn, act, addPiece, store, TRACKS, settings, stats, dailyDef, startReplay, onKey,
  touch, readInput, perf, TRAINING,
  unlockAll() { TRACKS.forEach(t => { if (!bestFor(t)) store.set(bestKey(t), { steps: Math.round(t.medals[3] / DT) - 1, splits: [], frames: [] }); }); } };
