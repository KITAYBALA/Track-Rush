// Drives a recorded Endless Rush run again: the same stages, the same falling road (EndlessCore, copied
// from client/js/endless.js) and the same car physics. The distance saved is the one this replay reaches.
import * as Game from './rush-game.mjs';
import { MAX_STEPS } from './verify.mjs';

const { EndlessCore, physics, newCar, placeCar, gatesAt, SIM, DT, S, CD_STEP } = Game;
const ZERO = { throttle: 0, brake: 0, steer: 0, hand: 0 };

// 'e' and the date, for a day that is "today" somewhere in the world. Older days take no new distances.
export function endlessKey(date, today = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof date === 'string' ? date : '');
  if (!m) return null;
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (new Date(at).toISOString().slice(0, 10) !== date || at < today - 2 * 864e5 || at > today + 864e5) return null;
  return 'e' + m[1] + m[2] + m[3];
}

export function checkEndlessShape(run) {
  if (!run || typeof run.date !== 'string') return 'date';
  if (!Number.isSafeInteger(run.steps) || run.steps < 1 || run.steps > MAX_STEPS) return 'length';
  const d = run.drive;
  if (!d || d.v !== 1 || !Array.isArray(d.inputs) || d.inputs.length % 5 || d.inputs.length > 5 * MAX_STEPS) return 'drive';
  let total = 0;
  for (let i = 0; i < d.inputs.length; i += 5) {
    const [n, t, b, s, h] = d.inputs.slice(i, i + 5);
    if (!Number.isSafeInteger(n) || n < 1 || !Number.isInteger(t) || t < 0 || t > 1000 || !Number.isInteger(b) || b < 0 || b > 1000 ||
        !Number.isInteger(s) || s < -1000 || s > 1000 || !Number.isInteger(h) || h < 0 || h > 1000) return 'controls';
    total += n;
  }
  if (total !== run.steps) return 'length';
  if (!Array.isArray(d.respawns) || d.respawns.length || d.rain !== false || typeof d.countdown !== 'boolean') return 'drive';
  if (!Number.isSafeInteger(run.handlingVersion) || run.handlingVersion < 3 || run.handlingVersion > Game.HANDLING_VERSION) return 'handling';
  if (!Game.validCarLook(run.car) || run.car[0] === Game.OWNER_CAR_STYLE) return 'car';
  return null;
}

// The same order as game.js simStep() in Endless Rush: physics, the falling road, the stage gate, then the
// fall check. The run ends on the step the game reported, which must have the car below the road,
// or as soon as it is FALL_DEPTH below the lowest piece.
export function replayEndless(run) {
  const R = EndlessCore.newRun(run.date);
  R.stage = EndlessCore.layout(EndlessCore.generate(R.seed, 1));
  R.stage.grace = 3;
  const car = newCar(run.car[0], run.handlingVersion), d = run.drive;
  placeCar(car, R.stage.trk.start, S * 0.3);
  const keepT = SIM.t;
  try {
    if (d.countdown) for (let i = 0; i < 3 * CD_STEP; i++) { SIM.t = 0; physics(car, R.stage.trk, ZERO); }
    let steps = 0;
    for (let i = 0; i < d.inputs.length; i += 5) {
      const input = { throttle: d.inputs[i + 1] / 1000, brake: d.inputs[i + 2] / 1000, steer: d.inputs[i + 3] / 1000, hand: d.inputs[i + 4] / 1000 };
      for (let k = 0; k < d.inputs[i]; k++) {
        SIM.t = steps * DT;
        physics(car, R.stage.trk, input);
        steps++;
        EndlessCore.advance(R, car.pos, null);
        for (const t of gatesAt(R.stage.trk, car.pos)) {
          if (t.type !== 'finish') continue;
          const next = EndlessCore.layout(EndlessCore.generate(R.seed, R.stageNo + 1));
          EndlessCore.carry(car, t, next.trk.start);
          EndlessCore.enter(R, next, car);
          break;
        }
        const below = !car.loop && car.pos[1] < R.stage.trk.minY - 0.5;
        if (below && (steps === run.steps || car.pos[1] < R.stage.trk.minY - EndlessCore.FALL_DEPTH))
          return { ok: true, meters: Math.floor(R.best), steps, stages: R.stagesCleared };
        if (steps === run.steps) return { ok: false, reason: 'still on the road' };
      }
    }
    return { ok: false, reason: 'unfinished' };
  } finally { SIM.t = keepT; }
}
