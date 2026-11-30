'use strict';

// Only controls leave this driver. The match service runs the same fixed-step
// simulation, owns the official finish and returns the other driver's pose.
const RankedRace = (() => {
  const hz = 120, batchTicks = 18, maxBatch = 360, maxStepsPerFrame = 24, backlog = 960;
  let current = null;
  function resumeInputClock() {
    if (current && !document.hidden) current.inputSince = performance.now();
  }
  window.addEventListener('focus', resumeInputClock);
  document.addEventListener('visibilitychange', resumeInputClock);

  function start(match, io) {
    if (current) return current.match.id === match?.id;
    const me = match?.players?.find(p => p.id === io?.selfId);
    const def = TRACKS.find(t => t.id === match?.trackId);
    if (!def || def.code !== match.code || def.world !== match.world || !me ||
        !['countdown', 'racing'].includes(match.status) || me.status !== 'racing' || me.steps !== 0 ||
        match.handlingVersion !== RankedSim.version || match.carClass !== 0 ||
        !Number.isFinite(match.startAt) || !Number.isFinite(match.deadline) ||
        io.serverNow() > match.startAt + 8000) return false;

    const sim = RankedSim.create(def.code, match.handlingVersion, match.carClass);
    const started = performance.now(), goAt = started + (match.startAt - io.serverNow());
    current = { match, io, sim, goAt, ack: 0, pending: [], batch: null, sending: null, leaving: false,
      offline: false, retryAt: 0, countdown: null, opponent: null,
      frame: null, remaining: 0, sampledThrough: 0, inputSince: started, sampled: new Map() };
    G.mode = 'ranked'; G.challenge = null;
    // The mesh can be any equipped car. The shared simulation below supplies
    // the standard Ranked handling for every body.
    G.race.look = validCarLook(me.look) ? me.look.slice() : equippedRaceLook();
    G.carModel = carModelFor(...G.race.look);
    loadTrack(def, { cond: { time: def.world === 'city' ? 'night' : 'day', weather: 'clear' } }, sim.track);
    Object.assign(car, sim.car);
    sim.car = car;
    showScreen('race');
    Object.assign(G.race, { state: 'countdown', paused: false, runs: 1, cps: sim.checkpoints, splits: sim.splits,
      finishSteps: 0, firstRaceGuide: null, lastRun: null });
    SIM.t = 0;
    releaseDrivingInput();
    showSplit('', '');
    ui.trackLabel.textContent = def.name.toUpperCase() + ' · ' + car.cls.name + ' CAR';
    ui.cpDots.innerHTML = '';
    for (let i = 0; i < sim.order.length; i++) ui.cpDots.appendChild(document.createElement('i'));
    update(match);
    countdown(current, performance.now() - current.goAt);
    return true;
  }

  function countdown(session, elapsed) {
    const remaining = Math.ceil(-elapsed / 1000);
    const label = remaining > 0 ? String(remaining) : 'GO!';
    if (session.countdown === label) return;
    session.countdown = label;
    showCountdown(label);
    sound.beep(remaining > 0 ? 440 : 880, remaining > 0 ? 0.14 : 0.35);
    if (remaining <= 0) G.race.state = 'running';
  }

  function end(session) {
    if (current !== session) return;
    current = null;
    G.mode = 'campaign';
    G.race.state = 'idle'; G.race.paused = false;
    ui.countdown.className = ''; showSplit('', '');
    releaseDrivingInput(); equipCar(carLook());
    session.io.onExit();
  }

  function poseAt(rival, now) {
    const elapsed = Math.max(0, now - rival.at);
    if (elapsed < rival.ms) {
      const t = elapsed / rival.ms, turn = rival.turn;
      if (!turn) return rival.from.map((v, i) => lerp(v, rival.to[i], t));
      const c = Math.cos(t * turn.angle), s = Math.sin(t * turn.angle);
      return rival.from.map((v, i) => i < 3 ? lerp(v, rival.to[i], t) :
        turn.parallel[i - 3] + c * turn.perpendicular[i - 3] + s * turn.tangent[i - 3]);
    }
    if (!rival.coastMs) return rival.to;
    // Bridge a late packet for at most 100 ms and 2 metres. A lost connection
    // then holds its last display pose instead of inventing a continuing lap.
    const extra = Math.min(elapsed - rival.ms, rival.coastMs);
    return rival.to.map((v, i) => i < 3 ? v + rival.velocity[i] * extra : v);
  }

  function rotationBetween(from, to) {
    const basis = p => {
      const up = norm(p.slice(6)), right = norm(cross(up, p.slice(3, 6)));
      return [right, up, cross(right, up)];
    };
    const a = basis(from), b = basis(to);
    const diagonal = a.map((v, i) => dot(v, b[i]));
    const cosine = clamp((diagonal[0] + diagonal[1] + diagonal[2] - 1) / 2, -1, 1);
    if (cosine > 0.99999) return null;
    const skew = add(cross(a[0], b[0]), add(cross(a[1], b[1]), cross(a[2], b[2])));
    let axis = norm(skew);
    if (cosine < -0.999) {
      // The skew vanishes around 180°. The strongest column of
      // R + transpose(R) - 2*cos(angle)*I is parallel to the rotation axis.
      const i = diagonal.indexOf(Math.max(...diagonal));
      const inverse = add(mul(a[0], dot(a[i], b[0])),
        add(mul(a[1], dot(a[i], b[1])), mul(a[2], dot(a[i], b[2]))));
      axis = norm(sub(add(b[i], inverse), mul(a[i], 2 * cosine)));
      if (dot(axis, skew) < 0) axis = mul(axis, -1);
    }
    // Precompute Rodrigues' rotation for both axes once per network sample.
    const parallel = [], perpendicular = [], tangent = [];
    for (const v of [a[2], a[1]]) {
      const along = mul(axis, dot(axis, v));
      parallel.push(...along); perpendicular.push(...sub(v, along)); tangent.push(...cross(axis, v));
    }
    return { angle: Math.acos(cosine), parallel, perpendicular, tangent };
  }

  function update(match) {
    const session = current;
    if (!session) return;
    if (!match || match.id !== session.match.id) { end(session); return; }
    const me = match.players.find(p => p.id === session.io.selfId);
    if (!me || match.status === 'complete' || ['dnf', 'forfeit'].includes(me.status)) { end(session); return; }
    if (me.steps > session.sim.steps) { end(session); return; } // Another tab owns the accepted drive.
    session.match = match;
    // Refine GO on the grid. Once moving, response latency cannot rewind the
    // local input timeline or turn already-held controls into neutral ticks.
    const localNow = performance.now();
    if (localNow < session.goAt) {
      session.goAt = Math.min(session.goAt, localNow + (match.startAt - session.io.serverNow()));
    }
    if (me.steps > session.ack) {
      session.pending.splice(0, me.steps - session.ack);
      session.ack = me.steps;
      if (session.batch && me.steps >= session.batch.end) {
        // A poll can confirm the commit before its POST response arrives.
        session.batch = null; session.sending = null; session.retryAt = 0; session.offline = false;
      }
    }
    const other = match.players.find(p => p.id !== me.id), prior = session.opponent;
    if (!other || other.status === 'dnf' || other.status === 'forfeit') { session.opponent = null; return; }
    if (!Array.isArray(other.pose) || other.pose.length !== 9 || !other.pose.every(Number.isFinite) ||
        (prior && other.steps < prior.steps)) return;
    if (prior && other.steps === prior.steps) {
      if (other.status === 'finished') prior.coastMs = 0;
      return;
    }
    const next = other.pose.slice(), respawns = other.respawns ?? 0;
    const gap = prior ? localNow - prior.at : 0;
    const tickMs = prior ? (other.steps - prior.steps) * 1000 / hz : 0;
    const travel = prior ? sub(next, prior.to) : [0, 0, 0];
    // Also handle old match servers without respawn counts, and reconnects
    // where a straight line between sparse samples can cut across the course.
    const continuous = prior && respawns === prior.respawns && gap < 1200 && tickMs < 1200 &&
      len(travel) <= 4 + tickMs * 0.12;
    const cadence = continuous ? lerp(prior.cadence || tickMs, gap, 0.35) : 0;
    const ms = continuous ? clamp(Math.max(tickMs, cadence) + 32, 60, 1100) : 0;
    const velocity = continuous ? mul(travel, 1 / tickMs) : [0, 0, 0];
    const speed = len(velocity);
    const from = continuous ? poseAt(prior, localNow) : next;
    session.opponent = { from, to: next, steps: other.steps, at: localNow, ms, cadence, velocity, respawns,
      look: validCarLook(other.look) ? other.look : null,
      turn: continuous ? rotationBetween(from, next) : null,
      coastMs: other.status === 'racing' && speed > 0.001 ? Math.min(100, 2 / speed) : 0 };
  }

  function ghost(eye, target) {
    const rival = current?.opponent;
    if (!rival) return null;
    const p = poseAt(rival, performance.now());
    const position = p.slice(0, 3);
    if (eye && target) {
      const sight = sub(target, eye);
      // The car and wheels fit inside 4 m of the recorded origin. Once the
      // entire car is behind the camera there are no visible transparent pixels.
      if (dot(sub(position, eye), sight) < -4 * len(sight)) return null;
    }
    return { M: m4FU(position, norm(p.slice(3, 6)), norm(p.slice(6))), model: carModelFor(...(rival.look || [0,4,0])),
      a: 0.62 * clamp(len(sub(position, car.pos)) / 5, 0.22, 1), tint: rival.look ? [1,1,1] : [0.8,1.6,2.0] };
  }

  function makeBatch(session) {
    const count = Math.min(session.pending.length, maxBatch), runs = [];
    for (let i = 0; i < count; i++) {
      const c = session.pending[i], previous = runs[runs.length - 1];
      if (previous && previous[1] === c.throttle && previous[2] === c.brake && previous[3] === c.steer && previous[4] === c.hand)
        previous[0]++;
      else runs.push([1, c.throttle, c.brake, c.steer, c.hand]);
    }
    return { from: session.ack, end: session.ack + count, runs };
  }

  function flush(session, urgent = false) {
    if (session.sending || session.leaving || !session.pending.length ||
        (!session.batch && !urgent && session.pending.length < batchTicks) || performance.now() < session.retryAt) return;
    const batch = session.batch || (session.batch = makeBatch(session));
    session.sending = batch;
    Promise.resolve().then(() => session.io.sendInputs(batch.from, batch.runs)).then(snapshot => {
      if (current !== session || session.sending !== batch) return;
      session.offline = false;
      session.io.onSnapshot(snapshot);
    }).catch(() => {
      if (current !== session || session.sending !== batch) return;
      // Keep the exact packet for an idempotent retry when an acknowledgement is lost.
      session.offline = true; session.retryAt = performance.now() + 300;
    }).finally(() => { if (session.sending === batch) session.sending = null; });
  }

  function advance(session, controls) {
    const sim = session.sim, cps = sim.splits.length, recoveries = sim.respawns;
    RankedSim.step(sim, controls);
    session.pending.push(controls);
    G.race.steps = sim.steps; G.race.lastCp = sim.lastCp; SIM.t = sim.steps * DT;
    if (sim.splits.length !== cps) { showSplit(fmt(sim.steps * DT), 'info'); sound.chime(true); buzz(15); }
    if (sim.respawns !== recoveries) {
      G.cam.snap = true; G.skidLast = [null, null]; flash();
      showSplit(sim.lastCp ? 'BACK AT CHECKPOINT' : 'BACK AT START', 'info');
    }
    if (sim.car.ev.pads) sound.whoosh(1);
    else if (sim.car.ev.boosts) sound.whoosh(0.7);
    const events = sim.car.ev;
    events.loops = events.jumps = events.pads = events.boosts = 0;
    if (sim.finishedSteps !== null) {
      G.race.state = 'submitted'; G.race.finishSteps = sim.finishedSteps;
      car.prevPos = car.pos.slice(); car.prevF = car.visF.slice(); car.prevN = car.visN.slice();
      sound.chime(true); showSplit('FINISH · ' + fmt(sim.finishedSteps * DT), 'good');
    }
  }

  function tick(input, tickEnd) {
    const session = current;
    if (!session || session.leaving) return;
    if (session.sim.finishedSteps !== null) { flush(session, true); return; }
    const now = performance.now();
    const localTick = Number.isFinite(tickEnd) ? Math.min(now, tickEnd) : now;
    const elapsed = localTick - session.goAt;
    countdown(session, elapsed);
    if (elapsed < 0) return;
    const duration = session.match.deadline - session.match.startAt;
    const target = Math.floor(Math.min(elapsed, duration) * hz / 1000 + 1e-6);
    if (target > session.sim.steps) {
      // G.time is constant throughout one animation frame's fixed-step loop.
      // Spend a bounded amount of that frame recovering from any missing time.
      if (!Number.isFinite(tickEnd) || session.frame !== G.time) {
        session.frame = G.time; session.remaining = maxStepsPerFrame;
      }
      const horizon = session.ack + backlog;
      const stop = Math.min(target, horizon, session.sim.steps + session.remaining);
      let live = ZERO;
      if (target > session.sampledThrough) {
        session.sampledThrough = target;
        if (target <= horizon && localTick >= session.inputSince && !inputSuspended && !document.hidden && !rankedUI.confirming()) {
          live = RankedSim.quantize(input);
          // A sampled steering tap must survive even when physics is still
          // replaying earlier time. Unsampled ticks always fall back to neutral.
          if (target > stop) session.sampled.set(target, live);
        }
      }
      while (session.sim.steps < stop && session.sim.finishedSteps === null) {
        const next = session.sim.steps + 1;
        const controls = session.sampled.get(next) || (next === target ? live : ZERO);
        session.sampled.delete(next);
        advance(session, controls); session.remaining--;
      }
    }
    flush(session, session.sim.finishedSteps !== null || elapsed >= duration);
  }

  async function leave(reason = 'forfeit') {
    const session = current;
    if (!session || session.leaving) return false;
    session.leaving = true; releaseDrivingInput();
    try {
      const snapshot = await session.io.forfeit(reason);
      if (current === session) session.io.onSnapshot(snapshot);
      return true;
    } catch {
      if (current === session) { session.offline = true; toast('Could not reach the match server. Try again.', true); }
      return false;
    } finally { session.leaving = false; }
  }

  const active = () => current ? current.match.id : null;
  const state = () => current ? { matchId: current.match.id, steps: current.sim.steps,
    finished: current.sim.finishedSteps !== null, sending: !!current.sending, offline: current.offline } : null;
  return { start, tick, update, ghost, leave, active, state };
})();
globalThis.RankedRace = RankedRace;
