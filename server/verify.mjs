// Drives a recorded run again with the game's own physics (server/rush-game.mjs, copied from the browser).
// The time on the leaderboard is the time this replay reaches, so a faked time cannot get on the board.
import * as Game from './rush-game.mjs';

const { buildTrack, physics, newCar, placeCar, checkpointRunup, gatesAt, SIM, DT, S, GHOST_EVERY, CD_STEP } = Game;
export const MAX_STEPS = 216000;            // 30 minutes, the longest run the checker drives (Endless Rush)
export const MAX_RACE_STEPS = 72000;        // 10 minutes for one lap of a track: far longer than any real run
const ZERO = { throttle: 0, brake: 0, steer: 0, hand: 0 };
const WORLDS = new Set(Game.WORLD_ORDER);

const trackCache = new Map();
function track(code) {
  let trk = trackCache.get(code);
  if (!trk) {
    trk = buildTrack(code);
    if (trackCache.size > 200) trackCache.clear();
    trackCache.set(code, trk);
  }
  return trk;
}

// ---------------------------------------------------------------- which course a leaderboard key is
const dailyCache = new Map();
// The same course as the browser's dailyDef(date): a key without a world suffix is the older three-world calendar.
export function dailyCourse(key, today = Date.now()) {
  const m = /^d(\d{4})(\d{2})(\d{2})(?:-(valley|desert|snow|city))?$/.exec(key);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]], at = Date.UTC(y, mo - 1, d);
  const date = m[1] + '-' + m[2] + '-' + m[3];
  if (new Date(at).toISOString().slice(0, 10) !== date) return null;
  // New times only for the days that are "today" somewhere in the world.
  if (at < today - 2 * 864e5 || at > today + 864e5) return { closed: true };
  const num = Math.round((at - Game.DAY_ONE) / 864e5) + 1;
  if (num < 1) return null;
  const legacyWorld = Game.WORLD_ORDER[((num % 3) + 3) % 3];
  const rotation = num >= Game.FOUR_WORLD_DAILY_START ? Game.WORLD_ORDER[(num - 1) % Game.WORLD_ORDER.length] : legacyWorld;
  const world = m[4] || legacyWorld;
  if (m[4] && (m[4] !== rotation || m[4] === legacyWorld)) return null;
  const cacheKey = date + ':' + world;
  if (!dailyCache.has(cacheKey)) {
    const changed = world !== legacyWorld;
    const fallback = changed ? Game.TRACKS.find(t => t.world === world) : Game.ORIGINAL_SUNNY_START;
    const gen = Game.generateDaily('daily-' + date, world) || { code: fallback.code };
    if (dailyCache.size > 20) dailyCache.clear();
    dailyCache.set(cacheKey, { code: gen.code, world, daily: true, date });
  }
  return dailyCache.get(cacheKey);
}
// A built-in course (campaign, staff pick or daily) by its leaderboard key.
export function builtInCourse(key, today = Date.now()) {
  const own = Game.TRACKS.concat(Game.STAFF_TRACKS).find(t => (t.recordId || t.id) === key);
  if (own) return { code: own.code, world: own.world };
  return dailyCourse(key, today);
}
// A player track: its key is 'c' and a hash of its layout, the same as the browser's trackRecordKey.
export function playerCourseKey(code) { return 'c' + Game.hashStr(code); }

// ---------------------------------------------------------------- the recorded run
// drive: { v: 1, inputs: [count, throttle, brake, steer, hand, ...] in 1/1000, respawns: [step, ...],
//          countdown: bool, rain: bool }, handlingVersion, car (look)
export function checkRunShape(run, maxSteps = MAX_RACE_STEPS) {
  const d = run?.drive;
  if (!d || d.v !== 1 || !Array.isArray(d.inputs) || d.inputs.length % 5 || d.inputs.length > 5 * maxSteps) return 'drive';
  let total = 0;
  for (let i = 0; i < d.inputs.length; i += 5) {
    const [n, t, b, s, h] = d.inputs.slice(i, i + 5);
    if (!Number.isSafeInteger(n) || n < 1 || !Number.isInteger(t) || t < 0 || t > 1000 || !Number.isInteger(b) || b < 0 || b > 1000 ||
        !Number.isInteger(s) || s < -1000 || s > 1000 || !Number.isInteger(h) || h < 0 || h > 1000) return 'controls';
    total += n;
    if (total > maxSteps) return 'length';
  }
  if (!Array.isArray(d.respawns) || d.respawns.length > 5000 ||
      !d.respawns.every((step, i) => Number.isSafeInteger(step) && step >= 0 && step <= total && (!i || step >= d.respawns[i - 1]))) return 'respawns';
  if (typeof d.countdown !== 'boolean' || typeof d.rain !== 'boolean') return 'drive';
  const hv = run.handlingVersion;
  if (!Number.isSafeInteger(hv) || hv < 3 || hv > Game.HANDLING_VERSION) return 'handling';
  if (!Game.validCarLook(run.car) || run.car[0] === Game.OWNER_CAR_STYLE) return 'car';
  return null;
}

// Drive the run again, exactly as game.js simStep() and checkGates() do for a normal race.
export function replay(code, run) {
  const trk = track(code);
  if (trk.errors.length || !trk.start || !trk.hasFinish) return { ok: false, reason: 'course' };
  const d = run.drive, car = newCar(run.car[0], run.handlingVersion);
  car.gripMul = d.rain ? 0.86 : 1;
  placeCar(car, trk.start, S * 0.3);
  const keepT = SIM.t;
  try {
    if (d.countdown) for (let i = 0; i < 3 * CD_STEP; i++) { SIM.t = 0; physics(car, trk, ZERO); }
    const cps = new Set(), splits = [], splitOrder = [], frames = [];
    const q = v => Math.round(v * 100) / 100;
    const frame = () => {
      const a = car.pos, b = car.visF, c = car.visN;
      frames.push([q(a[0]), q(a[1]), q(a[2]), q(b[0]), q(b[1]), q(b[2]), q(c[0]), q(c[1]), q(c[2])]);
    };
    let steps = 0, lastCp = null, next = 0, respawns = 0;
    for (let i = 0; i < d.inputs.length; i += 5) {
      const input = { throttle: d.inputs[i + 1] / 1000, brake: d.inputs[i + 2] / 1000, steer: d.inputs[i + 3] / 1000, hand: d.inputs[i + 4] / 1000 };
      for (let k = 0; k < d.inputs[i]; k++) {
        while (next < d.respawns.length && d.respawns[next] === steps) {
          if (!lastCp) return { ok: false, reason: 'respawn' };
          placeCar(car, lastCp, checkpointRunup(trk, lastCp)); next++; respawns++;
        }
        SIM.t = steps * DT;
        physics(car, trk, input);
        if (steps % GHOST_EVERY === 0) frame();
        steps++;
        for (const t of gatesAt(trk, car.pos)) {
          if (t.type === 'cp' && !cps.has(t)) { cps.add(t); lastCp = t; splits.push(steps); splitOrder.push(t.idx); }
          else if (t.type === 'finish' && cps.size >= trk.cpCount) {
            frame();
            return { ok: true, steps, splits, splitOrder, finishGate: t.idx, frames, respawns };
          }
        }
        if (car.pos[1] < trk.minY - 12 && !car.loop) {
          // Falling before the first checkpoint starts a new run in the game, so a recorded run never does it.
          if (!lastCp) return { ok: false, reason: 'fell' };
          placeCar(car, lastCp, checkpointRunup(trk, lastCp)); respawns++;
        }
      }
    }
    return { ok: false, reason: 'unfinished', steps };
  } finally { SIM.t = keepT; }
}

// The same packing as online.js packFrames(): at most 1600 poses, always ending on the finish pose.
export function packFrames(frames, every = GHOST_EVERY) {
  const last = frames.length - 1, f = [];
  let stride = 1;
  while (Math.ceil(last / stride) + 1 > 1600) stride *= 2;
  for (let i = 0; i < last; i += stride) f.push(...frames[i]);
  f.push(...frames[last]);
  return { every: every * stride, f };
}

export const validWorld = world => WORLDS.has(world);
export { Game };
