'use strict';
/* Track Rush — Knockout.
   You race up to 20 ghosts on a campaign track: real players' recorded runs from the leaderboard
   when there are some, and computer drivers (clearly named CPU) for the rest. At every checkpoint
   the slowest drivers are knocked out. Survive to the finish and win. */
const Knockout = (() => {
  const FIELD = 20, FINALISTS = 4;
  const BOT_NAMES = ['Pebble', 'Turbo', 'Ziggy', 'Comet', 'Dash', 'Nova', 'Rusty', 'Blitz', 'Kiwi', 'Mango',
    'Rocket', 'Pixel', 'Sprocket', 'Bolt', 'Juno', 'Echo', 'Taco', 'Frost', 'Ember', 'Gizmo'];
  const BOT_LOOKS = [[0, 0, 0], [1, 5, 1], [2, 2, 1], [3, 10, 0], [0, 4, 2], [1, 7, 3], [2, 13, 2], [3, 3, 1]];
  let round = null, preparing = false;

  // A computer driver: the test autopilot with a cornering scale. Slower drivers also hesitate: they
  // lift off the gas for a moment every couple of seconds (never just before a jump). Records a ghost.
  function botRun(def, trk, k, skill) {
    const look = BOT_LOOKS[k % BOT_LOOKS.length].slice(), c = newCar(look[0]);
    placeCar(c, trk.start, S * 0.3);
    const keep = SIM.t, st = { idx: 0 }, frames = [], splits = [], order = [], cps = new Set();
    const pose = () => { const q = v => Math.round(v * 100) / 100, a = c.pos, b = c.visF, n = c.visN;
      return [q(a[0]), q(a[1]), q(a[2]), q(b[0]), q(b[1]), q(b[2]), q(n[0]), q(n[1]), q(n[2])]; };
    let steps = 0, lastCp = null;
    try {
      while (steps < 150 / DT) {
        SIM.t = steps * DT;
        const inp = autopilot(c, trk, st, { speedScale: skill.scale });
        const cycle = (steps * DT + k * 0.37) % 2.2;
        if (cycle < skill.lift && !jumpAhead(trk, st.idx)) inp.throttle = 0;
        physics(c, trk, inp);
        if (steps % GHOST_EVERY === 0) frames.push(pose());
        steps++;
        for (const t of gatesAt(trk, c.pos)) {
          if (t.type === 'cp' && !cps.has(t)) { cps.add(t); lastCp = t; splits.push(steps); order.push(t.idx); }
          if (t.type === 'finish' && cps.size >= trk.cpCount) {
            frames.push(pose());
            return { name: 'CPU ' + BOT_NAMES[k % BOT_NAMES.length], real: false,
              run: { steps, every: GHOST_EVERY, frames, splits, splitOrder: order, car: look } };
          }
        }
        if (c.pos[1] < trk.minY - 12 && !c.loop) {
          if (lastCp) placeCar(c, lastCp, checkpointRunup(trk, lastCp)); else placeCar(c, trk.start, S * 0.3);
          let bi = 0, bd = Infinity;
          trk.path.forEach((q, i) => { const d = len(sub(q.p, c.pos)); if (d < bd) { bd = d; bi = i; } });
          st.idx = bi;
        }
      }
    } finally { SIM.t = keep; }
    return null;
  }

  // Gaps, jump pads and loops need speed: computer drivers keep the gas down approaching one.
  function jumpAhead(trk, idx) {
    if (!trk.jumpPoints) {
      trk.jumpPoints = new Set();
      let point = 0;
      trk.toks.forEach(tok => {
        if (DECOS.has(tok) || tok === 'v' || tok === '^') return;
        const count = tok === 'O' ? 32 : TURNS[tok] ? (TURNS[tok].wide ? 16 : 8) : 4;
        if (tok === 'G' || tok === 'O' || tok === 'J' || tok === 'U') for (let k = Math.max(0, point - 12); k < point + count; k++) trk.jumpPoints.add(k);
        point += count;
      });
    }
    return trk.jumpPoints.has(idx);
  }

  // When a recorded run crosses each checkpoint (frames are a few steps apart, so find the crossing).
  function crossings(trk, run) {
    if (run.splits && run.splitOrder) return run.splitOrder.map((idx, i) => [idx, run.splits[i]]);
    const gates = trk.triggers.filter(t => t.type === 'cp'), out = [], seen = new Set(), every = run.every || GHOST_EVERY;
    for (let i = 1; i < run.frames.length; i++) {
      const a = run.frames[i - 1], b = run.frames[i];
      for (const g of gates) {
        if (seen.has(g)) continue;
        const along = p => (p[0] - g.c[0]) * g.d[0] + (p[2] - g.c[2]) * g.d[2];
        const side = p => Math.abs((p[0] - g.c[0]) * g.r[0] + (p[2] - g.c[2]) * g.r[2]);
        const ua = along(a), ub = along(b);
        if (ua < 0 && ub >= 0 && side(b) <= W / 2 + 2 && b[1] >= g.y0 - 3 && b[1] <= g.y0 + 10) {
          seen.add(g); out.push([g.idx, Math.round((i - 1 + ua / (ua - ub)) * every)]);
        }
      }
    }
    return out;
  }

  function pickTrack() {
    const open = TRACKS.filter((t, k) => unlocked(k) && (t.code.match(/\bC\b/g) || []).length >= 2);
    const pool = open.length ? open : [TRACKS[0]];
    let def = pool[Math.floor(Math.random() * pool.length)];
    if (round && pool.length > 1 && def === round.def) def = pool[(pool.indexOf(def) + 1) % pool.length];
    return def;
  }

  const botCache = new Map();   // track id -> computer drivers already simulated this session
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));
  // Twenty computer drivers from very slow to quick: a first-timer and a fast player both have
  // someone to beat. Simulated one at a time so the page stays responsive.
  async function computerField(def, trk) {
    if (botCache.has(def.id)) return botCache.get(def.id);
    const bots = [];
    for (let k = 0; k < FIELD; k++) {
      const u = k / (FIELD - 1);
      const bot = botRun(def, trk, k, { scale: 0.62 + 0.46 * u, lift: 1.6 * Math.pow(1 - u, 1.5) });
      if (bot) bots.push(bot);
      if (k % 4 === 3) { toast('Lining up the grid… ' + (k + 1) + '/' + FIELD); await pause(); }
    }
    botCache.set(def.id, bots);
    return bots;
  }

  async function start() {
    if (preparing || G.mode === 'ranked') return;
    preparing = true;
    toast('Finding rivals…');
    try {
      const def = pickTrack(), trk = buildTrack(def.code), mine = bestFor(def);
      await pause();
      // Ask for real players' runs first, then simulate computer drivers while the network answers.
      const asking = typeof online !== 'undefined' && online.knockoutRivals
        ? online.knockoutRivals(def, 8, mine?.steps || null).catch(() => []) : Promise.resolve([]);
      const bots = await computerField(def, trk);
      const real = (await asking).slice(0, FIELD);
      // Real players replace computer drivers, spread across the field.
      const keep = FIELD - real.length, step = bots.length / Math.max(1, keep);
      const cpus = Array.from({ length: Math.min(keep, bots.length) }, (_, i) => bots[Math.floor(i * step)]);
      const rivals = real.concat(cpus);
      for (const r of rivals) if (!r.times) r.times = new Map(crossings(trk, r.run));
      round = { def, rivals, cpCount: trk.cpCount };
      G.trackIdx = TRACKS.indexOf(def);
      preparing = false;
      if (G.screen === 'race' && G.mode !== 'knockout') return;   // the player started something else meanwhile
      startRace(def, 'knockout');
      toast('Knockout on ' + def.name + ' · ' + (real.length ? real.length + ' players and ' : '') + cpus.length + ' CPU drivers');
    } catch (e) {
      preparing = false;
      toast('Could not start a knockout round. Try again.', true);
    }
  }

  // Called by restart(): the same round again, everyone back on the grid.
  function reset() {
    if (!round) return;
    round.alive = new Set(round.rivals);
    round.out = new Map();   // rival -> time it was knocked out (for the fade)
    round.passed = 0; round.over = false; round.place = null; round.youOut = false;
  }

  function remainingGates() { return round.cpCount - round.passed + 1; }   // checkpoints left plus the finish

  // You crossed a checkpoint at `steps`. Rank everyone still in at this checkpoint, knock out the slowest.
  function checkpoint(gate, steps) {
    if (!round || round.over) return;
    round.passed++;
    const field = [...round.alive].map(r => ({ r, t: r.times.get(gate.idx) ?? Infinity }));
    field.push({ r: null, t: steps });
    field.sort((a, b) => a.t - b.t || (a.r === null ? -1 : b.r === null ? 1 : 0));
    const cut = Math.max(0, Math.round((field.length - FINALISTS) / Math.max(1, remainingGates())));
    const place = field.findIndex(e => e.r === null) + 1;
    if (cut && place > field.length - cut) { knockedOut(place, field.length); return; }
    const gone = field.slice(field.length - cut).map(e => e.r).filter(Boolean);
    for (const r of gone) { round.alive.delete(r); round.out.set(r, steps); }
    showSplit((cut ? cut + ' KNOCKED OUT · ' : '') + 'YOU’RE ' + ordinal(place) + ' OF ' + field.length, place <= 3 ? 'good' : 'info', 2600);
  }

  function knockedOut(place, of) {
    const r = G.race;
    round.over = true; round.youOut = true; round.place = place;
    r.state = 'finished'; r.finishSteps = r.steps; r.lastRun = null;
    sound.thud(1); buzz(50);
    showSplit('KNOCKED OUT', 'bad', 3000);
    dayBonus();
    const coins = 3 * Math.max(0, round.passed - 1);
    if (coins) RushEconomy.awardCoins(coins);
    $('finishHeading').textContent = 'Knockout';
    ui.finTime.textContent = ordinal(place) + ' of ' + of;
    ui.finMedal.textContent = 'KNOCKED OUT AT CHECKPOINT ' + round.passed;
    $('finMedalGap').textContent = '';
    ui.finPB.textContent = 'Be faster at the checkpoints to stay in.'; ui.finPB.className = '';
    $('finSector').textContent = round.def.name;
    ui.finUnlock.textContent = coins ? '+' + coins + ' coins' : '';
    $('retryBtn').firstElementChild.textContent = 'TRY AGAIN · R';
    ui.nextBtn.classList.remove('hidden'); ui.nextBtn.firstElementChild.textContent = 'NEW ROUND · N';
    $('shareBtn').classList.add('hidden'); $('ghostShareBtn').classList.add('hidden'); $('finReplayBtn').classList.add('hidden'); $('finBoardBtn').classList.add('hidden');
    ui.finMenuBtn.firstElementChild.textContent = 'ALL RACES · ESC';
    setTimeout(() => { if (G.mode === 'knockout' && G.screen === 'race' && round?.youOut && !G.overlay) showOverlay('finish'); }, 1400);
  }

  // Called from finish() after the normal result is filled in: show your place among the finalists.
  function finished(result) {
    if (!round) return;
    round.over = true;
    const field = [...round.alive].map(r => r.run.steps).concat(result.steps).sort((a, b) => a - b);
    const place = field.indexOf(result.steps) + 1;
    round.place = place;
    const coins = [40, 25, 15, 10][place - 1] || 5;
    RushEconomy.awardCoins(coins);
    $('finishHeading').textContent = 'Knockout';
    ui.finMedal.textContent = place === 1 ? 'YOU WON THE KNOCKOUT!' : ordinal(place) + ' OF ' + field.length + ' FINALISTS';
    ui.finUnlock.textContent = [ui.finUnlock.textContent, '+' + coins + ' coins'].filter(Boolean).join(' · ');
    $('retryBtn').firstElementChild.textContent = 'TRY AGAIN · R';
    ui.nextBtn.classList.remove('hidden'); ui.nextBtn.firstElementChild.textContent = 'NEW ROUND · N';
    ui.finMenuBtn.firstElementChild.textContent = 'ALL RACES · ESC';
    if (place === 1) sound.cheer(1);
  }

  // Ghost cars to draw this frame. Knocked-out drivers fade away over half a second.
  function ghosts(list, pos, steps, frameNow) {
    if (!round) return;
    for (const r of round.rivals) {
      const outAt = round.out?.get(r);
      let fade = 1;
      if (outAt != null) { fade = 1 - (steps - outAt) * DT * 2; if (fade <= 0) continue; }
      const gm = frameNow(r.run, steps);
      if (!gm) continue;
      const d = len(sub([gm[12], gm[13], gm[14]], pos)), lk = r.run.car || [0, 0, 0];
      const a = 0.42 * clamp((d - 1.5) / 5, 0.22, 1) * fade;
      if (a < 0.02) continue;
      list.push({ M: gm, a, model: carModelFor(lk[0], lk[1], lk[2], lk[3] || 0, lk[4] || 0),
        tint: outAt != null ? [2.2, 0.5, 0.4] : r.real ? [0.9, 1.6, 2.2] : null });
    }
  }

  function hudText() {
    if (!round) return '';
    return round.over ? 'KNOCKOUT' : 'KNOCKOUT · ' + (round.alive.size + 1) + ' LEFT';
  }

  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH');
  return Object.freeze({ start, reset, checkpoint, finished, ghosts, hudText,
    get active() { return !!round && G.mode === 'knockout'; }, get out() { return !!round?.youOut; },
    clear() { round = null; }, _round: () => round, _botRun: botRun });
})();
window.Knockout = Knockout;
