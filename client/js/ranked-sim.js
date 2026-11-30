'use strict';

// Both the driver and the match server advance this simulation one input tick at a time.
const RankedSim = (() => {
  const core = typeof module !== 'undefined' && module.exports ? require('./core.js') :
    { buildTrack, newCar, placeCar, checkpointRunup, physics, gatesAt, DT, S, SIM, RANKED_HANDLING_VERSION, validCarLook };
  const version = core.RANKED_HANDLING_VERSION;
  function validControls(throttle, brake, steer, hand) {
    return Number.isInteger(throttle) && throttle >= 0 && throttle <= 1000 &&
      Number.isInteger(brake) && brake >= 0 && brake <= 1000 &&
      Number.isInteger(steer) && steer >= -1000 && steer <= 1000 && (hand === 0 || hand === 1);
  }
  function quantize(input) {
    const axis = (v, min) => Math.round(Math.min(1, Math.max(min, Number(v) || 0)) * 1000);
    return { throttle: axis(input.throttle, 0), brake: axis(input.brake, 0), steer: axis(input.steer, -1), hand: input.hand ? 1 : 0 };
  }
  function create(code, handlingVersion, carClass) {
    if (handlingVersion !== version || carClass !== 0)
      throw new Error('Unsupported ranked handling or car class.');
    const track = core.buildTrack(code);
    if (track.errors.length || !track.start || !track.hasFinish) throw new Error('Invalid ranked course.');
    const car = core.newCar(carClass, version);
    core.placeCar(car, track.start, core.S * 0.3);
    return { car, track, steps: 0, splits: [], checkpoints: new Set(),
      order: track.triggers.filter(t => t.type === 'cp'), lastCp: null, finishGate: null, finishedSteps: null, respawns: 0 };
  }
  function step(sim, input) {
    if (sim.finishedSteps !== null) return sim;
    const { throttle, brake, steer, hand } = input;
    if (!validControls(throttle, brake, steer, hand)) throw new Error('Invalid ranked controls.');
    // Moving platforms read the shared simulation clock. Scope it to this match
    // so another player's session, a pending preview or a slow connection cannot move them.
    const savedTime = core.SIM.t;
    try {
      core.SIM.t = sim.steps * core.DT;
      core.physics(sim.car, sim.track, { throttle: throttle / 1000, brake: brake / 1000, steer: steer / 1000, hand });
    } finally { core.SIM.t = savedTime; }
    sim.steps++;
    for (const gate of core.gatesAt(sim.track, sim.car.pos)) {
      if (gate === sim.order[sim.splits.length]) {
        sim.checkpoints.add(gate.idx); sim.splits.push(sim.steps); sim.lastCp = gate;
      } else if (gate.type === 'finish' && sim.splits.length === sim.order.length) {
        sim.finishedSteps = sim.steps; sim.finishGate = gate.idx; return sim;
      }
    }
    if (sim.car.pos[1] < sim.track.minY - 12 && !sim.car.loop) {
      const cp = sim.lastCp;
      core.placeCar(sim.car, cp || sim.track.start, cp ? core.checkpointRunup(sim.track, cp) : core.S * 0.3);
      sim.respawns++;
    }
    return sim;
  }
  return { version, create, step, quantize, validControls, validCarLook: core.validCarLook };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RankedSim;
else globalThis.RankedSim = RankedSim;
