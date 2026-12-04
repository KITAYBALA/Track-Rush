'use strict';
/* Track Rush — Endless Rush.
   The road comes in stages. Each stage is an ordinary generated track: its pieces rise into place
   ahead of the car and fall away behind it. Crossing a stage's finish gate carries the car, at
   full speed, through the start gate of the next stage. The shared car physics (also used by the
   Ranked server) is not changed. Everyone gets the same road on the same day. */
// The rules that decide the road and when it falls. Nothing here draws or plays sounds, so the online
// checker can drive a recorded run through the same stages (build-rush-server.mjs copies this block).
const EndlessCore = (() => {
  const WORLDS = ['valley', 'desert', 'snow', 'city'];
  // [pieces, weight, first stage it can appear in]
  const CHUNKS = [
    [['F'], 3, 1], [['F', 'F'], 2, 1], [['B', 'F'], 1.4, 1],
    [['RR', 'F'], 1.3, 1], [['LL', 'F'], 1.3, 1],
    [['U', 'G', 'v', 'F'], 0.9, 1], [['U', 'F', 'D', 'F'], 0.5, 1],
    [['RB', 'F'], 0.9, 2], [['LB', 'F'], 0.9, 2], [['B', 'F', 'O', 'F'], 0.6, 2],
    [['R', 'F'], 0.9, 3], [['L', 'F'], 0.9, 3], [['I', 'I', 'F'], 0.5, 3],
    [['B', 'J', 'G', 'G', 'F', 'F'], 0.5, 4], [['H', 'H', 'F'], 0.4, 4], [['WR', 'F'], 0.45, 4], [['WL', 'F'], 0.45, 4],
    [['U', 'U', 'G', 'v', 'v', 'F'], 0.45, 5], [['R', 'F', 'L', 'F'], 0.5, 5], [['L', 'F', 'R', 'F'], 0.5, 5],
  ];
  const worldOf = n => WORLDS[Math.floor((n - 1) / 2) % WORLDS.length];
  const piecesFor = n => Math.min(26, 12 + 2 * n);
  // How fast the collapse moves, as a share of the test driver's average speed on that stage.
  const paceFor = n => Math.min(0.9, 0.58 + 0.04 * (n - 1));
  // The collapse is never further than this behind the car, so it is always a threat.
  const gapFor = n => Math.max(42, 100 - 7 * (n - 1));
  const specs = new Map();

  function weightIn(chunk, world) {
    const [toks, w] = chunk;
    if (world === 'snow' && toks.includes('I')) return w * 3;
    if (world === 'desert' && toks.includes('G')) return w * 1.5;
    if (world === 'city' && (toks.includes('WR') || toks.includes('WL') || toks.includes('O'))) return w * 1.5;
    return w;
  }
  // A drivable stage: the same seed and stage number always give the same road.
  function generate(seed, n) {
    const key = seed + ':' + n;
    if (specs.has(key)) return specs.get(key);
    const world = worldOf(n), pool = CHUNKS.filter(c => c[2] <= n), total = pool.reduce((s, c) => s + weightIn(c, world), 0);
    const flat = toks => buildTrack(toks, { flatOccupancy: true });
    let spec = null;
    for (let attempt = 0; attempt < 60 && !spec; attempt++) {
      const rnd = rng(parseInt(hashStr(key + ':' + attempt), 36) % 1000000007);
      const pick = () => { let x = rnd() * total; for (const c of pool) { x -= weightIn(c, world); if (x <= 0) return c[0]; } return ['F']; };
      const toks = ['S', 'F', 'F'];
      let fails = 0;
      while (toks.length < piecesFor(n) && fails < 80) {
        const chunk = pick();
        if (flat(toks.concat(chunk)).errors.length) { fails++; continue; }
        toks.push(...chunk);
      }
      toks.push('F', 'E', 'F');
      const trk = flat(toks);
      if (trk.errors.length) continue;
      const test = raceSim(trk, { maxRespawns: 0, maxSecs: 120 });
      if (test.ok) spec = { n, world, code: toks.join(' '), time: test.time };
    }
    if (!spec) {
      const code = 'S F F RR F LL F B F F RR F LL F F E F';
      spec = { n, world, code, time: raceSim(flat(code), { maxRespawns: 0 }).time || 30 };
    }
    if (specs.size > 400) specs.clear();
    specs.set(key, spec);
    return spec;
  }
  // A stage's road: path lengths, and where each piece starts and ends along the path.
  function layout(spec) {
    const trk = buildTrack(spec.code, { flatOccupancy: true });
    const path = trk.path, cum = new Float64Array(path.length);
    for (let k = 1; k < path.length; k++) cum[k] = cum[k - 1] + len(sub(path[k].p, path[k - 1].p));
    const ranges = new Map();
    let point = 0, tile = 0;
    trk.toks.forEach((tok, i) => {
      if (DECOS.has(tok) || tok === 'v' || tok === '^') return;
      const count = tok === 'O' ? 32 : TURNS[tok] ? (TURNS[tok].wide ? 16 : 8) : 4;
      const t = trk.tiles[tile];
      if (t && t.idx === i) { ranges.set(t, [cum[point], cum[Math.min(point + count, cum.length - 1)]]); tile++; }
      point += count;
    });
    const finishTile = trk.tiles.find(t => t.type === 'finish');
    const [f0, f1] = ranges.get(finishTile);
    const order = trk.tiles.slice().sort((a, b) => ranges.get(a)[1] - ranges.get(b)[1]);
    return { spec, trk, cum, ranges, order, length: (f0 + f1) / 2,
             front: -Infinity, idx: 0, time: 0, nextFall: 0,
             speed: (f0 + f1) / 2 / spec.time * paceFor(spec.n) };
  }
  function newRun(date) {
    return { seed: 'endless:' + date, date, stageNo: 1, base: 0, best: 0, started: false, over: false, next: null, stagesCleared: 0 };
  }
  // Distance along the path: the nearest path point, then along its segment.
  function progress(st, p) {
    const path = st.trk.path;
    let bi = st.idx, bd = Infinity;
    for (let k = Math.max(0, st.idx - 12); k < Math.min(path.length - 1, st.idx + 40); k++) {
      const q = path[k].p, d = Math.hypot(q[0] - p[0], q[2] - p[2]) + Math.abs(q[1] - p[1]) * 0.5;
      if (d < bd) { bd = d; bi = k; }
    }
    st.idx = bi;
    const a = path[bi].p, b = path[bi + 1].p, seg = sub(b, a), segLen = len(seg) || 1;
    return st.cum[bi] + clamp(dot(sub(p, a), seg) / segLen, 0, segLen);
  }
  // One physics step (120 a second) while the run is live: the distance, and the pieces that fall now.
  function advance(run, pos, onFall) {
    const st = run.stage;
    run.started = true;
    const s = progress(st, pos);
    run.best = Math.max(run.best, run.base + s);
    st.time += DT;
    if (st.time > (st.grace || 0)) st.front = Math.max(st.front === -Infinity ? s - gapFor(run.stageNo) : st.front, st.front + st.speed * DT);
    st.front = Math.max(st.front, s - gapFor(run.stageNo));
    st.carS = s;
    while (st.nextFall < st.order.length && st.ranges.get(st.order[st.nextFall])[1] <= st.front) {
      const t = st.order[st.nextFall++];
      for (const list of st.trk.cells.values()) {
        const at = list.indexOf(t);
        if (at >= 0) list.splice(at, 1);
      }
      if (onFall) onFall(st, t);
    }
  }
  // The car crossed a stage's finish gate: it keeps its speed and pose, now relative to the next start gate.
  // Returns the same change of place for anything else that should come along (the camera).
  function carry(car, gate, start) {
    const origin = [gate.c[0], gate.y0, gate.c[2]];
    const toLocal = v => [dot(v, gate.r), v[1], dot(v, gate.d)];
    const pt = p => toLocal(sub(p, origin));
    const o2 = [start.c[0], start.y0, start.c[2]];
    const toWorld = v => add(add(mul(start.r, v[0]), [0, v[1], 0]), mul(start.d, v[2]));
    const wp = v => add(o2, toWorld(v));
    const saved = { pos: pt(car.pos), prevPos: pt(car.prevPos), vel: toLocal(car.vel), n: toLocal(car.n), visN: toLocal(car.visN),
      visF: toLocal(car.visF), prevN: toLocal(car.prevN), prevF: toLocal(car.prevF) };
    car.pos = wp(saved.pos); car.prevPos = wp(saved.prevPos); car.vel = toWorld(saved.vel);
    car.n = toWorld(saved.n); car.visN = toWorld(saved.visN); car.visF = toWorld(saved.visF);
    car.prevN = toWorld(saved.prevN); car.prevF = toWorld(saved.prevF);
    car.yaw += Math.atan2(start.d[0], start.d[2]) - Math.atan2(gate.d[0], gate.d[2]);
    return { point: p => wp(pt(p)), direction: v => toWorld(toLocal(v)) };
  }
  // Count the cleared stage and set up the next one around the car's new place.
  function enter(run, next, car) {
    run.base += run.stage.length;
    run.stagesCleared++;
    run.stageNo++;
    run.next = null;
    run.stage = next;
    next.carS = progress(next, car.pos);
    next.front = next.carS - gapFor(run.stageNo);
  }
  // A run ends when the car has dropped this far below the lowest piece of road.
  const FALL_DEPTH = 12;
  return { WORLDS, generate, layout, newRun, progress, advance, carry, enter, gapFor, FALL_DEPTH };
})();

const Endless = (() => {
  const RISE_FROM = 175, RISE_TO = 95;   // pieces drop into place from the sky between these distances ahead
  const DUST = { valley: [0.56, 0.49, 0.40], desert: [0.88, 0.70, 0.50], snow: [0.93, 0.95, 0.98], city: [0.45, 0.46, 0.50] };
  const { generate, progress } = EndlessCore;
  let run = null;

  // A stage ready to drive: the road from EndlessCore, plus the scenery and the falling-piece animation.
  function build(spec) {
    const st = EndlessCore.layout(spec), trk = st.trk;
    const def = { id: 'endless-' + spec.n, endless: true, stage: spec.n, world: spec.world, code: spec.code,
                  name: 'Stage ' + spec.n + ' · ' + THEMES[spec.world].name };
    const cond = { time: spec.world === 'city' ? 'night' : 'day', weather: 'clear' };
    const world = buildWorld(trk, spec.world, { cond, endless: true });
    def.endlessTrack = trk; def.endlessWorld = world;   // loadTrack uses these instead of building its own
    for (const t of trk.tiles) {
      t.pivot = t.kind === 'arc' ? arcPoint(t, 0.5) : [t.c[0], t.y0, t.c[2]];
      t.fallM = null; t.fallT = -1; t.spin = (t.idx % 2 ? 1 : -1) * (0.25 + (t.idx % 3) * 0.08);
    }
    return Object.assign(st, { def, world });
  }

  function startRun() {
    run = EndlessCore.newRun(dayString());
    run.stage = build(generate(run.seed, 1));
    run.stage.grace = 3;
    return run.stage.def;
  }
  function prepareNext() {
    if (!run || run.over || run.next) return;
    const seed = run.seed, n = run.stageNo + 1, current = run;
    setTimeout(() => {
      if (run !== current || run.over) return;
      const spec = generate(seed, n);
      setTimeout(() => { if (run === current && !run.over && !run.next) run.next = build(spec); }, 250);
    }, 350);
  }
  function pointAt(st, s) {
    const path = st.trk.path, cum = st.cum;
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const a = path[k].p, b = path[k + 1].p, u = clamp((s - cum[k]) / Math.max(0.001, cum[k + 1] - cum[k]), 0, 1);
    return { p: lerp3(a, b, u), d: norm(sub(b, a)) };
  }

  // A piece broke away: it starts to fall, with a burst of dust from the broken edge.
  function collapse(st, t) {
    t.fallT = 0;
    const tint = DUST[st.spec.world] || DUST.valley;
    for (let k = 0; k < 7; k++) {
      const q = add(t.pivot, [(Math.random() - 0.5) * 16, 0.2, (Math.random() - 0.5) * 16]);
      spawn(q, [(Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 3], 1.0, 0.8, 1.8, tint, 0.22, 0.4);
    }
    const near = len(sub(t.pivot, car.pos));
    if (near < 70) { sound.thud(clamp(1 - near / 70, 0.15, 0.8)); G.cam.shake = Math.min(1, G.cam.shake + 0.25 * (1 - near / 70)); }
  }

  // One physics step (120 a second) while the run is live.
  function tick() { EndlessCore.advance(run, car.pos, collapse); }

  // Once a frame: pieces ahead rise into place, collapsed pieces fall, and dust marks the edge.
  function frame(dt) {
    if (!run || !run.stage) return;
    const st = run.stage, carS = st.carS ?? 0;
    for (const t of st.trk.tiles) {
      if (t.fallT >= 0) {
        if (t.fallT > 4) continue;
        t.fallT += dt;
        // a slow start, then faster: the piece stays in sight while it tips over and drops away
        const drop = 7 * t.fallT * t.fallT + 0.6 * t.fallT, c = t.pivot;
        const tilt = t.spin * 2.2 * t.fallT;
        t.fallM = m4mul(m4T(c[0], c[1] - drop, c[2]), m4mul(t.idx % 2 ? m4Rx(tilt) : m4Rz(tilt), m4T(-c[0], -c[1], -c[2])));
        continue;
      }
      // The next piece to go trembles for a moment before it breaks away.
      const toFall = st.ranges.get(t)[1] - st.front;
      if (st.front > -Infinity && toFall < 7 && toFall > 0) {
        const j = 0.18 * (1 - toFall / 7);
        t.fallM = m4T((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j);
        continue;
      }
      // Pieces ahead come down from the sky and settle into place, tipping level as they land.
      const ahead = st.ranges.get(t)[0] - carS;
      const u = clamp((ahead - RISE_TO) / (RISE_FROM - RISE_TO), 0, 1), c = t.pivot;
      t.fallM = u > 0 ? m4mul(m4T(c[0], c[1] + 42 * u * u, c[2]), m4mul(t.idx % 2 ? m4Rz(0.35 * u * t.spin * 3) : m4Rx(0.35 * u * t.spin * 3),
        m4T(-c[0], -c[1], -c[2]))) : null;
    }
    // A low rumble when the collapse is close behind.
    const behind = carS - st.front;
    if (dt > 0 && G.race.state === 'running' && behind < 40 && (st.rumble = (st.rumble || 0) - dt) <= 0) {
      st.rumble = 0.18 + behind / 120;
      sound.thud(clamp(1 - behind / 40, 0.12, 0.6));
      G.cam.shake = Math.min(1, G.cam.shake + 0.08 * (1 - behind / 40));
    }
    if (st.front > -Infinity && behind < 160 && Math.random() < dt * 12) {
      const { p, d } = pointAt(st, Math.max(0, st.front)), side = rightOf(d);
      const q = add(add(p, mul(side, (Math.random() - 0.5) * W)), [0, 0.3, 0]);
      spawn(q, [(Math.random() - 0.5) * 2, 1.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2], 0.9, 0.7, 1.6, DUST[st.spec.world] || DUST.valley, 0.2, 0.4);
    }
  }

  // The car crossed this stage's finish gate: carry it into the next stage's start gate.
  function stageClear(gate) {
    const next = run.next || build(generate(run.seed, run.stageNo + 1));
    const moved = EndlessCore.carry(car, gate, next.trk.start);
    G.cam.pos = moved.point(G.cam.pos); G.cam.target = moved.point(G.cam.target); G.cam.up = moved.direction(G.cam.up);
    EndlessCore.enter(run, next, car);
    G.def = next.def; G.trk = next.trk; G.world = next.world;
    setWorld(G.world);
    clearSkids(); parts.length = 0; G.skidLast = [null, null];
    ui.trackLabel.textContent = next.def.name;
    showSplit('STAGE ' + run.stageNo + ' · ' + THEMES[next.spec.world].name.toUpperCase(), 'good', 2600);
    sound.chime(true); flash(); buzz(30);
    const award = typeof RushEconomy.awardCoins === 'function' ? RushEconomy.awardCoins(4 + run.stageNo) : null;
    if (award) award.then(result => { if (result.ok) run && (run.coins = (run.coins || 0) + result.coins); });
    prepareNext();
  }

  function fell() {
    const r = G.race;
    if (!run || run.over) return;
    run.over = true;
    r.state = 'finished'; r.finishSteps = r.steps; r.lastRun = null;   // the car falls on until it hits the ground
    const meters = Math.floor(run.best), dayKey = 'endless.best.' + run.date;
    const dayBest = store.get(dayKey, 0), allBest = store.get('endless.best', 0);
    if (meters > dayBest) store.set(dayKey, meters);
    if (meters > allBest) store.set('endless.best', meters);
    stats.endlessRuns = (stats.endlessRuns || 0) + 1;
    stats.endlessBest = Math.max(stats.endlessBest || 0, meters);
    saveStats(); checkChallenges(); dayBonus();
    if (typeof online !== 'undefined' && online.submitEndless) online.submitEndless({ date: run.date, meters, car: r.look.slice(),
      handlingVersion: r.handlingVersion ?? HANDLING_VERSION, steps: r.steps,
      drive: { v: 1, inputs: r.inputs.slice(), respawns: [], countdown: !!r.countdownRun, rain: false } });
    sound.thud(1); G.cam.shake = 1; buzz(60);
    $('finishHeading').textContent = 'Distance';
    ui.finTime.textContent = distanceText(meters);
    ui.finMedal.textContent = 'STAGE ' + run.stageNo + ' · ' + THEMES[run.stage.spec.world].name.toUpperCase();
    $('finMedalGap').textContent = '';
    ui.finPB.textContent = meters > dayBest ? (dayBest ? 'NEW BEST TODAY  +' + distanceText(meters - dayBest) : 'FIRST RUN TODAY')
      : 'BEST TODAY ' + distanceText(dayBest);
    ui.finPB.className = meters > dayBest ? 'good' : '';
    $('finSector').textContent = 'All-time best ' + distanceText(Math.max(meters, allBest));
    const coins = run.coins || 0;
    ui.finUnlock.textContent = coins ? '+' + coins + ' coins · ' + run.stagesCleared + ' stage' + (run.stagesCleared === 1 ? '' : 's') + ' cleared' : '';
    $('retryBtn').firstElementChild.textContent = 'RUSH AGAIN · R';
    ui.nextBtn.classList.add('hidden'); $('shareBtn').classList.add('hidden'); $('ghostShareBtn').classList.add('hidden');
    $('finReplayBtn').classList.add('hidden'); $('finBoardBtn').classList.remove('hidden');
    ui.finMenuBtn.firstElementChild.textContent = 'ALL RACES · ESC';
    setTimeout(() => { if (G.mode === 'endless' && G.screen === 'race' && run?.over && !G.overlay) showOverlay('finish'); }, 1100);
  }

  // The car hit the ground after falling: dust and a heavy thud.
  function landed() {
    const tint = DUST[run?.stage?.spec.world] || DUST.valley;
    for (let k = 0; k < 12; k++) spawn(add(car.pos, [(Math.random() - 0.5) * 4, 0.3, (Math.random() - 0.5) * 4]),
      [(Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6], 1.2, 1.0, 2.6, tint, 0.3, 0.3);
    sound.thud(1); sound.crunch(0.8); G.cam.shake = 1; buzz(40);
  }
  const distanceText = m => m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m';
  function hud() {
    const st = run?.stage;
    if (!st) return;
    const meters = Math.floor(run.best), behind = st.front > -Infinity ? Math.max(0, (st.carS ?? 0) - st.front) : null;
    ui.time.textContent = distanceText(meters);
    const today = store.get('endless.best.' + run.date, 0);
    ui.target.textContent = today ? 'BEST TODAY ' + distanceText(today) : 'GO AS FAR AS YOU CAN';
    $('cpLabel').textContent = 'COLLAPSE';
    ui.cpNum.textContent = behind == null ? '—' : Math.round(behind) + ' m';
    ui.cpNum.parentNode.parentNode.classList.toggle('danger', behind != null && behind < 22);
  }

  return Object.freeze({
    startRun, tick, frame, stageClear, fell, landed, hud, distanceText,
    get active() { return !!run && G.mode === 'endless'; },
    get needsFreshRun() { return !run || run.started || run.over; },
    get bestToday() { return store.get('endless.best.' + dayString(), 0); },
    get bestEver() { return store.get('endless.best', 0); },
    clear() { run = null; },
    _run: () => run, _generate: generate,
  });
})();
window.Endless = Endless;

function startEndless() {
  if (G.mode === 'ranked') return;
  startRace(Endless.startRun(), 'endless');
}
