// Generated from the Track Rush browser scripts by build-rush-server.mjs. Do not edit by hand.

'use strict';
/* Track Rush — core: math, track pieces, ground and car physics.
   No browser code in this file, so it can also run in tests. */

// ---------------------------------------------------------------------
// Math
// ---------------------------------------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rightOf = f => [-f[2], 0, f[0]];
const UP = [0, 1, 0];
const TAU = Math.PI * 2;

function m4mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
  }
  return o;
}
const m4T = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const m4S = s => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
const m4Rx = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const m4Ry = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const m4Rz = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
// matrix from a forward and an up vector (x = left, y = up, z = forward)
function m4FU(pos, f, n) {
  const x = norm(cross(n, f)), z = cross(x, n);
  return new Float32Array([x[0], x[1], x[2], 0, n[0], n[1], n[2], 0, z[0], z[1], z[2], 0, pos[0], pos[1], pos[2], 1]);
}

function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 0; for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0; return (h >>> 0).toString(36); }
function fmt(t) { if (!isFinite(t)) return '—'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); }

// ---------------------------------------------------------------------
// Track pieces. A track is a list of tokens, one per piece:
//   S start · F straight · C checkpoint · B boost · I ice · E finish
//   R / L tight turn · RR / LL wide turn · RB / LB wide banked turn
//   U / D ramp up / down · G gap · v / ^ lower / raise (no piece) · O loop
// ---------------------------------------------------------------------
const S = 24, W = 14, LV = 4, THICK = 1.2, GROUND_Y = -16;
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const LOOP_R = 10, LOOP_A = 10, BANK = 0.62, WALL = 1.12;
const PIPE_HW = 9, PIPE_FLAT = 3, PIPE_K = 0.2;          // half-pipe: wider road whose sides curve up
const MOVER_A = 5.5, MOVER_W = 1.5;                       // moving platform: slides sideways
const MIN_LEVEL = -2, MAX_LEVEL = 6;
const PIECES = [
  { t: 'F', name: 'Straight', key: '1' }, { t: 'C', name: 'Checkpoint', key: '2' }, { t: 'B', name: 'Boost', key: '3' },
  { t: 'L', name: 'Turn left', key: '4' }, { t: 'R', name: 'Turn right', key: '5' },
  { t: 'LL', name: 'Wide left', key: '6' }, { t: 'RR', name: 'Wide right', key: '7' },
  { t: 'LB', name: 'Banked left', key: '8' }, { t: 'RB', name: 'Banked right', key: '9' },
  { t: 'WL', name: 'Wall left', key: 'Z' }, { t: 'WR', name: 'Wall right', key: 'X' },
  { t: 'U', name: 'Ramp up', key: 'Q' }, { t: 'D', name: 'Ramp down', key: 'W' }, { t: 'G', name: 'Gap', key: 'E' },
  { t: 'J', name: 'Jump pad', key: 'J' }, { t: 'O', name: 'Loop', key: 'T' }, { t: 'H', name: 'Half-pipe', key: 'H' },
  { t: 'M', name: 'Moving road', key: 'M' }, { t: 'I', name: 'Ice', key: 'Y' },
  { t: 'v', name: 'Lower', key: 'A' }, { t: '^', name: 'Raise', key: 'S' }, { t: 'E', name: 'Finish', key: 'F' },
  // scenery: placed beside the last piece, alternating right and left; it does not change the road
  { t: 'tree', name: 'Tree', key: 'P', deco: true }, { t: 'rock', name: 'Rock', key: 'K', deco: true }, { t: 'lamp', name: 'Lamp', key: 'L', deco: true },
  { t: 'cone', name: 'Cones', key: 'O', deco: true }, { t: 'flag', name: 'Flag', key: 'G', deco: true }, { t: 'ad', name: 'Billboard', key: 'B', deco: true },
];
const DECOS = new Set(['tree', 'rock', 'lamp', 'cone', 'flag', 'ad']);
const TOKENS = new Set(['S', 'F', 'C', 'B', 'E', 'I', 'J', 'H', 'M', 'R', 'L', 'RR', 'LL', 'RB', 'LB', 'WR', 'WL', 'U', 'D', 'G', 'v', '^', 'O', 'tree', 'rock', 'lamp', 'cone', 'flag', 'ad']);
const TURNS = {
  R: { right: true, wide: false, bank: 0 }, L: { right: false, wide: false, bank: 0 },
  RR: { right: true, wide: true, bank: 0 }, LL: { right: false, wide: true, bank: 0 },
  RB: { right: true, wide: true, bank: BANK }, LB: { right: false, wide: true, bank: BANK },
  WR: { right: true, wide: true, bank: WALL }, WL: { right: false, wide: true, bank: WALL },
};
// shared clock for moving pieces (set by the game every physics step, so replays and ghosts line up)
const SIM = { t: 0 };
const moverOffset = (t, time) => MOVER_A * Math.sin(time * MOVER_W + t.phase);

// Drift yaw is the extra steering authority with the rear tires sliding.
// Catch is the fraction of normal tire grip restored by full countersteer.
// 5: SPRINTER and LONGTAIL retuned (December 2026). Version 4 keeps their earlier numbers for older runs.
// 6: every car rebuilt with one clear speciality and three new qualities: boost-pad power (BOOST), steering
//    in the air (AIR) and brakes (BRAKE). The table below (CLASSES) stays for versions 3-5: older runs,
//    the Ranked server and the daily-track calendar still use it.
const HANDLING_VERSION = 6, RANKED_HANDLING_VERSION = 3;
const OWNER_CAR_STYLE = 10;
const CLASSES = [
  { name: 'BALANCED', ENGINE: 30, MAXV: 72, GRIP: 10, DRIFTGRIP: 1.8, DRIFTYAW: 1.48, CATCH: 0.76, ICEGRIP: 1.6, YAW: 3.3, stats: [3, 3, 3] },
  { name: 'GRIP', ENGINE: 30.5, MAXV: 68, GRIP: 13.5, DRIFTGRIP: 2.75, DRIFTYAW: 1.34, CATCH: 0.84, ICEGRIP: 3.0, YAW: 3.6, stats: [2, 5, 4] },
  { name: 'SPEED', ENGINE: 31.5, MAXV: 79, GRIP: 8.4, DRIFTGRIP: 2.4, DRIFTYAW: 1.42, CATCH: 0.62, ICEGRIP: 1.3, YAW: 3.05, stats: [5, 2, 2] },
  { name: 'DRIFT', ENGINE: 30, MAXV: 71.5, GRIP: 9.4, DRIFTGRIP: 1.6, DRIFTYAW: 1.57, CATCH: 0.94, ICEGRIP: 1.7, YAW: 3.45, stats: [4, 3, 4] },
  { name: 'RALLY', ENGINE: 33.4, MAXV: 65, GRIP: 11.9, DRIFTGRIP: 2.3, DRIFTYAW: 1.40, CATCH: 0.86, ICEGRIP: 3.9, YAW: 3.43, stats: [2, 4, 4] },
  { name: 'AGILE', ENGINE: 28.5, MAXV: 75, GRIP: 10.7, DRIFTGRIP: 2.1, DRIFTYAW: 1.46, CATCH: 0.79, ICEGRIP: 1.85, YAW: 3.90, stats: [3, 4, 5] },
  { name: 'SPRINTER', ENGINE: 33.5, MAXV: 74.5, GRIP: 8.8, DRIFTGRIP: 2.05, DRIFTYAW: 1.36, CATCH: 0.60, ICEGRIP: 1.22, YAW: 3.04, stats: [5, 2, 2] },
  { name: 'SLIDE', ENGINE: 32.8, MAXV: 69, GRIP: 8.7, DRIFTGRIP: 1.22, DRIFTYAW: 1.72, CATCH: 0.83, ICEGRIP: 1.9, YAW: 3.47, stats: [3, 2, 4] },
  { name: 'CLIMB', ENGINE: 34.2, MAXV: 61, GRIP: 16.2, DRIFTGRIP: 3.35, DRIFTYAW: 1.22, CATCH: 0.87, ICEGRIP: 2.85, YAW: 3.97, stats: [1, 5, 5] },
  { name: 'LONGTAIL', ENGINE: 28.6, MAXV: 84, GRIP: 9.5, DRIFTGRIP: 2.0, DRIFTYAW: 1.28, CATCH: 0.65, ICEGRIP: 1.15, YAW: 3.06, stats: [5, 3, 1] },
];
// Handling version 4 is identical to version 5 apart from these two cars, so runs recorded before the
// retune (challenge links, leaderboard rivals) are raced with the car they were driven with.
const V4_CLASSES = { 6: { ...CLASSES[6], ENGINE: 36.5, MAXV: 77 }, 9: { ...CLASSES[9], MAXV: 87 } };
CLASSES[OWNER_CAR_STYLE] = { ...CLASSES[0], name: 'OWNER', stats: [5, 5, 5] };
const ownerTuningFields = ['ENGINE','MAXV','BRAKE','GRIP','DRIFTGRIP','DRIFTYAW','CATCH','ICEGRIP','YAW'];
function setOwnerCarTuning(config) {
  const verified = !!config && ownerTuningFields.every(key => Number.isFinite(config[key]) && config[key] > 0);
  // Preserve this reference so a loss of owner access also resets an active car.
  const values = verified ? config : CLASSES[0];
  for (const key of ownerTuningFields) CLASSES[OWNER_CAR_STYLE][key] = values[key];
  return verified;
}
// Handling version 6: each car is best at one thing. Body indices are the same as CAR_STYLES.
const CARS_V6 = [
  { name: 'ALL-ROUNDER', special: 'No weak spot', ENGINE: 31, MAXV: 73.5, GRIP: 10.4, DRIFTGRIP: 1.8, DRIFTYAW: 1.48, CATCH: 0.78, ICEGRIP: 1.7, YAW: 3.35, BOOST: 48, AIR: 1.5, BRAKE: 46 },
  { name: 'CORNER KING', special: 'Tight corners', ENGINE: 31.5, MAXV: 70.5, GRIP: 16.5, DRIFTGRIP: 2.75, DRIFTYAW: 1.32, CATCH: 0.84, ICEGRIP: 2.6, YAW: 3.85, BOOST: 44, AIR: 1.3, BRAKE: 52 },
  { name: 'TOP SPEED', special: 'Long straights', ENGINE: 31.5, MAXV: 79.5, GRIP: 8.6, DRIFTGRIP: 2.4, DRIFTYAW: 1.42, CATCH: 0.62, ICEGRIP: 1.3, YAW: 3.05, BOOST: 44, AIR: 1.4, BRAKE: 46 },
  { name: 'DRIFTER', special: 'Drifting', ENGINE: 32, MAXV: 72.5, GRIP: 9.4, DRIFTGRIP: 1.55, DRIFTYAW: 1.62, CATCH: 0.95, ICEGRIP: 1.7, YAW: 3.45, BOOST: 48, AIR: 1.6, BRAKE: 46 },
  { name: 'ICE RALLY', special: 'Ice and snow', ENGINE: 33, MAXV: 71, GRIP: 11.5, DRIFTGRIP: 2.3, DRIFTYAW: 1.40, CATCH: 0.86, ICEGRIP: 6, YAW: 3.43, BOOST: 46, AIR: 1.5, BRAKE: 48 },
  { name: 'NIMBLE', special: 'Quick turn-in', ENGINE: 29.5, MAXV: 75, GRIP: 11.3, DRIFTGRIP: 2.1, DRIFTYAW: 1.46, CATCH: 0.79, ICEGRIP: 1.85, YAW: 4.2, BOOST: 46, AIR: 1.8, BRAKE: 47 },
  { name: 'BOOSTER', special: 'Boost pads', ENGINE: 31.5, MAXV: 73, GRIP: 9.2, DRIFTGRIP: 2.05, DRIFTYAW: 1.36, CATCH: 0.62, ICEGRIP: 1.3, YAW: 3.1, BOOST: 58, AIR: 1.4, BRAKE: 45 },
  { name: 'FLYER', special: 'Jumps and air', ENGINE: 33, MAXV: 73, GRIP: 9.2, DRIFTGRIP: 1.3, DRIFTYAW: 1.66, CATCH: 0.83, ICEGRIP: 1.9, YAW: 3.45, BOOST: 48, AIR: 2.3, BRAKE: 45 },
  { name: 'LAUNCHER', special: 'Acceleration', ENGINE: 35.5, MAXV: 66, GRIP: 13, DRIFTGRIP: 3.0, DRIFTYAW: 1.25, CATCH: 0.87, ICEGRIP: 2.6, YAW: 3.8, BOOST: 46, AIR: 1.5, BRAKE: 50 },
  { name: 'CRUISER', special: 'Late braking', ENGINE: 29.5, MAXV: 82.5, GRIP: 9.6, DRIFTGRIP: 2.0, DRIFTYAW: 1.28, CATCH: 0.65, ICEGRIP: 1.2, YAW: 3.08, BOOST: 46, AIR: 1.3, BRAKE: 60 },
];
CARS_V6[OWNER_CAR_STYLE] = CLASSES[OWNER_CAR_STYLE];
function classFor(style, version = HANDLING_VERSION) {
  if (version >= 6) return CARS_V6[Number.isInteger(style) && CARS_V6[style] ? style : 0];
  return (version === 4 && V4_CLASSES[style]) || CLASSES[carClassIndex(style, version)];
}
// v3 released Mantis, Kestrel and Typhoon with Brick, Comet and Dart handling.
const V3_CLASSES = [0, 1, 2, 3, 1, 0, 2];
function carClassIndex(style, version = HANDLING_VERSION) {
  if (!Number.isInteger(style) || !CLASSES[style]) return 0;
  return version === 3 ? (V3_CLASSES[style] ?? style) : style;
}
// A recorded run is raced with the handling it was driven with.
function rivalHandlingVersion(style, run) {
  if (!run) return HANDLING_VERSION;
  // Untagged saves use the old body mapping. A pack car has no v3 equivalent.
  const version = run.handlingVersion ?? 3;
  if (version === 3) return style < V3_CLASSES.length ? 3 : 5;
  return Number.isInteger(version) && version >= 3 && version <= HANDLING_VERSION ? version : HANDLING_VERSION;
}
// Versions 4 and 5 differ only for SPRINTER (6) and LONGTAIL (9). Version 6 differs for every car.
function sameHandling(a, b, style) { return a === b || (a >= 4 && b >= 4 && a <= 5 && b <= 5 && !V4_CLASSES[style]); }
function recordedClass(run) {
  const style = run?.car?.[0];
  return classFor(style, rivalHandlingVersion(style, run));
}
// Only public bodies travel in shared ghosts, Studio proofs and Ranked lineups.
// Room to grow: [body, paint, stripes, wheels, sticker]. The Ranked server still checks the older,
// smaller limits (RANKED_LOOK_SIZES), so the Ranked lobby sends parts beyond them as the default.
const CAR_LOOK_SIZES = [OWNER_CAR_STYLE, 96, 32, 32, 12];
const RANKED_LOOK_SIZES = [OWNER_CAR_STYLE, 42, 9, 11, 6];
function validCarLook(look) {
  return Array.isArray(look) && look.length >= 3 && look.length <= CAR_LOOK_SIZES.length &&
    CAR_LOOK_SIZES.every((size, i) => i >= look.length || (Number.isInteger(look[i]) && look[i] >= 0 && look[i] < size));
}

// Reserve the slab and the space a driver needs above it. A normal crossing
// needs two height levels. Tall gates, banked walls and jump paths need more.
function clearanceRange(t, level) {
  if (!t) return [level - 2, level + 12];   // open gap, including its flight path
  const bank = t.bank ? W / 2 * Math.tan(t.bank) : 0;
  let bottom = Math.min(t.y0, t.y1 ?? t.y0) - bank - THICK - 0.8;
  let top = Math.max(t.y0, t.y1 ?? t.y0) + bank + 3;
  if (t.type === 'pipe') top += PIPE_K * (PIPE_HW - PIPE_FLAT) ** 2;
  if (t.type === 'mover') bottom = t.y0 - THICK - 1.2;
  if (t.kind === 'loop') top += LOOP_R * 2;
  if (t.type === 'jump') top = t.y0 + 12;
  if (['start', 'cp', 'finish'].includes(t.type)) top = t.y0 + 9;
  return [bottom, top];
}

function buildTrack(code, { flatOccupancy = false } = {}) {
  const toks = (Array.isArray(code) ? code : String(code).trim().split(/\s+/)).filter(Boolean);
  const tiles = [], cells = new Map(), occ = new Map(), path = [], errors = [], decos = [];
  const conflicts = [], reported = new Set();
  let i = 0, j = 0, d = 0, h = 0, hasCrossings = false;
  const key = (a, b) => a + ',' + b;
  const reg = (a, b, t, label, idx = t.idx) => {
    const k = key(a, b);
    let layers = occ.get(k);
    if (!layers) { layers = []; occ.set(k, layers); }
    const [bottom, top] = clearanceRange(t, h * LV);
    for (const other of layers) {
      if (flatOccupancy || (bottom < other.top && other.bottom < top)) {
        const pair = other.idx + ':' + idx;
        if (!reported.has(pair)) {
          reported.add(pair); conflicts.push({ first: other.idx, second: idx });
          errors.push('Pieces overlap at ' + k + ' (' + other.label + ' and ' + label + ')');
        }
      } else {
        hasCrossings = true;
        const [upper, lower] = bottom >= other.top ? [t, other.tile] : [other.tile, t];
        if (upper) upper.aboveTrack = true;
        if (lower) lower.belowTrack = true;
      }
    }
    layers.push({ idx, label, bottom, top, tile: t });
    if (t) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
  };
  const pushLine = (a, b, spd) => { for (let s = 0; s < 4; s++) path.push({ p: lerp3(a, b, s / 4), spd }); };
  const typeMap = { S: 'start', F: 'road', C: 'cp', B: 'boost', E: 'finish', I: 'ice', J: 'jump', H: 'pipe', M: 'mover' };

  toks.forEach((tok, ti) => {
    if (!TOKENS.has(tok)) { errors.push('Unknown piece: ' + tok); return; }
    if (DECOS.has(tok)) {
      const last = tiles[tiles.length - 1];
      if (!last) { errors.push('Put a piece down before scenery'); return; }
      const n = decos.filter(q => q.tile === last).length;
      decos.push({ kind: tok, tile: last, side: n % 2 ? -1 : 1, row: Math.floor(n / 2) });
      return;
    }
    if (tok === 'S' && ti !== 0) errors.push('Start must be the first piece');
    if (ti === 0 && tok !== 'S') errors.push('A track must begin with Start');
    const dv = DIRS[d], fw = [dv[0], 0, dv[1]], rg = rightOf(fw);
    const c = [i * S, h * LV, j * S];
    const entry = sub(c, mul(fw, S / 2)), exit = add(c, mul(fw, S / 2));
    if (typeMap[tok] || tok === 'U' || tok === 'D') {
      const dy = tok === 'U' ? LV : tok === 'D' ? -LV : 0;
      if (h + Math.sign(dy) > MAX_LEVEL) errors.push('Too high');
      if (h + Math.sign(dy) < MIN_LEVEL) errors.push('Too low');
      const t = { kind: 'straight', type: typeMap[tok] || 'ramp', c, d: fw, r: rg, y0: c[1], y1: c[1] + dy, cell: [i, j], idx: ti, phase: ti * 1.7 };
      tiles.push(t); reg(i, j, t, tok);
      pushLine([entry[0], t.y0, entry[2]], [exit[0], t.y1, exit[2]], 999);
      h += Math.sign(dy); i += dv[0]; j += dv[1];
    } else if (tok === 'G') {
      reg(i, j, null, 'G', ti); pushLine(entry, exit, 999); i += dv[0]; j += dv[1];
    } else if (tok === 'v') { if (h - 1 < MIN_LEVEL) errors.push('Too low'); h--; }
    else if (tok === '^') { if (h + 1 > MAX_LEVEL) errors.push('Too high'); h++; }
    else if (tok === 'O') {
      const t = { kind: 'loop', type: 'loop', c, d: fw, r: rg, y0: c[1], cell: [i, j], idx: ti };
      tiles.push(t); reg(i, j, t, tok);
      for (let s = 0; s < 32; s++) path.push({ p: loopPoint(t, s / 32 * TAU), spd: 999, loop: true });
      i += dv[0]; j += dv[1];
    } else {   // turns
      const spec = TURNS[tok], wide = spec.wide;
      const side = spec.right ? rg : mul(rg, -1);
      const R = wide ? 1.5 * S : 0.5 * S;
      const o = [c[0] + side[0] * R - fw[0] * S / 2, c[1], c[2] + side[2] * R - fw[2] * S / 2];
      const t = { kind: 'arc', type: 'road', o, R, a: mul(side, -1), b: fw, y0: c[1], wide, right: spec.right,
                  bank: spec.bank, cell: [i, j], idx: ti };
      tiles.push(t);
      const si = Math.round(side[0]), sj = Math.round(side[2]);
      reg(i, j, t, tok);
      if (wide) {
        reg(i + dv[0], j + dv[1], t, tok); reg(i + si, j + sj, t, tok); reg(i + dv[0] + si, j + dv[1] + sj, t, tok);
        i += dv[0] + 2 * si; j += dv[1] + 2 * sj;
      } else { i += si; j += sj; }
      d = DIRS.findIndex(v => v[0] === si && v[1] === sj);
      const n = wide ? 16 : 8;
      for (let s = 0; s < n; s++) path.push({ p: arcPoint(t, s / n), spd: t.bank >= WALL ? 60 : t.bank ? 56 : wide ? 47 : 25 });
    }
  });
  path.push({ p: [i * S - DIRS[d][0] * S / 2, h * LV, j * S - DIRS[d][1] * S / 2], spd: 999 });
  const ys = tiles.map(t => Math.min(t.y0, t.y1 ?? t.y0));
  return {
    code: toks.join(' '), toks, tiles, cells, occ, path, errors, conflicts, decos, hasCrossings,
    minY: ys.length ? Math.min(...ys) : 0,
    triggers: tiles.filter(t => t.type === 'start' || t.type === 'cp' || t.type === 'finish'),
    start: tiles.find(t => t.type === 'start'),
    cpCount: tiles.filter(t => t.type === 'cp').length,
    hasFinish: tiles.some(t => t.type === 'finish'),
    end: { i, j, d, h },
  };
}

function arcPoint(t, u) {
  const ang = u * Math.PI / 2, dir = add(mul(t.a, Math.cos(ang)), mul(t.b, Math.sin(ang)));
  const p = [t.o[0] + dir[0] * t.R, t.y0, t.o[2] + dir[2] * t.R];
  return p;
}
function arcTangent(t, u) {
  const ang = u * Math.PI / 2;
  return norm(add(mul(t.a, -Math.sin(ang)), mul(t.b, Math.cos(ang))));
}
function arcHeight(t, x, z) {
  if (!t.bank) return t.y0;
  const vx = x - t.o[0], vz = z - t.o[2];
  const u = clamp(Math.atan2(vx * t.b[0] + vz * t.b[2], vx * t.a[0] + vz * t.a[2]) / (Math.PI / 2), 0, 1);
  return t.y0 + (Math.hypot(vx, vz) - t.R) * Math.tan(t.bank * Math.sin(Math.PI * u));
}
// loop: a circle that climbs, swings sideways and comes back down one tile further on
function loopPoint(t, th) {
  const along = -S / 2 + LOOP_R * Math.sin(th) + S * th / TAU;
  const up = LOOP_R * (1 - Math.cos(th)), lat = LOOP_A * Math.sin(th);
  return [t.c[0] + t.d[0] * along + t.r[0] * lat, t.y0 + up, t.c[2] + t.d[2] * along + t.r[2] * lat];
}
function loopDeriv(t, th) {
  const da = LOOP_R * Math.cos(th) + S / TAU, du = LOOP_R * Math.sin(th), dl = LOOP_A * Math.cos(th);
  return [t.d[0] * da + t.r[0] * dl, du, t.d[2] * da + t.r[2] * dl];
}
function loopNormal(t, th) { return norm(cross(t.r, norm(loopDeriv(t, th)))); }

function surfaceAt(t, p) {
  if (t.kind === 'straight') {
    const vx = p[0] - t.c[0], vz = p[2] - t.c[2];
    const along = vx * t.d[0] + vz * t.d[2];
    let side = vx * t.r[0] + vz * t.r[2];
    if (t.type === 'mover') side -= moverOffset(t, SIM.t);
    if (Math.abs(along) > S / 2 + 0.01) return null;
    if (t.type === 'pipe') {
      if (Math.abs(side) > PIPE_HW) return null;
      const e = Math.max(0, Math.abs(side) - PIPE_FLAT), slope = 2 * PIPE_K * e * Math.sign(side);
      return { y: t.y0 + PIPE_K * e * e, n: norm([-t.r[0] * slope, 1, -t.r[2] * slope]), t, along, side };
    }
    if (Math.abs(side) > W / 2) return null;
    const k = (t.y1 - t.y0) / S;
    return { y: t.y0 + (along + S / 2) * k, n: k ? norm([-t.d[0] * k, 1, -t.d[2] * k]) : UP, t, along, side };
  }
  if (t.kind === 'arc') {
    const vx = p[0] - t.o[0], vz = p[2] - t.o[2];
    if (Math.abs(Math.hypot(vx, vz) - t.R) > W / 2) return null;
    if (vx * t.a[0] + vz * t.a[2] < -0.01 || vx * t.b[0] + vz * t.b[2] < -0.01) return null;
    const y = arcHeight(t, p[0], p[2]);
    if (!t.bank) return { y, n: UP, t };
    const e = 0.25;
    const hx = (arcHeight(t, p[0] + e, p[2]) - arcHeight(t, p[0] - e, p[2])) / (2 * e);
    const hz = (arcHeight(t, p[0], p[2] + e) - arcHeight(t, p[0], p[2] - e)) / (2 * e);
    return { y, n: norm([-hx, 1, -hz]), t };
  }
  return null;   // loops are driven in "loop mode", see below
}
function groundAt(trk, p) {
  const list = trk.cells.get(Math.round(p[0] / S) + ',' + Math.round(p[2] / S));
  if (!list) return null;
  let best = null;
  for (const t of list) {
    const s = surfaceAt(t, p);
    if (!s || s.y > p[1] + 1.0) continue;
    if (!best || s.y > best.y) best = s;
  }
  return best;
}
function loopAt(trk, p) {
  const list = trk.cells.get(Math.round(p[0] / S) + ',' + Math.round(p[2] / S));
  return list ? list.find(t => t.kind === 'loop' && Math.abs(p[1] - t.y0) < 1.5) : null;
}

function moveCar(car, trk) {
  const next = add(car.pos, mul(car.vel, DT));
  if (trk.hasCrossings && !car.grounded && car.vel[1] > 0) {
    const layers = trk.cells.get(Math.round(next[0] / S) + ',' + Math.round(next[2] / S)) || [];
    for (const t of layers) {
      if (!t.aboveTrack) continue;
      const surface = surfaceAt(t, next);
      if (!surface) continue;
      const underside = surface.y - THICK / surface.n[1];
      const roofHeight = 1.8;
      if (car.pos[1] < underside && next[1] + roofHeight >= underside) {
        next[1] = Math.min(next[1], underside - roofHeight);
        car.vel[1] = 0;
      }
    }
  }
  car.pos = next;
}

// ---------------------------------------------------------------------
// Car physics: simple arcade model, 120 steps per second
// ---------------------------------------------------------------------
const DT = 1 / 120;
const P = { ENGINE: 30, MAXV: 72, BRAKE: 46, REV: 14, MAXREV: 14, DRAG: 0.0021, ROLL: 3,
            G: 32, GRIP: 10, DRIFTGRIP: 1.8, ICEGRIP: 1.6, YAW: 3.3, BOOST: 48,
            DRIFT_IN: 9, DRIFT_OUT: 3.2,   // how fast drift grip fades in and back out (per second)
            YAW_RESP: 26,                  // how fast the car's turning follows the steering (higher = snappier)
            SPRING: 190, DAMP: 13 };       // suspension (only for looks: body bounce on landings)

function newCar(style = 0, version = HANDLING_VERSION) {
  return { pos: [0, 0, 0], prevPos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, steer: 0, grounded: true, n: UP,
           visN: UP, visF: [0, 0, 1], prevN: UP, prevF: [0, 0, 1], speed: 0, vr: 0, latAcc: 0, longAcc: 0,
           spin: 0, impact: 0, onBoost: false, braking: false, onIce: false, loop: null, roll: 0, pitch: 0,
           cls: classFor(style, version), air: 0, landingSettle: 0, lastType: null, drift: 0, yawVel: 0, susp: 0, suspV: 0,
           ev: { loops: 0, jumps: 0, boosts: 0, pads: 0 } };   // counters the game reads for stats
}
function placeCar(car, t, back) {
  const p = sub(t.c, mul(t.d, back));
  Object.assign(car, { pos: [p[0], t.y0, p[2]], vel: [0, 0, 0], yaw: Math.atan2(t.d[0], t.d[2]), steer: 0,
                       grounded: true, n: UP, visN: UP, visF: t.d.slice(), speed: 0, vr: 0, latAcc: 0, longAcc: 0,
                       loop: null, roll: 0, pitch: 0, impact: 0, air: 0, landingSettle: 0, drift: 0, yawVel: 0, susp: 0, suspV: 0 });
  car.prevPos = car.pos.slice(); car.prevN = UP; car.prevF = car.visF;
}
function checkpointRunup(track, gate) {
  // A stationary car needs room to clear a nearby ramp jump. Reuse only the
  // uninterrupted flat road behind this gate, never an earlier turn or gap.
  const next = track.toks.slice(gate.idx + 1).filter(t => !DECOS.has(t)).slice(0, 4).join(' ');
  if (!/^(?:F ){0,2}U G(?: |$)/.test(next)) return 0;
  let tiles = 0;
  for (let i = gate.idx - 1; i >= 0 && tiles < 2; i--) {
    const token = track.toks[i];
    if (DECOS.has(token)) continue;
    if (token !== 'F' && token !== 'B') break;
    tiles++;
  }
  return tiles * S;
}
function engine(vf, c, cls = CLASSES[0]) {
  const th = +c.throttle || 0, br = +c.brake || 0;   // 0..1, so controller triggers work
  const braking = cls.BRAKE ?? P.BRAKE;
  if (th) vf += vf < 0 ? braking * DT * th : Math.max(0, cls.ENGINE * (1 - vf / cls.MAXV)) * DT * th;
  if (br) vf = vf > 0.3 ? Math.max(0, vf - braking * DT * br) : Math.max(-P.MAXREV, vf - P.REV * DT * br);
  if (!th && !br) vf -= Math.sign(vf) * Math.min(Math.abs(vf), P.ROLL * DT);
  return vf - vf * Math.abs(vf) * P.DRAG * DT;
}

function physics(car, trk, c) {
  car.prevPos = car.pos.slice(); car.prevN = car.visN; car.prevF = car.visF;
  const groundSteer = car.grounded && !car.loop && !car.dailyCalibration;
  const unwind = c.steer * car.steer < 0 || Math.abs(c.steer) < Math.abs(car.steer);
  let rate, steerTime = DT;
  if (groundSteer) {
    // Return to center briskly. At speed, build new lock more gradually so a
    // brief tap can adjust the racing line without committing to a full turn.
    const returnRate = 24;
    if (c.steer * car.steer < 0) {
      // Spend the return rate only on the old lock, even if we cross zero mid-step.
      const oldLock = Math.abs(car.steer);
      car.steer = Math.sign(car.steer) * Math.max(0, oldLock - returnRate * DT);
      steerTime = Math.max(0, DT - oldLock / returnRate);
    }
    rate = Math.abs(c.steer) < Math.abs(car.steer) ? returnRate : lerp(13.5, 7.3, smooth(18, 45, Math.abs(car.speed)));
  } else {
    rate = (c.steer === 0 || Math.sign(c.steer) !== Math.sign(car.steer)) ? 11 : 7.5;
  }
  car.steer += clamp(c.steer - car.steer, -rate * steerTime, rate * steerTime);
  car.onBoost = false; car.braking = false; car.onIce = false;
  car.suspV += (-P.SPRING * car.susp - P.DAMP * car.suspV) * DT;
  car.susp = clamp(car.susp + car.suspV * DT, -0.32, 0.14);
  if (car.loop) return loopStep(car, c);

  const g = groundAt(trk, car.pos);
  if (!g || (g.t.belowTrack && car.pos[1] - g.y > 1.5)) {   // a loop may have another road underneath
    const lt = loopAt(trk, car.pos);
    if (lt) {
      const vx = car.pos[0] - lt.c[0], vz = car.pos[2] - lt.c[2];
      const along = vx * lt.d[0] + vz * lt.d[2], side = vx * lt.r[0] + vz * lt.r[2];
      const vf = dot(car.vel, lt.d);
      if (along < -S / 2 + 4 && Math.abs(side) < W / 2 + 0.5 && Math.abs(car.pos[1] - lt.y0) < 1.5 && vf > 1) {
        const th = Math.max(0, (along + S / 2) / (LOOP_R + S / TAU));
        car.loop = { t: lt, th, s: side - LOOP_A * Math.sin(th), v: vf };
        car.yaw = Math.atan2(lt.d[0], lt.d[2]);
        return loopStep(car, c);
      }
    }
  }
  const grounded = !!g && (car.pos[1] - g.y) <= (car.grounded ? 0.45 : 0.02);

  const cls = car.cls || CLASSES[0];
  if (grounded) {
    const n = g.n, vn = dot(car.vel, n), type = g.t.type;
    // Reapply tire grip over the first 0.2 s after a jump. Tiny surface seams
    // and glancing contacts produce little or no settling.
    car.landingSettle = !car.grounded && !car.dailyCalibration
      ? smooth(0.12, 0.32, car.air) * smooth(1, 6, -vn) : Math.max(0, car.landingSettle - DT * 5);
    if (!car.grounded && vn < -4) car.impact = Math.max(car.impact, -vn);
    if (!car.grounded && vn < -1) car.suspV -= Math.min(-vn, 26) * 0.17;
    if (!car.grounded && car.air > 0.6) car.ev.jumps++;
    car.air = 0;
    if (car.grounded || vn < 0) car.vel = sub(car.vel, mul(n, vn));
    car.pos[1] = g.y;
    const hd = [Math.sin(car.yaw), 0, Math.cos(car.yaw)];
    const fwd = norm(sub(hd, mul(n, dot(hd, n)))), right = cross(fwd, n);
    let vf = dot(car.vel, fwd), vr = dot(car.vel, right);
    const vf0 = vf;
    if (c.brake && vf > 12) car.braking = true;
    vf = engine(vf, c, cls);
    const gp = sub([0, -P.G, 0], mul(n, -P.G * n[1]));            // gravity along a slope
    const bankHold = g.t.bank ? clamp(1 - Math.abs(vf) / 30, 0.12, 1) : 1;   // fast cars stick to banked turns
    vf += dot(gp, fwd) * DT; vr += dot(gp, right) * DT * bankHold;
    if (type === 'boost') { vf += (cls.BOOST ?? P.BOOST) * DT; car.onBoost = true; if (car.lastType !== 'boost') car.ev.boosts++; }
    if (type === 'ice') car.onIce = true;
    const wetGrip = car.gripMul || 1;
    const roadGrip = (car.onIce ? cls.ICEGRIP : cls.GRIP) * wetGrip;
    let grip = roadGrip, yawScale = 1;
    if (vf <= 6) car.drift = 0;
    else if (c.hand || car.drift > 0) {
      const hand = clamp(Number(c.hand) || 0, 0, 1);
      const slipAngle = Math.atan2(vr, vf);
      const slip = smooth(0.06, 0.55, Math.abs(slipAngle));
      // A right-turning car slides outward to its left (negative vr);
      // steering left then unwinds the yaw and lets the rear tires bite.
      const counter = Math.max(0, car.steer * Math.sign(slipAngle)) * slip;
      const engage = Math.abs(car.steer) > 0.12 || car.drift > 0 ? hand : 0;
      const release = P.DRIFT_OUT * lerp(1, 0.32, slip) * (1 + 2 * counter);
      car.drift += clamp(engage - car.drift, -release * DT, P.DRIFT_IN * DT);
      const driftGrip = (car.onIce ? 0.58 * cls.ICEGRIP : cls.DRIFTGRIP) * wetGrip;
      grip = lerp(roadGrip, lerp(driftGrip, roadGrip, counter * cls.CATCH), car.drift);
      const limitYaw = smooth(0.55, 0.95, Math.abs(slipAngle));
      yawScale = lerp(1, cls.DRIFTYAW * (1 - 0.44 * Math.max(limitYaw, counter)), car.drift);
      vf *= Math.exp(-DT * (0.16 * hand + 0.05 * car.drift));
    }
    const lateralGrip = grip - (car.landingSettle || 0) * Math.max(0, grip - 4);
    vr *= Math.exp(-lateralGrip * DT);
    car.vel = add(mul(fwd, vf), mul(right, vr));
    if (type === 'mover') {   // the moving road carries the car sideways
      const dv = MOVER_A * MOVER_W * Math.cos(SIM.t * MOVER_W + g.t.phase);
      car.pos = add(car.pos, mul(g.t.r, dv * DT));
    }
    car.lastType = type;
    if (type === 'jump' && Math.abs(g.along) < 4.5 && Math.abs(g.side) < 4.8 && vf > 3) {   // jump pad: launch!
      car.vel[1] = Math.max(car.vel[1], 21); car.pos[1] += 0.05; car.ev.pads++;
      car.grounded = false; moveCar(car, trk);
      car.visF = norm(sub(hd, mul(car.visN, dot(hd, car.visN)))); car.speed = vf; car.impact = 0;
      return;
    }
    const sp = Math.abs(vf), sf = clamp(sp / 7, 0, 1) / (1 + sp / 42);
    // Broaden the turning circle at highway speeds. Intentional handbrake
    // slides regain the class's full drift authority as the rear tires let go.
    if (!car.dailyCalibration) {
      const reduction = lerp(0.27, 0.19, Math.abs(car.steer)) * smooth(23, 50, sp);
      yawScale *= 1 - reduction * (1 - car.drift);
    }
    const yawWant = -car.steer * cls.YAW * sf * (vf < 0 ? -1 : 1) * yawScale * (car.onIce ? 0.8 : 1) * (g.t.bank ? 1.2 : 1);
    const sheddingYaw = c.steer === 0 || unwind || car.yawVel * yawWant < 0;
    const yawResponse = groundSteer ? (sheddingYaw ? 53 : 32) : P.YAW_RESP;
    car.yawVel += (yawWant - car.yawVel) * (1 - Math.exp(-yawResponse * DT));
    const yawRate = car.yawVel;
    car.yaw += yawRate * DT;
    car.n = n; car.speed = vf; car.vr = vr;
    car.latAcc = yawRate * vf; car.longAcc = (vf - vf0) / DT;
    car.spin += vf / 0.46 * DT;
    car.visN = norm(lerp3(car.visN, n, 1 - Math.exp(-14 * DT)));
  } else {
    car.air += DT; car.lastType = null; car.landingSettle = 0;
    car.vel[1] -= P.G * DT;
    car.vel = mul(car.vel, 1 - len(car.vel) * P.DRAG * DT);
    // Steer the chassis without moving the airborne trajectory. Releasing
    // the control or countersteering arrests rotation faster than building it.
    if (car.dailyCalibration) car.yawVel = -car.steer * 0.9;
    else {
      const airYaw = -car.steer * (cls.AIR ?? 1.5);
      const airResponse = Math.abs(c.steer) < 0.06 || airYaw * car.yawVel < 0 ? 13 : 7;
      car.yawVel += (airYaw - car.yawVel) * (1 - Math.exp(-airResponse * DT));
    }
    car.yaw += car.yawVel * DT;
    car.drift = Math.max(0, car.drift - P.DRIFT_OUT * DT);
    const hv = Math.hypot(car.vel[0], car.vel[2]), pa = clamp(Math.atan2(car.vel[1], Math.max(hv, 4)) * 0.6, -0.55, 0.3);
    const hd0 = [Math.sin(car.yaw), 0, Math.cos(car.yaw)];
    const upP = [-hd0[0] * Math.sin(pa), Math.cos(pa), -hd0[2] * Math.sin(pa)];   // "up" tilted so the nose points along the flight path
    car.visN = norm(lerp3(car.visN, upP, 1 - Math.exp(-3.5 * DT)));
    car.speed = len(car.vel); car.vr = 0; car.latAcc = 0; car.longAcc = 0;
    car.spin += car.speed / 0.46 * DT * 0.98;
  }
  car.grounded = grounded;
  moveCar(car, trk);
  const hd = [Math.sin(car.yaw), 0, Math.cos(car.yaw)];
  car.visF = norm(sub(hd, mul(car.visN, dot(hd, car.visN))));
}

// the car follows the loop's path; it falls off if it is too slow at the top
function loopStep(car, c) {
  const L = car.loop, t = L.t;
  const d1 = loopDeriv(t, L.th), sp = len(d1), T = mul(d1, 1 / sp);
  const n = norm(cross(t.r, T));
  let v = L.v; const v0 = v;
  if (c.brake && v > 12) car.braking = true;
  v = engine(v, c, car.cls || CLASSES[0]);
  v += -P.G * T[1] * DT;
  const T2 = norm(loopDeriv(t, L.th + 0.02)), kap = len(sub(T2, T)) / (sp * 0.02);
  const support = v * v * kap + P.G * n[1];
  L.s += c.steer * 5 * DT;
  if ((support < 0 && L.th > 0.5 && L.th < TAU - 0.5) || Math.abs(L.s) > W / 2 + 0.3) {
    car.loop = null; car.vel = mul(T, v); car.grounded = false;
    car.yaw = Math.atan2(T[0], T[2]);
    car.pos = add(car.pos, mul(car.vel, DT));
    return;
  }
  L.th += v * DT / sp;
  if (L.th < 0) {            // rolled back out of the loop
    car.loop = null;
    car.pos = add(add(loopPoint(t, 0), mul(t.r, L.s)), mul(t.d, -0.05));
    car.vel = mul(t.d, v); car.grounded = true; car.visN = UP; car.visF = t.d.slice(); car.n = UP;
    return;
  }
  if (L.th >= TAU) {         // out the other end
    car.loop = null; car.ev.loops++;
    car.pos = add(add(loopPoint(t, TAU), mul(t.r, L.s)), mul(t.d, 0.05));
    car.vel = mul(t.d, v); car.grounded = true; car.yaw = Math.atan2(t.d[0], t.d[2]);
    car.visN = UP; car.visF = t.d.slice(); car.n = UP; car.speed = v;
    return;
  }
  L.v = v; car.yawVel = 0; car.drift = 0;
  car.pos = add(loopPoint(t, L.th), mul(t.r, L.s));
  car.vel = mul(T, v); car.speed = v; car.vr = 0; car.latAcc = 0; car.longAcc = (v - v0) / DT;
  car.n = n; car.visN = n; car.visF = T; car.grounded = true;
  car.spin += v / 0.46 * DT;
}

// which start / checkpoint / finish gates is the car passing through?
function gatesAt(trk, p) {
  const out = [];
  for (const t of trk.triggers) {
    const vx = p[0] - t.c[0], vz = p[2] - t.c[2];
    const along = vx * t.d[0] + vz * t.d[2], side = vx * t.r[0] + vz * t.r[2];
    if (Math.abs(along) <= 2.5 && Math.abs(side) <= W / 2 + 1 && p[1] >= t.y0 - 2 && p[1] <= t.y0 + 9) out.push(t);
  }
  return out;
}

// simple autopilot used by tests to check tracks and set medal times
function autopilot(car, trk, state, opts = {}) {
  const path = trk.path;
  let bi = state.idx, bd = 1e9;
  for (let k = Math.max(0, state.idx - 40); k < Math.min(path.length, state.idx + 30); k++) {
    const p = path[k].p, dd = Math.hypot(p[0] - car.pos[0], p[2] - car.pos[2]) + Math.abs(p[1] - car.pos[1]) * 0.5;
    if (dd < bd) { bd = dd; bi = k; }
  }
  state.idx = bi;
  const speed = len(car.vel);
  if (car.loop) return { throttle: 1, brake: 0, steer: clamp(-car.loop.s * 0.3, -1, 1), hand: 0 };
  // The live pilot looks farther into fast turns to allow for the wider turning circle.
  const look = 6 + speed * (car.dailyCalibration ? 0.22 : 0.29);
  let ti = bi, acc = 0;
  while (ti < path.length - 1 && acc < look) { const a = path[ti].p, b = path[ti + 1].p; acc += Math.hypot(b[0] - a[0], b[2] - a[2]); ti++; }
  const tp = path[ti].p;
  let diff = Math.atan2(tp[0] - car.pos[0], tp[2] - car.pos[2]) - car.yaw;
  while (diff > Math.PI) diff -= TAU; while (diff < -Math.PI) diff += TAU;
  const scale = opts.speedScale || 1;
  let lim = 999, dist = 0;
  for (let k = bi; k < path.length - 1 && dist < speed * speed / 80 + 15; k++) {
    lim = Math.min(lim, path[k].spd * scale); const a = path[k].p, b = path[k + 1].p; dist += Math.hypot(b[0] - a[0], b[2] - a[2]);
  }
  if (!car.dailyCalibration) lim *= 1 - 0.115 * smooth(32, 54, lim / scale);
  const steer = clamp(-diff * (car.dailyCalibration ? 3 : 3.55), -1, 1);
  return { throttle: speed < lim ? 1 : 0, brake: speed > lim + 3 ? 1 : 0, steer,
           hand: opts.drift && Math.abs(diff) > 0.35 && speed > 20 ? 1 : 0 };
}

// drive a whole track with the autopilot (no drawing). Used to check tracks and to set medal times.
function raceSim(trk, opts = {}) {
  const car = newCar(opts.cls || 0, opts.version ?? HANDLING_VERSION), keepT = SIM.t;
  if (opts.dailyCalibration) car.dailyCalibration = true;
  placeCar(car, trk.start, S * 0.3);
  const st = { idx: 0 }, cps = new Set();
  let steps = 0, respawns = 0, lastCp = null;
  const maxSteps = (opts.maxSecs || 150) / DT;
  try {
    while (steps < maxSteps) {
      SIM.t = steps * DT;
      physics(car, trk, autopilot(car, trk, st, opts));
      steps++;
      for (const t of gatesAt(trk, car.pos)) {
        if (t.type === 'cp' && !cps.has(t)) { cps.add(t); lastCp = t; }
        if (t.type === 'finish' && cps.size >= trk.cpCount) return { ok: true, time: steps * DT, respawns };
      }
      if (car.pos[1] < trk.minY - 12 && !car.loop) {
        if (++respawns > (opts.maxRespawns ?? 4)) return { ok: false, respawns };
        if (lastCp) placeCar(car, lastCp, checkpointRunup(trk, lastCp)); else placeCar(car, trk.start, S * 0.3);
        let bi = 0, bd = 1e9;
        trk.path.forEach((q, k) => { const d = Math.hypot(q.p[0] - car.pos[0], q.p[2] - car.pos[2]) + Math.abs(q.p[1] - car.pos[1]); if (d < bd) { bd = d; bi = k; } });
        st.idx = bi;
      }
    }
    return { ok: false, respawns, timeout: true };
  } finally { SIM.t = keepT; }
}
const r05 = x => Math.round(x * 20) / 20;
function medalsFrom(normal, best) {
  const gold = r05(normal - 0.1), author = r05(Math.min(best + 0.25, gold - 0.5));
  return [author, gold, r05(gold * 1.09), r05(gold * 1.22)];
}

// ---------------------------------------------------------------------
// Daily track: built from the date, then test-driven by the autopilot
// ---------------------------------------------------------------------
function generateDaily(seedStr, themeKey) {
  const dailyTrack = tokens => buildTrack(tokens, { flatOccupancy: true });
  const chunks = [
    [['F'], 3], [['F', 'F'], 2], [['B', 'F'], 1], [['R', 'F'], 1.4], [['L', 'F'], 1.4], [['RR', 'F'], 1.2], [['LL', 'F'], 1.2],
    [['RB', 'F'], 0.8], [['LB', 'F'], 0.8], [['WR', 'F'], 0.45], [['WL', 'F'], 0.45], [['U', 'G', 'v', 'F'], 0.8],
    [['U', 'F', 'D', 'F'], 0.5], [['B', 'F', 'O', 'F'], 0.6], [['B', 'J', 'G', 'G', 'F', 'F'], 0.45], [['H', 'H', 'F'], 0.4],
    [['I', 'I', 'F'], themeKey === 'snow' ? 0.7 : 0.15], [['M', 'F'], 0.25],
  ];
  const total = chunks.reduce((s, c) => s + c[1], 0);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rnd = rng(parseInt(hashStr(seedStr + ':' + attempt), 36) % 1000000007);
    const pick = () => { let x = rnd() * total; for (const [c, w] of chunks) { x -= w; if (x <= 0) return c; } return ['F']; };
    const toks = ['S', 'F', 'B', 'F'];
    let sinceCp = 0, fails = 0;
    const target = 30 + Math.floor(rnd() * 12);
    while (toks.length < target && fails < 80) {
      let chunk = pick();
      if (sinceCp >= 7) chunk = ['C', ...chunk];
      if (dailyTrack(toks.concat(chunk)).errors.length) { fails++; continue; }
      toks.push(...chunk); sinceCp = chunk[0] === 'C' ? chunk.length - 1 : sinceCp + chunk.length;
    }
    const ending = [['F', 'E', 'F', 'F'], ['E', 'F', 'F'], ['E']].find(e => !dailyTrack(toks.concat(e)).errors.length);
    if (!ending) continue;
    toks.push(...ending);
    const trk = dailyTrack(toks);
    if (trk.errors.length || trk.cpCount < 2) continue;
    // Today's course and medal times must reproduce the original calendar
    // on a fresh install as well as one where this date was already cached.
    // The calendar was made with the version 5 car: keep it, so every date keeps its track and medals.
    const calibration = { maxRespawns: 0, dailyCalibration: true, version: 5 };
    const normal = raceSim(trk, calibration);
    if (!normal.ok) continue;
    const fast = [1.16, 1.24].map(s => raceSim(trk, { ...calibration, speedScale: s })).filter(r => r.ok).map(r => r.time);
    return { code: toks.join(' '), medals: medalsFrom(normal.time, Math.min(normal.time, ...fast)), attempt };
  }
  return null;
}

const WORLD_ORDER = ['valley', 'desert', 'snow', 'city'];

const ORIGINAL_SUNNY_START = {
  id: 'v1', world: 'valley', name: 'Sunny Start', medals: [23.3, 24.6, 26.8, 30.0],
  code: 'S F B F R F F C U G F F L F B F RR F C F D F LL F F U G v F R F C F B F RR F F E F F',
};
const TRACKS = [
  { id: 'v1', recordId: 'v1r2', world: 'valley', name: 'Sunny Start', medals: [22.9, 24.2, 26.4, 29.6],
    previousMedals: ORIGINAL_SUNNY_START.medals,
    code: 'S F F F R B F C U G F F L F B F RR F C F D F LL F F U G v F R F C F B F RR F F E F F' },
  { id: 'v2', world: 'valley', name: 'Windmill Bend', medals: [22.85, 23.5, 25.6, 28.65],
    code: 'S F B F F RB F C F F U G F D F LB F B F F R F C F L F F RB F F C F LL F B F F E F F' },
  { id: 'v3', world: 'valley', name: 'Loop Lake', medals: [24.4, 24.9, 27.15, 30.4],
    code: 'S F B F F O F C F R F F B F F O F LB F C F U G v F F R F B F RB F F C F F O F F E F F' },
  { id: 'v4', world: 'valley', name: 'Hilltop Hop', medals: [24.85, 25.75, 28.05, 31.4],
    code: 'S F B F U F D F RR F C F U F F D F LL F B J G G F F C F R F B F U G v F LB F F C F L F B F F E F F' },
  { id: 'v5', world: 'valley', name: 'River Run', medals: [23.65, 24.35, 26.55, 29.7],
    code: 'S F B F H H F RB F C F F L F H H H F B F RR F C F U G v F LB F H H F F C F R F B F F E F F' },
  { id: 'v6', world: 'valley', name: 'Barn Storm', medals: [27.85, 28.6, 31.15, 34.9],
    code: 'S F F M F R F WR F C F B F O F L F M M F RR F C F U G v F R F WL F B F C F R F O F F E F F' },
  { id: 'd1', world: 'desert', name: 'Dust Devil', medals: [23.3, 23.8, 25.95, 29.05],
    code: 'S F B F F U U G v v F F RR F C B F U G v F F L F F B F F O F C F RB F F U G v F LL F C F B F F E F F' },
  { id: 'd2', world: 'desert', name: 'Mesa Loop', medals: [27.45, 28.35, 30.9, 34.6],
    code: 'S F B F O F F RB F C F B F O F R F F U G v F L F C F F B F O F LB F F R F C F B F F RR F E F F' },
  { id: 'd3', world: 'desert', name: 'Canyon Chaos', medals: [31.9, 33.05, 36.0, 40.3],
    code: 'S F B F R F L F F C F RR F U G D F R F B F O F C F LB F F L F R F F C F B F U G v F RB F F F C F LL F F E F F' },
  { id: 'd4', world: 'desert', name: 'Dune Pipes', medals: [27.25, 27.75, 30.25, 33.85],
    code: 'S F B F H H F R F C F B J G G F F LB F H H H F C F U U G v v F RR F B F O F C F L F B J G G F F RB F E F F' },
  { id: 'd5', world: 'desert', name: 'Mirage Mile', medals: [28, 29.1, 31.7, 35.5],
    code: 'S F F R F WR F M F C F L F F WL F B F U F D F C F R F M M F RB F B F O F C F LL F B J G G F F E F F' },
  { id: 'd6', world: 'desert', name: 'Sunset Mesa', medals: [33.9, 34.9, 38.05, 42.6],
    code: 'S F B F O F C F RB F B F U U G v v F F L F H H F C F R F F B F O F LB F M F C F R F WL F B J G G F F L F C F B F O F E F F' },
  { id: 's1', world: 'snow', name: 'First Frost', medals: [23.3, 24.4, 26.6, 29.75],
    code: 'S F B F I I I C F R F F I I F L F B F F RR F C I I I F LL F F B F U G v F RB F F C F E F F' },
  { id: 's2', world: 'snow', name: 'Glacier Jumps', medals: [24.15, 24.65, 26.85, 30.05],
    code: 'S F B F U G v F I I C F RB F F U U G v v F F L F C I I F B F O F R F F U G v F C F LB F B F F E F F' },
  { id: 's3', world: 'snow', name: 'Peak Rush', medals: [36.25, 37.65, 41.05, 45.95],
    code: 'S F B F O F C F RB F I I F L F U U G v v F R F C F B F F O F LB F I I R F C F U G v F RR F B F O F LL F C I I F R F B F F E F F' },
  { id: 's4', world: 'snow', name: 'Frozen Falls', medals: [25.65, 26.15, 28.5, 31.9],
    code: 'S F F I I C F L F WR F I I F U G v F L F B F C I I I F RB F H H F C F R F WL F I I F B F F E F F' },
  { id: 's5', world: 'snow', name: 'Avalanche', medals: [24.85, 25.35, 27.65, 30.95],
    code: 'S F B F U U G v v F I I C F M F R F I I F B J G G F F C F LB F M M F B F O F C I I F RB F U G v F B F E F F' },
  { id: 's6', world: 'snow', name: 'Summit Finale', medals: [40.9, 42.05, 45.85, 51.3],
    code: 'S F B F O F C F I I F R F WR F U U G v v F B F H H F C F L F M F I I F RB F C F B J G G F F O F LB F I I F C F R F M F L F WL F C F B F O F F E F F' },
  { id: 'c1', world: 'city', name: 'Neon Avenue', medals: [24, 24.55, 26.75, 29.95],
    code: 'S F B F F RB F C F F L F WL F U G v F R F C F B F O F L F F C F B F F RR F M F E F F' },
  { id: 'c2', world: 'city', name: 'Downtown Drift', medals: [26.8, 28.25, 30.8, 34.45],
    code: 'S F B F R F L F C F F R F R F B F L F C F L F F R F U F D F C F L F B F RR F E F F' },
  { id: 'c3', world: 'city', name: 'Skyline Loop', medals: [23.55, 24.05, 26.2, 29.35],
    code: 'S F B F O F C F B F O F R F U U G v v F L F C F B J G G F F O F RB F C F B F O F E F F' },
  { id: 'c4', world: 'city', name: 'Harbor Lights', medals: [23.55, 24.3, 26.5, 29.65],
    code: 'S F B F H H F R F M F C F B F H H H F LB F M M F C F L F WR F B F H H F C F R F F E F F' },
  { id: 'c5', world: 'city', name: 'Rooftop Rush', medals: [24.15, 24.65, 26.85, 30.05],
    code: 'S F B F U F U F C F B F R F B U G G v v F L F U G v F C F B J G G F F RB F D F D F C F LL F B F F E F F' },
  { id: 'c6', world: 'city', name: 'Midnight Express', medals: [36.7, 37.3, 40.65, 45.5],
    code: 'S F B F O F C F R F WR F B F U U G v v F F L F H H F C F M F I I F LB F C F B J G G F F O F RB F C F L F WL F M M F C F B F O F F E F F' },
];

const SHOWCASE = {
  id: 'neon-eight', name: 'Neon Figure Eight', world: 'city', medals: [26.9, 27.1, 29.55, 33.05],
  code: 'S F F F B F F C F F F F RB F C F RB U U U F RB F C F F F F D F B F F LB F LB F C F B J G G F F RB D D F E F F',
};
// Staff tracks: picked by the Track Rush team, shown first in Community. Add new picks here.
const STAFF_TRACKS = [
  SHOWCASE,
  { id: 'st-canyon', name: 'Canyon Switchback', world: 'desert', medals: [26.35, 27.2, 29.65, 33.2],
    code: 'S F B F F F F LL F RB F C R F F U G v F C R F LL F F M F C LL F F F F LB F C L F F E F F' },
  { id: 'st-frost', name: 'Frostbite Flyer', world: 'snow', medals: [25.55, 26.25, 28.6, 32.05],
    code: 'S F B F R F M F F B J G G F F C F RR F L F RB F C RB F U F D F B F O F C R F M F F E F F' },
  { id: 'st-meadow', name: 'Meadow Loops', world: 'valley', medals: [25.25, 25.75, 28.05, 31.4],
    code: 'S F B F LB F B F O F F C LL F LL F RB F F C RR F LL F B F O F C LL F LL F F F E F F' },
  { id: 'st-downtown', name: 'Downtown Dash', world: 'city', medals: [23.65, 24.15, 26.3, 29.45],
    code: 'S F B F F F F F B F LB F C R F RR F B F O F C F F F B F RB F C F F B J G G F F C WR F F E F F' },
  // Player tracks from the first Community list. recordId keeps their existing leaderboard times;
  // the medals are the builders' own verified times.
  { id: 'st-pista-sagrada', recordId: 'c1j3x42p', name: 'Pista Sagrada', by: 'Oki', world: 'desert', medals: [21.95, 23.27, 25.25, 28.54],
    code: 'S F B M tree tree tree tree tree ad ad U LL R O I RB H R F C B WL F RB B J G G F F RB R L B F RR D U F B E' },
  { id: 'st-evil-snowlaris', recordId: 'cv6qxru', name: 'Evil Snowlaris', by: 'Turan1545', world: 'snow', medals: [30.35, 32.18, 34.91, 39.46],
    code: 'S F F F O H RB LL C B R RB D J ^ v G RB D WL C I H B F R R LL E F F' },
];

const DAY_ONE = Date.UTC(2026, 10, 15);
const FOUR_WORLD_DAILY_START = 8;

const GHOST_EVERY = 4, CD_STEP = 66;

const NAME_BLOCK_ANYWHERE = ['fuck', 'cunt', 'nigger', 'nigga', 'faggot', 'asshole', 'motherf', 'orospu', 'siktir',
  'sikerim', 'sikeyim', 'yarrak', 'amcik', 'qehbe', 'gehbe', 'kahpe', 'pezevenk', 'dalbayob', 'qancig', 'blyat', 'blyad',
  'pizda', 'mudak', 'pidor', 'pidar', 'yebat', 'zalupa', 'gandon', 'блят', 'бляд', 'хуй', 'пизд', 'ебат', 'ебан', 'пидор',
  'мудак', 'гандон'];
const NAME_BLOCK_WORDS = new Set(['shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'whore', 'slut', 'sluts', 'wank',
  'wanker', 'twat', 'retard', 'retarded', 'rape', 'rapist', 'hitler', 'nazi', 'porn', 'porno', 'pussy', 'penis', 'vagina',
  'dildo', 'bastard', 'fag', 'fags', 'cock', 'dick', 'dicks', 'sex', 'sexy', 'amk', 'aq', 'sik', 'sikis', 'pic', 'suka',
  'xuy', 'ebat', 'jopa', 'gavat', 'сука', 'жопа']);
const NAME_LOOKALIKE = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't' };
function blockedRacingName(value) {
  if (typeof value !== 'string') return false;
  const plain = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ə/g, 'e').replace(/ı/g, 'i')
    .replace(/(\p{L})([0-9!|@$]+)(?=\p{L})/gu, (m, letter, run) => letter + Array.from(run, c => NAME_LOOKALIKE[c]).join(''));
  const tokens = plain.split(/[^\p{L}]+/u).filter(Boolean), words = tokens.slice();
  let spelled = '';
  for (const t of tokens.concat([''])) {
    if (t.length === 1) spelled += t;
    else { if (spelled.length > 2) words.push(spelled); spelled = ''; }
  }
  return words.some(w => NAME_BLOCK_WORDS.has(w) || NAME_BLOCK_ANYWHERE.some(stem => w.includes(stem)));
}
// A name from another player or an older game copy: shown only if it passes the filter.
function safeRacingName(value, fallback = 'Racer') {
  return typeof value === 'string' && value && !blockedRacingName(value) ? value : fallback;
}
function normalizeRacingName(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFC').replace(/\s+/gu, ' ')
    .replace(/[<>\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '').replace(/ +/g, ' ').trim();
  const name = Array.from(cleaned).slice(0, 16).join('').replace(/[\u200c\u200d]+$/u, '').trimEnd();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) && !blockedRacingName(name) ? name : '';
}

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

const TAG_IDS = new Set(["tag-late-braker","tag-apex-hunter","tag-kerb-surfer","tag-night-shift","tag-slipstream","tag-photo-finish","tag-pole-sitter","tag-lap-legend","tag-rookie","tag-sunday-driver","tag-night-owl","tag-full-send","tag-speed-freak","tag-ice-cold","tag-drift-lord","tag-endless"]), TAG_COLOR_IDS = new Set(["ink-ice","ink-apricot","ink-lilac","ink-seafoam","ink-podium-gold","ink-rose","ink-lemon","ink-sky","ink-lava","ink-emerald","ink-platinum"]);

export { buildTrack, physics, newCar, placeCar, checkpointRunup, gatesAt, generateDaily, hashStr, validCarLook, classFor, EndlessCore,

  SIM, DT, S, HANDLING_VERSION, OWNER_CAR_STYLE, WORLD_ORDER, ORIGINAL_SUNNY_START, TRACKS, STAFF_TRACKS, DAY_ONE,

  FOUR_WORLD_DAILY_START, GHOST_EVERY, CD_STEP, blockedRacingName, normalizeRacingName, TAG_IDS, TAG_COLOR_IDS };
