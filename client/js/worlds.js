'use strict';
/* Track Rush — worlds: themes, the 24 tracks, scenery, car models and sign textures.
   Everything here builds plain arrays of triangles; drawing is in render.js. */

// ---------------------------------------------------------------------
// Themes and tracks
// ---------------------------------------------------------------------
const THEMES = {
  valley: {
    name: 'GREEN VALLEY', fog: [0.80, 0.87, 0.92], skyMid: [0.55, 0.77, 0.93], skyTop: [0.17, 0.42, 0.80],
    nightFog: [0.11, 0.15, 0.18],
    sun: norm([-0.72, 0.52, 0.38]), sunCol: [1.0, 0.92, 0.78], skyAmb: [0.46, 0.52, 0.62], gndAmb: [0.32, 0.32, 0.28],
    fogRange: [200, 1500], ground: [[0.34, 0.55, 0.28], [0.47, 0.63, 0.32]], asphalt: [0.31, 0.33, 0.36],
    slab: [0.72, 0.70, 0.68], pillar: [0.80, 0.77, 0.72], ambient: 'pollen', ads: [0, 1, 2, 3, 4, 5], hills: 34,
  },
  desert: {
    name: 'DESERT CANYON', fog: [0.93, 0.85, 0.76], skyMid: [0.56, 0.77, 0.92], skyTop: [0.16, 0.42, 0.80],
    nightFog: [0.20, 0.13, 0.16],
    sun: norm([0.42, 0.62, -0.45]), sunCol: [1.0, 0.90, 0.74], skyAmb: [0.48, 0.50, 0.58], gndAmb: [0.42, 0.35, 0.28],
    fogRange: [220, 1500], ground: [[0.86, 0.62, 0.40], [0.93, 0.72, 0.47]], asphalt: [0.34, 0.35, 0.37],
    slab: [0.80, 0.66, 0.52], pillar: [0.82, 0.68, 0.54], ambient: 'dust', ads: [0, 3, 4, 5, 7, 2], hills: 18,
  },
  snow: {
    name: 'SNOW PEAKS', fog: [0.84, 0.90, 0.95], skyMid: [0.58, 0.76, 0.93], skyTop: [0.20, 0.42, 0.78],
    nightFog: [0.17, 0.23, 0.32],
    sun: norm([0.65, 0.38, 0.55]), sunCol: [0.98, 0.92, 0.84], skyAmb: [0.52, 0.60, 0.72], gndAmb: [0.44, 0.49, 0.57],
    fogRange: [190, 1400], ground: [[0.92, 0.95, 0.98], [0.78, 0.85, 0.91]], asphalt: [0.33, 0.36, 0.40],
    slab: [0.78, 0.80, 0.84], pillar: [0.74, 0.76, 0.80], ambient: 'snow', ads: [0, 3, 5, 8, 9, 2], hills: 60,
  },
  city: {   // always raced at night
    name: 'NIGHT CITY', fog: [0.03, 0.045, 0.09], skyMid: [0.05, 0.07, 0.15], skyTop: [0.01, 0.015, 0.05],
    nightFog: [0.09, 0.11, 0.19],
    sun: norm([0.4, 0.6, -0.5]), sunCol: [0.22, 0.27, 0.42], skyAmb: [0.07, 0.09, 0.16], gndAmb: [0.05, 0.05, 0.07],
    fogRange: [140, 1000], ground: [[0.20, 0.24, 0.27], [0.30, 0.32, 0.34]], asphalt: [0.3, 0.31, 0.35],
    slab: [0.42, 0.43, 0.47], pillar: [0.38, 0.39, 0.43], ambient: 'none', ads: [0, 3, 5, 4, 2], hills: 0,
  },
};
const WORLD_ORDER = ['valley', 'desert', 'snow', 'city'];

// time of day and weather change the look of any world
function themeWith(base, cond = {}) {
  const t = Object.assign({}, base, { grade: [0.18, 1.07, 1.02], unlit: 1, glow: [1.0, 0.96, 0.87], glowAmt: 0.70, stars: false, wet: 0, night: false, signLight: null });
  if (cond.weather === 'rain') Object.assign(t, { fog: lerp3(base.fog, [0.62, 0.66, 0.72], 0.85), skyMid: [0.58, 0.62, 0.68], skyTop: [0.38, 0.43, 0.52],
    sunCol: mul(base.sunCol, 0.5), skyAmb: lerp3(base.skyAmb, [0.56, 0.59, 0.65], 0.6), fogRange: [60, 620], ambient: 'rain', wet: 1,
    glow: [0.85, 0.87, 0.9], glowAmt: 0.3, grade: [0.16, 0.92, 1.0], unlit: 0.85 });
  if (cond.weather === 'fog') Object.assign(t, { fog: lerp3(base.fog, [0.8, 0.82, 0.85], 0.75), skyMid: lerp3(base.skyMid, [0.8, 0.82, 0.85], 0.8),
    skyTop: lerp3(base.skyTop, [0.7, 0.74, 0.8], 0.7), sunCol: mul(base.sunCol, 0.65), fogRange: [12, 210], glowAmt: 0.5, grade: [0.14, 0.95, 1.0] });
  if (cond.time === 'night') {
    const rain = cond.weather === 'rain', fog = cond.weather === 'fog';
    Object.assign(t, { night: true, sun: norm([base.sun[0], Math.max(base.sun[1], 0.55), base.sun[2]]),
      fog: fog ? [0.09, 0.1, 0.13] : rain ? [0.06, 0.07, 0.09] : [0.03, 0.045, 0.09],
      skyMid: rain || fog ? [0.07, 0.08, 0.1] : [0.04, 0.07, 0.15], skyTop: rain || fog ? [0.04, 0.045, 0.06] : [0.008, 0.015, 0.05],
      sunCol: rain ? [0.16, 0.18, 0.24] : [0.26, 0.31, 0.42], skyAmb: [0.23, 0.27, 0.36], gndAmb: [0.13, 0.16, 0.22],
      fogRange: fog ? [10, 180] : rain ? [50, 520] : [140, 1000], stars: !rain && !fog, glow: [0.75, 0.8, 0.95], glowAmt: rain || fog ? 0.15 : 0.6,
      unlit: 0.35, grade: [0.06, 0.97, 1.0], signLight: [0.78, 0.80, 0.88] });
  }
  if (cond.time === 'night' && cond.weather !== 'fog') {
    // Keep the horizon silhouettes distinct even with the Low lighting shader.
    t.fog = cond.weather === 'rain' ? lerp3(base.nightFog, t.fog, 0.4) : base.nightFog;
    t.skyMid = mul(t.fog, 0.64);
    if (base === THEMES.snow) t.skyAmb = [0.19, 0.26, 0.35];
  }
  t.cond = cond;
  return t;
}
// Older party hosts and daily fallback tracks still use this course.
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
// Drive under the bridge, climb three levels and cross it, then jump the opening straight.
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
const MEDAL_NAMES = ['AUTHOR', 'GOLD', 'SILVER', 'BRONZE'];
const MEDAL_COLS = ['#1fcf7c', '#ffc62e', '#c9d2dc', '#d4864a'];

// ---------------------------------------------------------------------
// Mesh builders
// ---------------------------------------------------------------------
const SURFACE_IDS = { asphalt: 1, ice: 2, glass: 3, trim: 4 };
const TILE_STILL = m4T(0, 0, 0);
function surfaceColor(rgb, surface) { return Object.assign(rgb.slice(), { surface }); }
class MeshBuilder {
  constructor() { this.d = []; this.surfaceSpans = []; }
  markSurface(surface) {
    const start = this.d.length / 9, id = SURFACE_IDS[surface];
    const previous = this.surfaceSpans[this.surfaceSpans.length - 1];
    if (previous && previous.end === start && previous.id === id) previous.end += 3;
    else this.surfaceSpans.push({ start, end: start + 3, id });
  }
  tri(a, b, c, col) {
    if (col.surface) this.markSurface(col.surface);
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
  }
  triC(a, b, c, ca, cb, cc) {
    if (ca.surface && ca.surface === cb.surface && ca.surface === cc.surface) this.markSurface(ca.surface);
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const [p, q] of [[a, ca], [b, cb], [c, cc]]) this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], q[0], q[1], q[2]);
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  hexa(v, col, topCol) {
    this.quad(v[0], v[1], v[2], v[3], col);
    this.quad(v[4], v[5], v[6], v[7], topCol || col);
    for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; this.quad(v[k], v[n], v[n + 4], v[k + 4], col); }
  }
  obox(c, ax, ay, az, hx, hy, hz, col, topCol) {
    const p = (sx, sy, sz) => add(add(add(c, mul(ax, sx * hx)), mul(ay, sy * hy)), mul(az, sz * hz));
    this.hexa([p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1)], col, topCol);
  }
  box(min, max, col, topCol) {
    const c = mul(add(min, max), 0.5), h = mul(sub(max, min), 0.5);
    this.obox(c, [1, 0, 0], UP, [0, 0, 1], h[0], h[1], h[2], col, topCol);
  }
  lbox(o, ax, az, x0, x1, y0, y1, z0, z1, col, topCol) {
    const c = add(add(add(o, mul(ax, (x0 + x1) / 2)), [0, (y0 + y1) / 2, 0]), mul(az, (z0 + z1) / 2));
    this.obox(c, ax, UP, az, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, col, topCol);
  }
  cone(base, r0, r1, height, sides, col, rot = 0, cols) {
    for (let k = 0; k < sides; k++) {
      const a0 = rot + k / sides * TAU, a1 = rot + (k + 1) / sides * TAU, cc = cols ? cols[k % cols.length] : col;
      const b0 = [base[0] + Math.cos(a0) * r0, base[1], base[2] + Math.sin(a0) * r0];
      const b1 = [base[0] + Math.cos(a1) * r0, base[1], base[2] + Math.sin(a1) * r0];
      if (r1 > 0) {
        const t0 = [base[0] + Math.cos(a0) * r1, base[1] + height, base[2] + Math.sin(a0) * r1];
        const t1 = [base[0] + Math.cos(a1) * r1, base[1] + height, base[2] + Math.sin(a1) * r1];
        this.quad(b0, b1, t1, t0, cc);
        this.tri([base[0], base[1] + height, base[2]], t0, t1, cc);
      } else this.tri(b0, b1, [base[0], base[1] + height, base[2]], cc);
    }
  }
  ico(c, sc, col, jitter, rnd) {
    const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    v = v.map(p => { const q = norm(p), j = 1 + (rnd ? (rnd() - 0.5) * jitter : 0); return [c[0] + q[0] * sc[0] * j, c[1] + q[1] * sc[1] * j, c[2] + q[2] * sc[2] * j]; });
    const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (const [a, b, d] of f) this.tri(v[a], v[b], v[d], col);
  }
  wheel(c, r, hw, sides, tyre, rim, rim2) {
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * TAU, a1 = (k + 1) / sides * TAU;
      const p = (s, a, rr = r) => [c[0] + s * hw, c[1] + Math.cos(a) * rr, c[2] + Math.sin(a) * rr];
      this.quad(p(-1, a0), p(1, a0), p(1, a1), p(-1, a1), tyre);
      for (const s of [-1, 1]) {
        this.tri([c[0] + s * hw, c[1], c[2]], p(s, a0, r * 0.62), p(s, a1, r * 0.62), k % 2 ? rim : rim2);
        this.quad(p(s, a0, r * 0.62), p(s, a1, r * 0.62), p(s, a1), p(s, a0), tyre);
      }
    }
  }
}
class TexBuilder {
  constructor() { this.d = []; }
  quad(a, b, c, d, uv, shade = 1) {
    const [u0, v0, u1, v1] = uv;
    for (const [p, u, w] of [[a, u0, v1], [b, u1, v1], [c, u1, v0], [a, u0, v1], [c, u1, v0], [d, u0, v0]]) this.d.push(p[0], p[1], p[2], u, w, shade);
  }
  sign(c, n, w, h, uv, flip) {
    let u = norm(cross(mul(n, -1), UP)); if (flip) u = mul(u, -1);
    const hw = mul(u, w / 2), hh = [0, h / 2, 0];
    this.quad(sub(sub(c, hw), hh), sub(add(c, hw), hh), add(add(c, hw), hh), add(sub(c, hw), hh), uv);
  }
}

const COL = {
  slabBottom: [0.34, 0.33, 0.34], line: [0.96, 0.95, 0.92], curbR: [0.86, 0.17, 0.15], curbW: [0.97, 0.96, 0.94],
  rampLine: [1.0, 0.70, 0.12], boost: [1.0, 0.43, 0.06], boostArrow: [1.0, 0.92, 0.35], ice: [0.72, 0.87, 0.97],
  iceLine: [0.17, 0.42, 0.64], start: [0.12, 0.62, 0.30], cp: [0.13, 0.43, 0.90], gatePost: [0.93, 0.93, 0.93],
  dark: [0.16, 0.17, 0.2], black: [0.07, 0.07, 0.08], white: [0.97, 0.97, 0.96], wood: [0.55, 0.38, 0.22],
  loopSide: [0.20, 0.45, 0.90],
};

// ---------------------------------------------------------------------
// Sign texture atlas
// ---------------------------------------------------------------------
const ATLAS = {
  // Four gate banners share the top 288 px. Each is painted at 1024x96 and squeezed into 72 px rows;
  // the 10:1 gate sign stretches it back to its painted shape.
  start: [0, 0, 1024, 72], cp: [0, 72, 1024, 72], finish: [0, 144, 1024, 72], stage: [0, 216, 1024, 72],
  slot: k => [(k % 2) * 512, 288 + Math.floor(k / 2) * 128, 512, 128],
  small: k => [k * 256, 928, 256, 96],
};
const uvOf = r => [r[0] / 1024, r[1] / 1024, (r[0] + r[2]) / 1024, (r[1] + r[3]) / 1024];
const CHEVRON = 6;

function drawAtlas(cv) {
  let x = cv.getContext('2d');
  x.clearRect(0, 0, 1024, 1024);
  const font = s => s + 'px "Open Sans ExtraBold", "Arial Black", Impact, sans-serif';
  const text = (t, cx, cy, size, fill, opt = {}) => {
    x.save(); x.translate(cx, cy); x.transform(1, 0, opt.skew ?? -0.18, 1, 0, 0);
    x.font = font(size); x.textAlign = 'center'; x.textBaseline = 'middle';
    if (opt.shadow) { x.fillStyle = opt.shadow; x.fillText(t, 4, 4); }
    x.fillStyle = fill; x.fillText(t, 0, 0); x.restore();
  };
  const checker = (rx, ry, rw, rh, sz) => {
    for (let a = 0; a * sz < rw; a++) for (let b = 0; b * sz < rh; b++) {
      x.fillStyle = (a + b) % 2 ? '#141414' : '#f2f2f2'; x.fillRect(rx + a * sz, ry + b * sz, Math.min(sz, rw - a * sz), Math.min(sz, rh - b * sz));
    }
  };
  const stripes = (rx, ry, rw, rh, col) => {
    x.save(); x.beginPath(); x.rect(rx, ry, rw, rh); x.clip(); x.fillStyle = col;
    for (let k = -4; k * 46 < rw + 100; k++) { x.beginPath(); x.moveTo(rx + k * 46, ry + rh); x.lineTo(rx + k * 46 + 22, ry + rh); x.lineTo(rx + k * 46 + 22 + rh * 0.6, ry); x.lineTo(rx + k * 46 + rh * 0.6, ry); x.fill(); }
    x.restore();
  };
  const chevrons = (rx, ry, rw, rh, n, col) => {
    x.fillStyle = col;
    for (let k = 0; k < n; k++) {
      const cx = rx + rw * (k + 0.5) / n, w = rh * 0.32, t = rh * 0.16;
      x.beginPath(); x.moveTo(cx - w, ry + t); x.lineTo(cx - w + rh * 0.2, ry + t); x.lineTo(cx + w * 0.75, ry + rh / 2);
      x.lineTo(cx - w + rh * 0.2, ry + rh - t); x.lineTo(cx - w, ry + rh - t); x.lineTo(cx + w * 0.75 - rh * 0.2, ry + rh / 2); x.fill();
    }
  };
  // gate banners
  const banner = (row, draw) => {
    const off = document.createElement('canvas'); off.width = 1024; off.height = 96;
    const keep = x; x = off.getContext('2d'); draw(); x = keep;
    x.drawImage(off, 0, row * 72, 1024, 72);
  };
  banner(0, () => {
    x.fillStyle = '#16a148'; x.fillRect(0, 0, 1024, 96); stripes(0, 0, 1024, 96, 'rgba(255,255,255,.10)');
    checker(0, 0, 96, 96, 24); checker(928, 0, 96, 96, 24);
    text('START', 512, 52, 72, '#fff', { shadow: 'rgba(0,0,0,.3)' });
  });
  banner(1, () => {
    x.fillStyle = '#1f6fe8'; x.fillRect(0, 0, 1024, 96);
    chevrons(30, 0, 200, 96, 3, 'rgba(255,255,255,.85)'); chevrons(794, 0, 200, 96, 3, 'rgba(255,255,255,.85)');
    text('CHECKPOINT', 512, 52, 60, '#fff', { shadow: 'rgba(0,0,0,.3)' });
  });
  banner(2, () => {
    checker(0, 0, 1024, 96, 32);
    x.fillStyle = '#141414'; x.fillRect(318, 8, 388, 80);
    text('FINISH', 512, 51, 62, '#fff');
  });
  banner(3, () => {   // Endless Rush: the gate between two stages
    x.fillStyle = '#ff5a1f'; x.fillRect(0, 0, 1024, 96); stripes(0, 0, 1024, 96, 'rgba(255,230,120,.16)');
    chevrons(30, 0, 200, 96, 3, '#ffd23f'); chevrons(794, 0, 200, 96, 3, '#ffd23f');
    text('NEXT STAGE', 512, 52, 62, '#fff', { shadow: 'rgba(0,0,0,.3)' });
  });
  // adverts for made-up sponsors
  const ad = (k, draw) => { const [sx, sy] = ATLAS.slot(k); x.save(); x.beginPath(); x.rect(sx, sy, 512, 128); x.clip(); x.translate(sx, sy); draw(); x.restore(); };
  ad(0, () => { x.fillStyle = '#ffd23f'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#141414'; x.fillRect(0, 104, 512, 24);
    text('BRAKE LATER', 256, 52, 64, '#141414'); text('— SAID EVERY CHAMPION, EVER', 256, 116, 15, '#ffd23f', { skew: 0 }); });
  ad(1, () => { x.fillStyle = '#14532d'; x.fillRect(0, 0, 512, 128); checker(0, 0, 64, 128, 16); checker(448, 0, 64, 128, 16);
    text('GREEN VALLEY', 256, 50, 46, '#fff'); text('GRAND PRIX', 256, 96, 30, '#ffd23f'); });
  ad(2, () => { x.fillStyle = '#ff6a1a'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(70, 64, 34, 0, TAU); x.fill();
    x.strokeStyle = '#ffd23f'; x.lineWidth = 7; for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; x.beginPath(); x.moveTo(70 + Math.cos(a) * 42, 64 + Math.sin(a) * 42); x.lineTo(70 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); x.stroke(); }
    text('SUNNY', 300, 44, 52, '#fff', { shadow: 'rgba(0,0,0,.2)' }); text('TYRES', 300, 96, 40, '#fff'); });
  ad(3, () => { x.fillStyle = '#e3262f'; x.fillRect(0, 0, 512, 128); x.fillStyle = 'rgba(255,255,255,.25)';
    for (let k = 0; k < 6; k++) x.fillRect(20, 24 + k * 15, 90 - k * 12, 6);
    text('FULL SEND', 290, 66, 66, '#fff', { shadow: 'rgba(0,0,0,.25)', skew: -0.3 }); });
  ad(4, () => { x.fillStyle = '#f6f1e7'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#c62828'; x.fillRect(0, 0, 512, 14); x.fillRect(0, 114, 512, 14);
    text('TURBO PIES', 256, 56, 58, '#c62828'); text('HOT & FAST SINCE 1987', 256, 96, 18, '#3a2a1a', { skew: 0 }); });
  ad(5, () => { x.fillStyle = '#121a2e'; x.fillRect(0, 0, 512, 128);
    text('TRACK', 190, 64, 60, '#fff'); text('RUSH', 370, 64, 60, '#ff5b1f'); x.fillStyle = '#ffd23f'; x.fillRect(40, 100, 432, 6); });
  ad(CHEVRON, () => { x.fillStyle = '#e3262f'; x.fillRect(0, 0, 512, 128); chevrons(10, 0, 492, 128, 4, '#fff'); });
  ad(7, () => { x.fillStyle = '#b5401c'; x.fillRect(0, 0, 512, 128); stripes(0, 0, 512, 128, 'rgba(255,220,150,.12)');
    text('DESERT DASH', 256, 54, 54, '#ffe2a8', { shadow: 'rgba(0,0,0,.3)' }); text('CANYON CUP', 256, 100, 24, '#fff'); });
  ad(8, () => { x.fillStyle = '#e9f2fb'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#2a5fb8'; x.fillRect(0, 0, 512, 30);
    text('SNOW PEAKS CUP', 256, 15, 20, '#fff', { skew: 0 }); text('ICE IS NICE', 256, 80, 54, '#2a5fb8'); });
  ad(9, () => { x.fillStyle = '#5a3420'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = '#fff'; x.fillRect(46, 40, 54, 60); x.fillRect(100, 52, 16, 30); x.fillStyle = '#5a3420'; x.fillRect(104, 58, 8, 18);
    text('HOT COCOA', 300, 52, 50, '#ffd9a0'); text('WARM HANDS, FAST LAPS', 300, 98, 17, '#fff', { skew: 0 }); });
  // small warning signs
  const sm = (k, draw) => { const [sx, sy] = ATLAS.small(k); x.save(); x.beginPath(); x.rect(sx, sy, 256, 96); x.clip(); x.translate(sx, sy); draw(); x.restore(); };
  sm(0, () => { x.fillStyle = '#1f6fe8'; x.fillRect(0, 0, 256, 96); x.strokeStyle = '#fff'; x.lineWidth = 6;
    for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; x.beginPath(); x.moveTo(56 - Math.cos(a) * 30, 48 - Math.sin(a) * 30); x.lineTo(56 + Math.cos(a) * 30, 48 + Math.sin(a) * 30); x.stroke(); }
    text('ICE', 170, 50, 50, '#fff'); });
  sm(1, () => { x.fillStyle = '#ffd23f'; x.fillRect(0, 0, 256, 96); x.strokeStyle = '#141414'; x.lineWidth = 9;
    x.beginPath(); x.arc(52, 50, 26, 0, TAU); x.stroke(); text('LOOP', 168, 38, 44, '#141414'); text('FULL GAS!', 168, 76, 20, '#141414', { skew: 0 }); });
  sm(2, () => { x.fillStyle = '#ff6a1a'; x.fillRect(0, 0, 256, 96); x.fillStyle = '#fff';
    x.beginPath(); x.moveTo(20, 76); x.lineTo(92, 76); x.lineTo(92, 36); x.fill(); text('JUMP', 172, 50, 48, '#fff'); });
  sm(3, () => { x.fillStyle = '#7b4bd6'; x.fillRect(0, 0, 256, 96); x.fillStyle = '#fff';
    x.fillRect(24, 44, 64, 10); x.beginPath(); x.moveTo(14, 49); x.lineTo(30, 34); x.lineTo(30, 64); x.fill();
    x.beginPath(); x.moveTo(98, 49); x.lineTo(82, 34); x.lineTo(82, 64); x.fill();
    text('TIMING!', 172, 50, 38, '#fff'); });
}

// ---------------------------------------------------------------------
// Road pieces
// ---------------------------------------------------------------------
// Keep the full driving surface on its collision plane. The narrow chamfer
// below its perimeter catches the light on exposed decks and overpasses.
function ribbon(mb, rows, style) {
  const last = rows.length - 1, inset = 0.10 / W;
  const road = surfaceColor(style.top, style.ice ? 'ice' : 'asphalt');
  for (let k = 0; k < last; k++) {
    const a = rows[k], b = rows[k + 1];
    const point = (row, fraction, down = 0) => add(lerp3(row.L, row.R, fraction), mul(row.n, -down));
    const strip = (left, right, colour) =>
      mb.quad(point(a,left), point(a,right), point(b,right), point(b,left), colour);
    // Edge lines and curbs share vertices with the asphalt. This prevents the
    // parallel paint and road surfaces from flickering at a distance.
    if (style.curb) {
      const count = last > 30 ? 24 : 8;
      const kerb = Math.floor((k + 0.5) * count / last) % 2 ? COL.curbR : COL.curbW;
      strip(0, 1 / W, kerb);
      strip(1 / W, 1 - 1 / W, road);
      strip(1 - 1 / W, 1, kerb);
    } else if (style.line) {
      const edge = 0.47 / W, inner = 0.83 / W;
      strip(0, edge, road);
      strip(edge, inner, style.line);
      if (style.pad) {
        // Both power pieces are flat. Cut the inlaid panel out of the road,
        // leaving its footprint free for the solid paint polygons.
        const side = 0.5 - style.pad.halfWidth / W;
        const near = 0.5 - style.pad.halfLength / S, far = 1 - near;
        const patch = (u0,u1,v0,v1) => {
          const q = (u,v) => lerp3(point(a,u),point(b,u),v);
          mb.quad(q(u0,v0),q(u1,v0),q(u1,v1),q(u0,v1),road);
        };
        strip(inner, side, road);
        patch(side,1-side,0,near);
        patch(side,1-side,far,1);
        strip(1-side,1-inner,road);
      } else strip(inner, 1-inner, road);
      strip(1-inner, 1-edge, style.line);
      strip(1-edge, 1, road);
    } else strip(0, 1, road);
    const chamfer = mul(style.side,0.90);
    mb.quad(a.R,b.R,point(b,1-inset,0.12),point(a,1-inset,0.12),chamfer);
    mb.quad(b.L,a.L,point(a,inset,0.12),point(b,inset,0.12),chamfer);
    mb.quad(point(a,1-inset,0.12),point(b,1-inset,0.12),point(b,1-inset,THICK),point(a,1-inset,THICK),style.side);
    mb.quad(point(b,inset,0.12),point(a,inset,0.12),point(a,inset,THICK),point(b,inset,THICK),style.side);
    mb.quad(point(a,inset,THICK),point(b,inset,THICK),point(b,1-inset,THICK),point(a,1-inset,THICK),COL.slabBottom);
  }
  for (const row of [rows[0],rows[last]]) {
    const left = lerp3(row.L,row.R,inset), right = lerp3(row.L,row.R,1-inset);
    const bevel = mul(row.n,-0.12), bottom = mul(row.n,-THICK);
    mb.quad(row.L,row.R,add(right,bevel),add(left,bevel),style.side);
    mb.quad(add(left,bevel),add(right,bevel),add(right,bottom),add(left,bottom),style.side);
  }
}
function pillar(mb, x, top, z, th, gy = GROUND_Y) {
  if (top - gy < 1) return;
  mb.box([x - 0.85, gy - 2, z - 0.85], [x + 0.85, top - 0.7, z + 0.85], th.pillar);
  mb.box([x - 1.7, top - 0.7, z - 1.4], [x + 1.7, top, z + 1.4], mul(th.pillar, 0.78));
}
function post(mb, x, z, y0, y1, s = 0.18, col = COL.dark) { mb.box([x - s, y0, z - s], [x + s, y1, z + s], col); }

function gate(mb, tb, t, kind) {
  // The banner hangs between the two posts: its backing board ends inside the posts (no faces share a plane,
  // so nothing flickers), the painted sign fills the gap between them, and the posts stand a little above it.
  const y = t.y0, f = t.d, r = t.r, postAt = W / 2 + 0.7, inner = postAt - 0.45;
  for (const s of [-1, 1]) {
    const c = add(t.c, mul(r, s * postAt));
    mb.obox([c[0], y + 3.8, c[2]], r, UP, f, 0.45, 3.8, 0.45, COL.gatePost);
    mb.obox([c[0], y + 0.25, c[2]], r, UP, f, 0.75, 0.25, 0.75, COL.dark);
  }
  mb.obox([t.c[0], y + 6.6, t.c[2]], r, UP, f, postAt, 0.71, 0.22, COL.dark);
  const uv = uvOf(ATLAS[kind]);
  tb.sign(add([t.c[0], y + 6.6, t.c[2]], mul(f, -0.24)), mul(f, -1), inner * 2, 1.42, uv);
  tb.sign(add([t.c[0], y + 6.6, t.c[2]], mul(f, 0.24)), f, inner * 2, 1.42, uv);
  const n = 10;
  for (let row = 0; row < 2; row++) for (let k = 0; k < n; k++) {
    const col = kind === 'finish' || kind === 'stage' ? ((row + k) % 2 ? COL.black : COL.white) : (kind === 'cp' ? COL.cp : COL.white);
    const s0 = -W / 2 + W * k / n, s1 = -W / 2 + W * (k + 1) / n, a0 = -1 + row, a1 = a0 + 1;
    const p = (s, a) => { const v = add(add(t.c, mul(r, s)), mul(f, a)); return [v[0], y + 0.03, v[2]]; };
    mb.quad(p(s0, a0), p(s1, a0), p(s1, a1), p(s0, a1), col);
  }
}
const ROAD_PANELS = {
  boost: { halfWidth: 4.6, halfLength: 9 },
  jump:  { halfWidth: 4.8, halfLength: 4.5 },
};
function panelFace(mb, tile, coordinates, colour) {
  const points = coordinates.map(([x,z])=>add(add(tile.c,mul(tile.r,x)),mul(tile.d,z)));
  // Keep all normals facing upwards on the two mirrored halves.
  if (cross(sub(points[1],points[0]),sub(points[2],points[0]))[1] < 0) points.reverse();
  for (let i=1;i<points.length-1;i++) mb.tri(points[0],points[i],points[i+1],colour);
}
function boostPad(mb,t) {
  const {halfWidth:w,halfLength:l} = ROAD_PANELS.boost;
  const orange = COL.boost, cream = [1,0.89,0.51];
  // Each pair gives the longitudinal position at the wing and the nose.
  // Neighbouring bands share boundaries, including the surrounding orange.
  const rows = [[-l,-l],[-6.1,-3.6],[-4.8,-2.3],[0.5,3],[1.8,4.3],[l,l]];
  for (const s of [-1,1]) {
    panelFace(mb,t,[[s*3.65,-l],[s*w,-l],[s*w,l],[s*3.65,l]],orange);
    for (let k=0;k<rows.length-1;k++) {
      const a=rows[k], b=rows[k+1];
      panelFace(mb,t,[[s*3.65,a[0]],[0,a[1]],[0,b[1]],[s*3.65,b[0]]], k%2 ? cream : orange);
    }
  }
}
function icePaint(mb,t,rnd) {
  // A few hairline fractures remain visible up close. The existing blue
  // warning signs and the pale, uninterrupted ice identify the zone at speed.
  for (let i=0;i<5;i++) {
    const x=(rnd()-0.5)*(W-4), z=(rnd()-0.5)*17, length=2+rnd()*3;
    if (i>2) continue; // preserve the seeded positions of following scenery
    const q=(s,a)=>[t.c[0]+t.r[0]*s+t.d[0]*a,t.y0+0.018,t.c[2]+t.r[2]*s+t.d[2]*a];
    const turn = i%2 ? -0.5 : 0.5;
    mb.quad(q(x-.10,z),q(x+.10,z),q(x+turn+.09,z+length*.6),q(x+turn-.09,z+length*.6),[0.65,0.80,0.87]);
    mb.tri(q(x+turn-.09,z+length*.6),q(x+turn+.09,z+length*.6),q(x+turn*.42,z+length),[0.65,0.80,0.87]);
  }
}
function sideSign(mb, tb, t, side, uv, gy) {   // small warning sign beside a straight
  const c = add(add(t.c, mul(t.r, side * (W / 2 + 2.2))), mul(t.d, -3));
  post(mb, c[0], c[2], gy, t.y0 + 1.6, 0.14);
  const cc = [c[0], t.y0 + 2.4, c[2]];
  mb.obox(add(cc, mul(t.d, 0.12)), t.r, UP, t.d, 1.65, 0.62, 0.07, COL.dark);
  tb.sign(add(cc, mul(t.d, -0.02)), mul(t.d, -1), 3.2, 1.2, uv);
}

function jumpPad(mb,t) {
  const {halfWidth:w,halfLength:l} = ROAD_PANELS.jump;
  const black=[0.16,0.17,0.17], yellow=[0.96,0.72,0.12], arrow=COL.white;
  const rect=(x0,x1,z0,z1,col)=>panelFace(mb,t,[[x0,z0],[x1,z0],[x1,z1],[x0,z1]],col);
  for (const s of [-1,1]) {
    for (let k=0;k<4;k++) rect(s*2.2,s*w,-l+k*2.25,-l+(k+1)*2.25,k%2 ? black : yellow);
    rect(0,s*2.2,-l,-2.7,black);
    rect(0,s*.46,-2.7,0.15,arrow);
    rect(s*.46,s*2.2,-2.7,0.15,black);
    panelFace(mb,t,[[0,0.15],[s*1.7,0.15],[0,2.9]],arrow);
    panelFace(mb,t,[[s*1.7,0.15],[s*2.2,0.15],[s*2.2,2.9],[0,2.9]],black);
    rect(0,s*2.2,2.9,l,black);
  }
}
function halfPipe(mb, t, th) {
  const n = 16, rows = [];
  for (let q = 0; q <= n; q++) {
    const s = -PIPE_HW + 2 * PIPE_HW * q / n, e = Math.max(0, Math.abs(s) - PIPE_FLAT);
    rows.push({ s, h: PIPE_K * e * e });
  }
  const P = (s, h, a) => { const v = add(add(t.c, mul(t.r, s)), mul(t.d, a)); return [v[0], t.y0 + h, v[2]]; };
  for (let q = 0; q < n; q++) {
    const A = rows[q], B = rows[q + 1], edge = q === 0 || q === n - 1;
    const col = edge ? (q === 0 ? COL.curbR : COL.curbW) : surfaceColor(mul(th.asphalt, Math.abs(A.s + B.s) / 2 < PIPE_FLAT ? 1 : 1.12), 'asphalt');
    mb.quad(P(A.s, A.h, -S / 2), P(B.s, B.h, -S / 2), P(B.s, B.h, S / 2), P(A.s, A.h, S / 2), col);
    mb.quad(P(A.s, A.h - THICK, -S / 2), P(B.s, B.h - THICK, -S / 2), P(B.s, B.h - THICK, S / 2), P(A.s, A.h - THICK, S / 2), COL.slabBottom);
    for (const a of [-S / 2, S / 2]) mb.quad(P(A.s, A.h, a), P(B.s, B.h, a), P(B.s, B.h - THICK, a), P(A.s, A.h - THICK, a), th.slab);
  }
  for (const s of [-PIPE_HW, PIPE_HW]) { const h = PIPE_K * (PIPE_HW - PIPE_FLAT) ** 2; mb.quad(P(s, h, -S / 2), P(s, h, S / 2), P(s, h - THICK, S / 2), P(s, h - THICK, -S / 2), th.slab); }
  for (const a0 of [-9, -1, 7]) mb.quad(P(-0.18, 0.02, a0), P(0.18, 0.02, a0), P(0.18, 0.02, a0 + 3.5), P(-0.18, 0.02, a0 + 3.5), COL.line);
}

// Paired touchdown bars mark the beginning of a landing deck. They stay outside
// the driving line and follow the deck slope, including downhill landings.
function landingPaint(mesh, tile, reflectors) {
  const point = (side, along) => {
    const p = add(add(tile.c, mul(tile.r, side)), mul(tile.d, along));
    p[1] = lerp(tile.y0, tile.y1, (along + S / 2) / S) + 0.022;
    return p;
  };
  const strip = (s0, s1, a0, a1, colour) =>
    mesh.quad(point(s0, a0), point(s1, a0), point(s1, a1), point(s0, a1), colour);
  for (const side of [-1, 1]) {
    const bar = (inner, outer, a0, a1, colour) =>
      strip(Math.min(inner * side, outer * side), Math.max(inner * side, outer * side), a0, a1, colour);
    bar(3.2, 6.05, -S/2, -S/2 + 1.2, COL.rampLine);
    bar(5.25, 6.05, -S/2 + 1.2, -3.9, COL.rampLine);
    // Reflective inserts on the exposed slab face locate the touchdown from
    // below its lip. They stay flush with sloped receiving decks as well.
    const slope = (tile.y1 - tile.y0) / S;
    const normal = norm(add(UP,mul(tile.d,-slope)));
    const front = (x, depth) => {
      const deck = add(add(tile.c,mul(tile.r,side*x)),mul(tile.d,-S/2 - 0.022));
      return add([deck[0],tile.y0,deck[2]],mul(normal,-depth));
    };
    (reflectors || mesh).quad(front(3.2,0.06),front(6.05,0.06),
      front(6.05,0.86),front(3.2,0.86),COL.rampLine);
  }
}
function markLandingDecks(trk, mesh, reflectors, meshFor = () => mesh) {
  let gap = false, tileIndex = 0;
  for (let i = 0; i < trk.toks.length; i++) {
    if (trk.toks[i] === 'G') gap = true;
    const tile = trk.tiles[tileIndex];
    if (!tile || tile.idx !== i) continue;  // gaps, scenery and elevation commands have no slab
    if (gap && tile.kind === 'straight' && ['road', 'ramp', 'ice', 'cp', 'finish'].includes(tile.type)) {
      landingPaint(meshFor(tile), tile, reflectors);
    }
    gap = false;
    tileIndex++;
  }
}

// a fixed random value for each grid cell (does not use the world's random stream, so layouts stay the same)
function cellNoise(a, b) { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }
// With tileMeshes (Endless Rush), each piece gets its own mesh so it can fall away on its own.
function trackPieces(trk, th, rnd, allPieces, tb, gh, anims, tileMeshes) {
  const hw = W / 2, occAt = (i, j) => trk.occ.has(i + ',' + j);
  const signedFeatures = new Set(['U','D','G','J','I','O','M','C','E']);
  const sunny = trk.code === TRACKS[0].code;
  let lastCandidate = -9, lastShown = -20;
  trk.tiles.forEach((t, idx) => {
    const own = tileMeshes ? new MeshBuilder() : null, ownSigns = tileMeshes ? new TexBuilder() : null;
    piece(own || allPieces, t, idx, ownSigns || tb);
    if (own) { tileMeshes.set(t, own); if (ownSigns.d.length) (tileMeshes.signs ||= new Map()).set(t, ownSigns); }
  });
  function piece(mb, t, idx, tb) {
    const next = trk.toks[t.idx + 1], prevTok = trk.toks[t.idx - 1];
    if (t.kind === 'straight' && t.type === 'pipe') {
      halfPipe(mb, t, th);
      if (!t.aboveTrack) pillar(mb, t.c[0], t.y0 - THICK, t.c[2], th, gh(t.c[0], t.c[2]));
      return;
    }
    if (t.kind === 'straight' && t.type === 'mover') {   // a fixed rail with a road that slides on it
      const rail = add(t.c, [0, -THICK - 0.6, 0]);
      mb.obox(rail, t.r, UP, t.d, MOVER_A + W / 2, 0.5, 2.2, [0.35, 0.36, 0.42]);
      if (!t.aboveTrack) for (const s of [-1, 1]) { const q = add(t.c, mul(t.r, s * (MOVER_A + W / 2 - 1))); pillar(mb, q[0], t.y0 - THICK - 1.1, q[2], th, gh(q[0], q[2])); }
      const road = new MeshBuilder(), A = sub(t.c, mul(t.d, S / 2)), B = add(t.c, mul(t.d, S / 2));
      const a = [A[0], t.y0, A[2]], b = [B[0], t.y0, B[2]];
      ribbon(road, [{ L: sub(a, mul(t.r, hw)), R: add(a, mul(t.r, hw)), n: UP }, { L: sub(b, mul(t.r, hw)), R: add(b, mul(t.r, hw)), n: UP }],
             { top: mul(th.asphalt, 1.05), side: [0.48, 0.30, 0.85], line: [0.8, 0.65, 1] });
      for (const al of [-8, 0, 8]) {
        const p = (s, a2) => { const v = add(add(t.c, mul(t.r, s)), mul(t.d, a2)); return [v[0], t.y0 + 0.03, v[2]]; };
        road.quad(p(-3, al - 0.5), p(3, al - 0.5), p(3, al + 0.5), p(-3, al + 0.5), [0.6, 0.4, 1]);
      }
      if (anims) anims.push({ mesh: road, sim: true, fn: tm => { const o = mul(t.r, moverOffset(t, tm)); return m4T(o[0], o[1], o[2]); } });
      return;
    }
    if (t.kind === 'straight') {
      const a = sub(t.c, mul(t.d, S / 2)), b = add(t.c, mul(t.d, S / 2));
      const k = (t.y1 - t.y0) / S, n = k ? norm([-t.d[0] * k, 1, -t.d[2] * k]) : UP;
      const A = [a[0], t.y0, a[2]], B = [b[0], t.y1, b[2]];
      const top = t.type === 'ramp' ? mul(th.asphalt, 1.12) : t.type === 'ice' ? COL.ice : mul(th.asphalt, 0.94 + cellNoise(t.cell[0], t.cell[1]) * 0.12);
      ribbon(mb, [{ L: sub(A, mul(t.r, hw)), R: add(A, mul(t.r, hw)), n }, { L: sub(B, mul(t.r, hw)), R: add(B, mul(t.r, hw)), n }],
             { top, side: th.slab, ice: t.type === 'ice', pad: ROAD_PANELS[t.type], line: t.type === 'ramp' ? COL.rampLine : t.type === 'ice' ? COL.iceLine : COL.line });
      const mid = [t.c[0], (t.y0 + t.y1) / 2 - THICK, t.c[2]];
      if (t.aboveTrack) {
        const along = norm(sub(B, A));
        for (const side of [-1, 1]) {
          const beam = add(add(mid, mul(t.r, side * (hw - 0.6))), mul(n, -0.35));
          mb.obox(beam, t.r, n, along, 0.34, 0.37, len(sub(B, A)) / 2, COL.dark);
        }
      } else pillar(mb, mid[0], mid[1], mid[2], th, gh(mid[0], mid[2]));
      if (t.type === 'start') {
        gate(mb, tb, t, 'start');
        // The chase camera starts behind the first piece, so its back face is the first thing a player
        // sees. Give it dark concrete with a painted yellow and black edge instead of a bare grey block.
        const at = (u, down, out) => add(add(add(A, mul(t.r, u)), mul(t.d, -out)), [0, -down, 0]);
        mb.quad(at(-hw, 0, 0.03), at(hw, 0, 0.03), at(hw, THICK, 0.03), at(-hw, THICK, 0.03), [0.19, 0.20, 0.22]);
        for (let u = -hw; u < hw - 0.01; u += 1.4) {
          const u1 = Math.min(u + 0.7, hw), u2 = Math.min(u + 1.0, hw), u3 = Math.min(u + 0.3, hw);
          mb.quad(at(u, 0.04, 0.05), at(u1, 0.04, 0.05), at(u2, 0.36, 0.05), at(u3, 0.36, 0.05), [0.98, 0.76, 0.12]);
        }
      }
      if (t.type === 'cp') gate(mb, tb, t, 'cp');
      if (t.type === 'finish') gate(mb, tb, t, tileMeshes ? 'stage' : 'finish');
      if (t.type === 'boost') boostPad(mb, t);
      if (t.type === 'jump') jumpPad(mb, t);
      if (t.type === 'ice') icePaint(mb,t,rnd);
      const freeSides = [1, -1].filter(s => !occAt(t.cell[0] + Math.round(t.r[0] * s), t.cell[1] + Math.round(t.r[2] * s)));
      // warning signs before loops, ice and jumps
      if (!t.aboveTrack && freeSides.length && t.type !== 'ramp') {
        let uv = null;
        if (next === 'O') uv = uvOf(ATLAS.small(1));
        else if (next === 'I' && t.type !== 'ice') uv = uvOf(ATLAS.small(0));
        else if ((next === 'U' && trk.toks[t.idx + 2] === 'G') || next === 'J') uv = uvOf(ATLAS.small(2));
        else if (next === 'M' && t.type !== 'mover') uv = uvOf(ATLAS.small(3));
        if (uv) sideSign(mb, tb, t, freeSides[0], uv, gh(t.c[0], t.c[2]));
      }
      if (t.type === 'road') {
        for (const a0 of [-9, -1, 7]) {
          const p = (s, al) => { const v = add(add(t.c, mul(t.r, s)), mul(t.d, al)); return [v[0], t.y0 + 0.02, v[2]]; };
          mb.quad(p(-0.18, a0), p(0.18, a0), p(0.18, a0 + 3.5), p(-0.18, a0 + 3.5), COL.line);
        }
        if (!t.aboveTrack && !t.belowTrack && idx - lastCandidate > 3 && rnd() < 0.5 && freeSides.length && next !== 'O' && prevTok !== 'O') {
          const s = freeSides[Math.floor(rnd() * freeSides.length)];
          // Preserve the seeded sequence used by the rest of the course.
          const ad = th.ads[Math.floor(rnd() * th.ads.length)];
          lastCandidate = idx;
          const nearFeature = trk.toks.slice(Math.max(0,t.idx-3),t.idx+4).some(tok => signedFeatures.has(tok));
          if (idx - lastShown < 12 || nearFeature || (sunny && t.idx < 9)) return;
          lastShown = idx;
          const bc = add(t.c, mul(t.r, s * (W / 2 + 8)));
          const n2 = norm(add(mul(t.d, -0.88), mul(t.r, -s * 0.47))), u = norm(cross(mul(n2, -1), UP));
          const cy = t.y0 + 4.6, gy = gh(bc[0], bc[2]);
          for (const q of [-1, 1]) { const pp = add(bc, mul(u, q * 5.5)); post(mb, pp[0], pp[2], gy - 1, cy - 2, 0.3); }
          mb.obox(add([bc[0], cy, bc[2]], mul(n2, -0.25)), u, UP, n2, 8.3, 2.3, 0.18, COL.dark);
          tb.sign(add([bc[0], cy, bc[2]], mul(n2, -0.02)), n2, 16, 4, uvOf(ATLAS.slot(ad)));
        }
      }
    } else if (t.kind === 'arc') {
      const n = t.wide ? 22 : 10, sm = [];
      for (let q = 0; q <= n; q++) {
        const u = q / n, c = arcPoint(t, u), tan = arcTangent(t, u), rg = rightOf(tan);
        const L = sub(c, mul(rg, hw)), R = add(c, mul(rg, hw));
        L[1] = arcHeight(t, L[0], L[2]); R[1] = arcHeight(t, R[0], R[2]);
        sm.push({ L, R, n: norm(cross(sub(R, L), tan)) });
      }
      ribbon(mb, sm, { top: th.asphalt, side: th.slab, curb: true });
      if (!t.aboveTrack) for (const u of (t.wide ? [0.2, 0.5, 0.8] : [0.5])) { const p = arcPoint(t, u); pillar(mb, p[0], t.y0 - THICK - (t.bank ? 2.5 : 0), p[2], th, gh(p[0], p[2])); }
      if (!t.aboveTrack && t.bank >= WALL) for (const u of [0.35, 0.5, 0.65]) {   // supports under the high outer wall
        const ang = u * Math.PI / 2, dir = add(mul(t.a, Math.cos(ang)), mul(t.b, Math.sin(ang)));
        const p = add(t.o, mul(dir, t.R + W / 2 - 1.5)), top = arcHeight(t, p[0], p[2]) - THICK - 0.5;
        mb.box([p[0] - 0.6, gh(p[0], p[2]) - 1, p[2] - 0.6], [p[0] + 0.6, top, p[2] + 0.6], th.pillar);
      }
      if (!t.bank) {
        for (const u of (t.wide ? [0.25, 0.5, 0.75] : [0.15, 0.5, 0.85])) {
          const ang = u * Math.PI / 2, dir = add(mul(t.a, Math.cos(ang)), mul(t.b, Math.sin(ang)));
          const p = add(t.o, mul(dir, t.R + W / 2 + 1.6)), tan = arcTangent(t, u);
          post(mb, p[0], p[2], t.aboveTrack ? t.y0 : gh(p[0], p[2]), t.y0 + 1.3, 0.16);
          const c = [p[0], t.y0 + 1.6, p[2]];
          mb.obox(add(c, mul(tan, 0.12)), rightOf(tan), UP, tan, 1.95, 0.55, 0.08, COL.dark);
          tb.sign(add(c, mul(tan, -0.02)), mul(tan, -1), 3.8, 0.95, uvOf(ATLAS.slot(CHEVRON)), !t.right);
        }
      }
    } else if (t.kind === 'loop') {
      const n = 72, sm = [];
      for (let q = 0; q <= n; q++) {
        const th2 = q / n * TAU, c = loopPoint(t, th2), nn = loopNormal(t, th2);
        sm.push({ L: sub(c, mul(t.r, hw)), R: add(c, mul(t.r, hw)), n: nn });
      }
      ribbon(mb, sm, { top: th.asphalt, side: COL.loopSide, curb: true });
      if (t.aboveTrack) return;
      for (const a of [-8, 8]) { const p = add(t.c, mul(t.d, a)); pillar(mb, p[0], t.y0 - THICK, p[2], th, gh(p[0], p[2])); }
      for (const th2 of [Math.PI / 2, 3 * Math.PI / 2]) {
        const p = loopPoint(t, th2), out = mul(t.r, Math.sign(Math.sin(th2)) * (hw + 0.6));
        const q = add(p, out);
        mb.box([q[0] - 0.5, gh(q[0], q[2]) - 1, q[2] - 0.5], [q[0] + 0.5, p[1] + 1.5, q[2] + 0.5], th.pillar);
      }
    }
  }
}

// ---------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------
// The title-screen panorama uses the classic warm Valley colours.
const HOME_VALLEY = { ...THEMES.valley,
  fog: [0.96, 0.85, 0.71], skyMid: [0.60, 0.77, 0.93], skyTop: [0.22, 0.45, 0.80],
  sun: norm([-0.72, 0.42, 0.38]), sunCol: [1, 0.80, 0.56],
  skyAmb: [0.54, 0.58, 0.68], gndAmb: [0.42, 0.35, 0.29], fogRange: [200, 1300],
  ground: [[0.38, 0.62, 0.25], [0.58, 0.69, 0.30]], asphalt: [0.37, 0.38, 0.42],
  slab: [0.72, 0.70, 0.68], pillar: [0.80, 0.77, 0.72], hills: 34,
};
function buildWorld(trk, themeKey, opts = {}) {
  const th = opts.homeGrid ? HOME_VALLEY : THEMES[themeKey], rnd = rng(parseInt(hashStr(trk.code + themeKey), 36) % 1000000007);
  const props = new MeshBuilder(), ground = new MeshBuilder(), signs = new TexBuilder();
  const water = new MeshBuilder(), emissive = new MeshBuilder();
  const anims = [], smoke = [];
  const cellsList = [...trk.occ.keys()].map(k => k.split(',').map(Number));
  const xs = cellsList.map(c => c[0] * S), zs = cellsList.map(c => c[1] * S);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const spanX = Math.max(...xs) - Math.min(...xs) + 340, spanZ = Math.max(...zs) - Math.min(...zs) + 340;
  const distToTrack = (x, z) => { let m = 1e9; for (const [i, j] of cellsList) { const d = Math.hypot(x - i * S, z - j * S); if (d < m) m = d; } return m; };
  const area = () => [cx + (rnd() - 0.5) * spanX, cz + (rnd() - 0.5) * spanZ];

  // open spots for a lake / landmark
  const openSpot = (minD, maxD, avoid) => {
    let best = null, bd = 0;
    for (let k = 0; k < 500; k++) {
      const [x, z] = [cx + (rnd() - 0.5) * (spanX - 120), cz + (rnd() - 0.5) * (spanZ - 120)];
      let d = distToTrack(x, z);
      for (const a of avoid) d = Math.min(d, Math.hypot(x - a[0], z - a[1]) - a[2]);
      if (d > bd && d < maxD) { bd = d; best = [x, z, d]; }
    }
    return best && best[2] > minD ? best : null;
  };
  const lake = opts.editor ? null : openSpot(40, 400, []);
  const lakeR = lake ? clamp(lake[2] - 28, 22, 58) : 0;
  const inLake = (x, z, m = 0) => lake && Math.hypot(x - lake[0], z - lake[1]) < lakeR + m;
  const landmark = opts.editor ? null : openSpot(45, 150, lake ? [[lake[0], lake[1], lakeR + 20]] : []);
  const nearLandmark = (x, z, m) => landmark && Math.hypot(x - landmark[0], z - landmark[1]) < m;

  // ---- ground: grid with rolling hills away from the track
  const N = opts.editor ? 30 : 72;
  const size = Math.max(opts.editor ? 1400 : 3200, spanX + 640, spanZ + 640), cell = size / N, hgt = [];
  const x0g = cx - size / 2, z0g = cz - size / 2;
  for (let a = 0; a <= N; a++) {
    hgt.push([]);
    for (let b = 0; b <= N; b++) {
      const x = x0g + a * cell, z = z0g + b * cell;
      let hh = opts.editor || themeKey === 'city' ? 0 : (rnd() - 0.5) * 0.8 + Math.sin(x * 0.004) * Math.cos(z * 0.005) * 2.5;
      if (!opts.editor) {
        const far = smooth(110, 520, distToTrack(x, z));
        const nz = 0.5 + 0.5 * Math.sin(x * 0.009 + Math.cos(z * 0.006) * 1.7) * Math.cos(z * 0.008 - x * 0.002);
        hh += far * th.hills * (0.35 + nz) * (themeKey === 'desert' ? 0.8 + 0.4 * Math.sin(x * 0.02) : 1);
        if (inLake(x, z, cell)) hh = -2.4;
      }
      hgt[a].push(hh);
    }
  }
  const gh = (x, z) => {   // Sample the same pair of triangles used by the terrain mesh.
    const fa = clamp((x - x0g) / cell, 0, N - 0.001), fb = clamp((z - z0g) / cell, 0, N - 0.001);
    const a = Math.floor(fa), b = Math.floor(fb), u = fa - a, v = fb - b;
    const h00 = hgt[a][b], h11 = hgt[a + 1][b + 1];
    return GROUND_Y + (u >= v ? (1 - u) * h00 + (u - v) * hgt[a + 1][b] + v * h11
      : (1 - v) * h00 + (v - u) * hgt[a][b + 1] + u * h11);
  };
  const [g1, g2] = th.ground;
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
    const x = x0g + a * cell, z = z0g + b * cell;
    const v = (da, db) => [x + da * cell, GROUND_Y + hgt[a + da][b + db], z + db * cell];
    const patch = 0.5 + 0.5 * Math.sin(x * 0.007 + Math.cos(z * 0.005) * 1.6) * Math.cos(z * 0.006);
    const tone = 0.18 + patch * 0.58 + (rnd() + rnd() - 1) * 0.005;
    ground.quad(v(0, 0), v(1, 0), v(1, 1), v(0, 1), lerp3(g1, g2, tone));
  }
  const tileMeshes = opts.endless ? new Map() : null, onTile = t => (tileMeshes && tileMeshes.get(t)) || props;
  trackPieces(trk, th, rnd, props, signs, gh, anims, tileMeshes);
  markLandingDecks(trk, props, themeKey === 'city' && !tileMeshes ? emissive : null, onTile);

  // ---- scenery the player placed in the editor
  const lamps = [];
  function placeDecos() {
    let fc = 0;
    for (const dc of trk.decos || []) {
      const t = dc.tile, off = W / 2 + 4 + dc.row * 4.5;
      let mid, rv, y;
      if (t.kind === 'arc') {
        const a = t.a, b = t.b, rad = norm(add(a, b));
        mid = add(t.o, mul(rad, t.R)); rv = rad; y = t.y0;
      } else { mid = t.c; rv = t.r; y = t.kind === 'straight' ? (t.y0 + (t.y1 ?? t.y0)) / 2 : t.y0; }
      const k = dc.kind, toTrack = mul(rv, -dc.side);
      let p = add(mid, mul(rv, dc.side * off));
      if ((t.aboveTrack || t.belowTrack) && (k === 'tree' || k === 'rock')) {
        // Ground scenery beside a bridge belongs outside the other road's corridor.
        const step = mul(rv, dc.side * S);
        while (trk.occ.has(Math.round(p[0] / S) + ',' + Math.round(p[2] / S))) p = add(p, step);
      }
      const gy = gh(p[0], p[2]);
      if (k === 'tree') {
        if (themeKey === 'desert') {
          const cc = [0.36, 0.55, 0.26];
          props.box([p[0] - 0.6, gy - 1, p[2] - 0.6], [p[0] + 0.6, gy + 7, p[2] + 0.6], cc);
          props.box([p[0] + 0.6, gy + 3, p[2] - 0.4], [p[0] + 2.0, gy + 3.8, p[2] + 0.4], cc); props.box([p[0] + 1.4, gy + 3.8, p[2] - 0.4], [p[0] + 2.0, gy + 6, p[2] + 0.4], cc);
        } else {
          props.box([p[0] - 0.4, gy - 1, p[2] - 0.4], [p[0] + 0.4, gy + 3, p[2] + 0.4], [0.42, 0.3, 0.2]);
          props.cone([p[0], gy + 2.5, p[2]], 3.4, 0.2, 7.5, 7, themeKey === 'snow' ? [0.2, 0.42, 0.32] : themeKey === 'city' ? [0.18, 0.34, 0.2] : [0.22, 0.5, 0.25], rnd() * 3);
          if (themeKey === 'snow') props.cone([p[0], gy + 7.4, p[2]], 1.5, 0.1, 2.8, 7, [0.95, 0.97, 1.0], rnd() * 3);
        }
      } else if (k === 'rock') {
        props.ico([p[0], gy + 0.6, p[2]], [2.6, 1.8, 2.2], themeKey === 'desert' ? [0.78, 0.5, 0.34] : themeKey === 'snow' ? [0.8, 0.83, 0.88] : [0.52, 0.52, 0.55], 0.3, rnd);
      } else if (k === 'lamp') {
        const base = add(mid, mul(rv, dc.side * (W / 2 + 0.6))), head = add(mid, mul(rv, dc.side * (W / 2 - 2.0))), pole = [0.24, 0.25, 0.28];
        const mount = y - (t.belowTrack ? 2.5 : 0);
        props.box([base[0] - 0.14, y, base[2] - 0.14], [base[0] + 0.14, mount + 7.4, base[2] + 0.14], pole);
        props.box([Math.min(base[0], head[0]) - 0.09, mount + 7.25, Math.min(base[2], head[2]) - 0.09], [Math.max(base[0], head[0]) + 0.09, mount + 7.45, Math.max(base[2], head[2]) + 0.09], pole);
        props.box([head[0] - 0.35, mount + 7.05, head[2] - 0.35], [head[0] + 0.35, mount + 7.3, head[2] + 0.35], [1.0, 0.92, 0.75]);
        lamps.push([head[0], mount + 6.95, head[2]]);
      } else if (k === 'cone') {
        for (let q = -1; q <= 1; q++) {
          const cp = add(add(mid, mul(rv, dc.side * (W / 2 + 0.9 + dc.row * 1.5))), mul(t.d || [rv[2], 0, -rv[0]], q * 2.2));
          props.cone([cp[0], y, cp[2]], 0.38, 0.06, 0.9, 6, [1.0, 0.45, 0.08]); props.box([cp[0] - 0.42, y, cp[2] - 0.42], [cp[0] + 0.42, y + 0.06, cp[2] + 0.42], [0.15, 0.15, 0.16]);
        }
      } else if (k === 'flag') {
        const fp = add(mid, mul(rv, dc.side * (W / 2 + 0.8 + dc.row * 2))), fcol = [[0.9, 0.12, 0.12], [1.0, 0.82, 0.15], [0.16, 0.45, 0.9], [0.95, 0.95, 0.95]][fc++ % 4];
        const along = t.d || [rv[2], 0, -rv[0]];
        props.box([fp[0] - 0.08, y, fp[2] - 0.08], [fp[0] + 0.08, y + 5.5, fp[2] + 0.08], [0.85, 0.85, 0.88]);
        props.tri([fp[0], y + 5.4, fp[2]], [fp[0], y + 3.9, fp[2]], add([fp[0], y + 4.65, fp[2]], mul(along, -2.2)), fcol);
      } else if (k === 'ad') {
        const bp = add(mid, mul(rv, dc.side * (W / 2 + 3 + dc.row * 3)));
        const along = norm(cross(UP, toTrack)), hw = 6, top = y + (t.belowTrack ? 5 : 7);
        const foot = t.aboveTrack ? y : Math.min(gy, y) - 1;
        for (const s of [-1, 1]) { const q = add(bp, mul(along, s * (hw - 0.8))); props.box([q[0] - 0.2, foot, q[2] - 0.2], [q[0] + 0.2, top - 3, q[2] + 0.2], [0.3, 0.3, 0.33]); }
        signs.sign([bp[0], top - 1.5, bp[2]], toTrack, hw * 2, 3, uvOf(ATLAS.slot(th.ads[Math.floor(rnd() * th.ads.length)])));
        signs.sign(add([bp[0], top - 1.5, bp[2]], mul(toTrack, -0.15)), mul(toTrack, -1), hw * 2, 3, uvOf(ATLAS.slot(th.ads[Math.floor(rnd() * th.ads.length)])));
      }
    }
  }
  placeDecos();
  if (opts.editor) {   // a grid on the ground helps placing pieces
    const gy = GROUND_Y + 0.05;
    for (let k = -30; k <= 30; k++) {
      const p = k * S + S / 2;
      ground.quad([p - 0.15, gy, cz - 720], [p + 0.15, gy, cz - 720], [p + 0.15, gy, cz + 720], [p - 0.15, gy, cz + 720], mul(g1, 0.82));
      ground.quad([cx - 720, gy, p - 0.15], [cx - 720, gy, p + 0.15], [cx + 720, gy, p + 0.15], [cx + 720, gy, p - 0.15], mul(g1, 0.82));
    }
    return { props, ground, signs, water, anims, smoke, center: [cx, 0, cz], gh, theme: th, themeKey, lamps: [] };
  }

  // ---- lake (frozen in the snow world)
  if (lake) {
    const poly = (r, y, col, mb) => {
      const n = 20, pts = [];
      for (let k = 0; k < n; k++) { const a = k / n * TAU, rr = r * (0.84 + 0.12 * Math.sin(a * 3 + 1) + 0.06 * Math.cos(a * 5)); pts.push([lake[0] + Math.cos(a) * rr, y, lake[1] + Math.sin(a) * rr]); }
      for (let k = 0; k < n; k++) {
        const p0 = pts[k], p1 = pts[(k + 1) % n], m0 = lerp3([lake[0], y, lake[1]], p0, 0.5), m1 = lerp3([lake[0], y, lake[1]], p1, 0.5);
        const jy = () => (mb === water ? (rnd() - 0.5) * 0.35 : 0);
        const q0 = [m0[0], y + jy(), m0[2]], q1 = [m1[0], y + jy(), m1[2]];
        mb.tri([lake[0], y, lake[1]], q0, q1, col); mb.quad(q0, p0, p1, q1, col);
      }
      return pts;
    };
    const shore = themeKey === 'city' ? [0.36, 0.37, 0.4] : themeKey === 'desert' ? [0.80, 0.66, 0.44] : themeKey === 'snow' ? [0.88, 0.91, 0.97] : [0.86, 0.78, 0.56];
    poly(lakeR + 6, GROUND_Y - 1.0, shore, ground);
    const pts = poly(lakeR, GROUND_Y - 0.6, themeKey === 'snow' ? [0.70, 0.84, 0.95] : themeKey === 'desert' ? [0.25, 0.62, 0.66] : [0.27, 0.56, 0.74], water);
    if (themeKey !== 'snow' && themeKey !== 'city') for (let k = 0; k < 40; k++) {
      const p = pts[Math.floor(rnd() * pts.length)], q = lerp3(p, [lake[0], p[1], lake[1]], rnd() * 0.12);
      props.box([q[0] - 0.12, GROUND_Y - 0.7, q[2] - 0.12], [q[0] + 0.12, GROUND_Y + 1 + rnd() * 1.5, q[2] + 0.12], themeKey === 'desert' ? [0.45, 0.55, 0.22] : [0.32, 0.5, 0.2]);
    }
  }

  // ---- grandstand with a crowd at the start
  let standSide = 0;
  {
    const t = trk.start, side = !trk.occ.has((t.cell[0] + Math.round(t.r[0])) + ',' + (t.cell[1] + Math.round(t.r[2]))) ? 1 : -1;
    standSide = side;
    const ax = mul(t.r, side), o = t.c, y = t.y0, gy = gh(o[0], o[2]);
    // Fans sit in team blocks (each block wears its own two colours), not in random colours.
    const sections = [[[0.84, 0.16, 0.14], [0.97, 0.96, 0.94]], [[0.15, 0.34, 0.80], [0.98, 0.80, 0.18]],
      [[0.13, 0.52, 0.29], [0.97, 0.96, 0.94]], [[0.97, 0.52, 0.10], [0.13, 0.13, 0.15]]];
    const skins = [[0.96, 0.80, 0.66], [0.88, 0.68, 0.50], [0.70, 0.50, 0.35], [0.48, 0.33, 0.23]];
    const hairs = [[0.16, 0.12, 0.10], [0.36, 0.23, 0.13], [0.80, 0.64, 0.36], [0.10, 0.10, 0.11]];
    const standCol = themeKey === 'desert' ? [0.78, 0.62, 0.48] : [0.62, 0.64, 0.68];
    for (let row = 0; row < 5; row++) {
      const xr = W / 2 + 4 + row * 2.3, top = y - 1.2 + row * 1.5;
      props.lbox(o, ax, t.d, xr, xr + 2.3, gy - 2, top, -15, 15, standCol, mul(standCol, 1.2));
      for (let z = -14; z <= 14; z += 1.05) {
        if (rnd() < 0.3) continue;
        const team = sections[Math.min(3, Math.floor((z + 15) / 7.5))], shirt = rnd() < 0.72 ? team[0] : team[1];
        const h = 0.78 + rnd() * 0.3, wide = 0.24 + rnd() * 0.08, px = xr + 1.0 + (rnd() - 0.5) * 0.3, neck = top + 0.85 * h;
        props.lbox(o, ax, t.d, px - wide, px + wide, top, neck, z - 0.2, z + 0.2, shirt);
        props.lbox(o, ax, t.d, px - 0.16, px + 0.16, neck, neck + 0.33, z - 0.15, z + 0.15, skins[Math.floor(rnd() * skins.length)]);
        const hat = themeKey === 'snow' || rnd() < 0.3;
        props.lbox(o, ax, t.d, px - 0.18, px + 0.18, neck + 0.27, neck + (hat ? 0.45 : 0.38), z - 0.17, z + 0.17, hat ? team[1] : hairs[Math.floor(rnd() * hairs.length)]);
        if (rnd() < 0.16) for (const side of [-1, 1]) {   // a cheering fan with both arms up
          const zz = z + side * 0.27;
          props.lbox(o, ax, t.d, px - 0.07, px + 0.07, neck - 0.12, neck + 0.55, zz - 0.07, zz + 0.07, shirt);
        }
      }
    }
    const xb = W / 2 + 4 + 5 * 2.3, topB = y - 1.2 + 4 * 1.5;
    props.lbox(o, ax, t.d, xb, xb + 0.6, gy - 2, topB + 5, -15, 15, mul(standCol, 0.8));
    for (let k = 0; k < 6; k++) props.lbox(o, ax, t.d, W / 2 + 3.6, xb + 0.6, topB + 5, topB + 5.25, -15 + k * 5, -10 + k * 5, k % 2 ? COL.white : [0.85, 0.15, 0.15], themeKey === 'snow' ? COL.white : null);
    // The roof hangs from the back wall, so no posts stand in front of the crowd or beside the road.
    for (const z of [-12, -4, 4, 12]) {
      props.lbox(o, ax, t.d, xb - 0.1, xb + 0.1, topB + 5.3, topB + 8.5, z - 0.1, z + 0.1, COL.dark);
      props.lbox(o, ax, t.d, xb - 0.05, xb + 0.05, topB + 7.4, topB + 8.5, z + 0.1, z + 2.0, z % 8 ? COL.cp : [1, 0.82, 0.2]);
    }
  }

  const okSpot = (x, z, m = S * 0.85) => distToTrack(x, z) > m && !inLake(x, z, 8) && !nearLandmark(x, z, 34);

  // ---- theme scenery
  if (themeKey === 'valley') {
    valleyScenery();
    if (!opts.homeGrid && trk.code === TRACKS[0].code) sunnyStartCorner();
  }
  if (themeKey === 'desert') desertScenery();
  if (themeKey === 'snow') snowScenery();
  if (themeKey === 'city') {
    cityScenery();
    if (trk.code === SHOWCASE.code) crossingBeacon();
  }

  // ---- small ground detail: clumps of grass (with flowers in the valley) that gather along the road
  // edges and thin out further away, the way verges look, rather than single tufts spread evenly
  {
    const edges = trk.tiles.filter(t => t.kind === 'straight' && t.r && !t.aboveTrack);
    const clumps = themeKey === 'city' ? 0 : themeKey === 'snow' ? 60 : 340;
    for (let k = 0; k < clumps; k++) {
      let x, z, t = null;
      if (edges.length && rnd() < 0.72) {
        t = edges[Math.floor(rnd() * edges.length)];
        const p = add(add(t.c, mul(t.r, (rnd() < 0.5 ? -1 : 1) * (W / 2 + 2.5 + rnd() * rnd() * 16))), mul(t.d, (rnd() - 0.5) * S));
        x = p[0]; z = p[2];
        const cell = Math.round(x / S) + ',' + Math.round(z / S);
        if (cell !== t.cell[0] + ',' + t.cell[1] && trk.occ.has(cell)) continue;
      } else { x = cx + (rnd() - 0.5) * (spanX - 40); z = cz + (rnd() - 0.5) * (spanZ - 40); if (distToTrack(x, z) < S * 0.75) continue; }
      if (inLake(x, z, 3)) continue;
      const count = 4 + Math.floor(rnd() * 9), spread = 1.0 + rnd() * 2.4, tone = rnd();
      const base = themeKey === 'desert' ? [0.70 + tone * 0.12, 0.60 + tone * 0.06, 0.32] : themeKey === 'snow' ? [0.46, 0.42, 0.31]
        : [0.24 + tone * 0.14, 0.50 + tone * 0.14, 0.17];
      const flowers = themeKey === 'valley' && rnd() < 0.35 ? [[1, 1, 1], [1, 0.85, 0.2], [0.75, 0.45, 0.95], [1, 0.45, 0.55]][Math.floor(rnd() * 4)] : null;
      for (let q = 0; q < count; q++) {
        const ang = rnd() * TAU, dist = spread * Math.sqrt(rnd()), gx = x + Math.cos(ang) * dist, gz = z + Math.sin(ang) * dist;
        if (t && Math.abs((gx - t.c[0]) * t.r[0] + (gz - t.c[2]) * t.r[2]) < W / 2 + 0.7) continue;   // never on the road
        const gy0 = gh(gx, gz) - 0.15, sz = (0.55 + rnd() * 0.7) * (1.25 - dist / (spread * 2)), a = rnd() * TAU;
        const col = mul(base, 0.9 + rnd() * 0.2);
        for (let b = 0; b < 3; b++) {
          const aa = a + b * 2.1, dx = Math.cos(aa) * 0.35 * sz, dz = Math.sin(aa) * 0.35 * sz;
          props.tri([gx - dz * 0.4, gy0, gz + dx * 0.4], [gx + dz * 0.4, gy0, gz - dx * 0.4], [gx + dx * 1.6, gy0 + 0.65 * sz, gz + dz * 1.6], col);
        }
        if (flowers && rnd() < 0.4) {
          const fy = gy0 + 0.5 * sz, r = 0.28;
          props.quad([gx - r, fy, gz], [gx, fy, gz - r], [gx + r, fy, gz], [gx, fy, gz + r], flowers);
        }
      }
    }
  }

  // ---- distant mountains / mesas
  if (themeKey === 'city') citySkyline();
  else for (let rgi = 0; rgi < 5; rgi++) {
    const base = rgi / 5 * TAU + rnd() * 0.5;
    for (let k = 0; k < 6; k++) {
      const ang = base + (k - 3) * 0.12 + rnd() * 0.05, dist = 880 + rnd() * 320;
      const x = cx + Math.cos(ang) * dist, z = cz + Math.sin(ang) * dist, rot = rnd() * 3;
      const desert = themeKey === 'desert', alpine = themeKey === 'snow';
      const r = desert ? 90 + rnd() * 120 : 110 + rnd() * 130;
      const rawHeight = desert ? 70 + rnd() * 110 : (alpine ? 140 : 90) + rnd() * 150 + (k === 2 || k === 3 ? 60 : 0);
      if (opts.homeGrid) {
        const y = GROUND_Y - 2;
        ground.cone([x, y, z], r, r * 0.3, rawHeight * 0.7, 7, [0.44, 0.50, 0.44], rot);
        ground.cone([x, y + rawHeight * 0.7, z], r * 0.3, 0, rawHeight * 0.3, 7, [0.98, 0.98, 1], rot);
        continue;
      }
      const hh = rawHeight * (desert ? 0.92 : alpine ? 0.84 : 0.50);
      if (distToTrack(x, z) <= r * 1.30 + S) continue;
      const y = GROUND_Y - 4, lean = r * 0.26 * Math.cos(rot * 2), segments = desert ? 8 : 7;
      const ring = (scale, height) => Array.from({ length: segments }, (_, i) => {
        const angle = rot + i * TAU / segments;
        const width = scale * r * (0.91 + 0.08 * Math.sin(i * 2.7 + rot));
        const ripple = height === 0 ? 0 : Math.cos(angle * 2 + rot) * hh * (desert ? 0.026 : 0.055);
        return [x + Math.cos(angle) * width * 1.16 + lean * height,
          y + height * hh + ripple, z + Math.sin(angle) * width * 0.82];
      });
      const face = (lower, upper, col) => {
        for (let i = 0; i < segments; i++) {
          const next = (i + 1) % segments;
          ground.quad(lower[i], lower[next], upper[next], upper[i], col);
        }
      };
      const baseRing = ring(1, 0);
      if (desert) {
        const bench = ring(0.84, 0.42), lip = ring(0.80, 0.60), crown = ring(0.72, 1);
        face(baseRing, bench, [0.68, 0.42, 0.30]);
        face(bench, lip, [0.75, 0.50, 0.35]);
        face(lip, crown, [0.70, 0.45, 0.33]);
        for (let i = 1; i < segments - 1; i++) ground.tri(crown[0], crown[i], crown[i + 1], [0.76, 0.52, 0.38]);
      } else {
        const line = alpine ? 0.45 : 0.73, shoulder = ring(1 - line, line);
        face(baseRing, shoulder, alpine ? [0.51, 0.57, 0.65] : [0.45, 0.53, 0.44]);
        const ridge = r * (alpine ? 0.22 : 0.35), crest = [Math.cos(rot) * ridge, Math.sin(rot) * ridge];
        const high = [x + lean + crest[0], y + hh, z + crest[1]];
        const low = [x + lean - crest[0], y + hh * (alpine ? 0.83 : 0.92), z - crest[1]];
        const cap = alpine ? [0.91, 0.95, 0.98] : [0.76, 0.80, 0.73];
        for (let i = 0; i < segments; i++) {
          const next = (i + 1) % segments, peak = Math.cos(i * TAU / segments) > 0 ? high : low;
          const other = Math.cos(next * TAU / segments) > 0 ? high : low;
          ground.tri(shoulder[i], shoulder[next], peak, cap);
          if (peak !== other) ground.tri(shoulder[next], other, peak, cap);
        }
      }
    }
  }
  // ---- clouds
  const cloudCount = opts.homeGrid ? 30 : opts.cond?.time === 'night' && opts.cond?.weather === 'clear' ? 0 : themeKey === 'desert' ? 10 : 16;
  for (let k = 0; k < cloudCount; k++) {
    const ang = rnd() * TAU, dist = 150 + rnd() * 900;
    const x = cx + Math.cos(ang) * dist, z = cz + Math.sin(ang) * dist, y = 100 + rnd() * 60, parts = 4 + Math.floor(rnd() * 3);
    for (let q = 0; q < parts; q++) {
      // the middle puffs are the biggest; all puffs sit on the same flat underside
      const mid = 1 - Math.abs(q - (parts - 1) / 2) / parts, s = (7 + rnd() * 5) * (0.75 + mid * 0.7);
      const center = [x + (q - parts / 2) * s * 0.95, y + s * 0.5, z + (rnd() - 0.5) * 8];
      if (opts.homeGrid) ground.ico(center, [s * 1.3, s * 0.6, s], [2.2, 2.15, 2.1], 0.15, rnd);
      else ground.ico(center, [s * 1.2, s * 0.62, s * 0.95], [1.78, 1.79, 1.82], 0.12, rnd);
    }
  }
  const cond = opts.cond || {};
  if (cond.time !== 'night') lamps.length = 0;   // lamps only light up at night
  if (cond.time === 'night') {
    let n = 0;
    for (const t of trk.tiles) {
      if (t.belowTrack || t.kind !== 'straight' || !['road', 'boost', 'ice'].includes(t.type)) continue;
      const side = n++ % 2 ? 1 : -1, base = add(t.c, mul(t.r, side * (W / 2 + 0.55))), head = add(t.c, mul(t.r, side * (W / 2 - 2.2)));
      const y = t.y0, pole = [0.24, 0.25, 0.28], props = onTile(t);
      props.box([base[0] - 0.14, y, base[2] - 0.14], [base[0] + 0.14, y + 7.4, base[2] + 0.14], pole);
      const a = [Math.min(base[0], head[0]) - 0.09, y + 7.25, Math.min(base[2], head[2]) - 0.09], b = [Math.max(base[0], head[0]) + 0.09, y + 7.45, Math.max(base[2], head[2]) + 0.09];
      props.box(a, b, pole);
      props.box([head[0] - 0.35, y + 7.05, head[2] - 0.35], [head[0] + 0.35, y + 7.3, head[2] + 0.35], [1.0, 0.92, 0.75]);
      lamps.push([head[0], y + 6.95, head[2]]);
    }
  }
  // Endless Rush: every piece is drawn on its own, moved by the matrix the game sets when it falls.
  if (tileMeshes) for (const [t, mesh] of tileMeshes) anims.push({ mesh, fn: () => t.fallM || TILE_STILL });
  const tileSigns = tileMeshes?.signs ? [...tileMeshes.signs].map(([t, mesh]) => ({ mesh, fn: () => t.fallM || TILE_STILL })) : [];
  const theme = themeWith(th, cond);
  if (opts.homeGrid) Object.assign(theme, { grade: [0.2, 1.1, 1], glow: [1, 0.95, 0.82], glowAmt: 1 });
  return { props, ground, signs, tileSigns, water, emissive, anims, smoke, center: [cx, 0, cz], gh, theme, themeKey, lake, lakeR, standSide, lamps, cond, homeGrid: !!opts.homeGrid };

  // ================= theme scenery functions =================
  function tree(x, z, s, kind) {
    const y = gh(x, z), snow = kind === 3;
    const tw = 0.36 + rnd() * 0.2, trunk = 2.3 + rnd() * 0.7;
    const rot = rnd() * 3, green = 0.9 + rnd() * 0.2;
    if (opts.homeGrid) {
      props.box([x - tw * s, y - 1, z - tw * s], [x + tw * s, y + trunk * s, z + tw * s], [0.42, 0.28, 0.17]);
      if (kind === 0) {
        props.cone([x, y + 2 * s, z], 3.4 * s, 0, 5.4 * s, 6, mul([0.16, 0.44, 0.23], green), rot);
        props.cone([x, y + 4.8 * s, z], 2.5 * s, 0, 4.4 * s, 6, mul([0.20, 0.51, 0.26], green), rot + 0.5);
      } else if (kind === 1) props.ico([x, y + 5 * s, z], [3.1 * s, 2.8 * s, 3.1 * s], [0.34, 0.58, 0.22], 0.3, rnd);
      else props.ico([x, y + 4.8 * s, z], [2.8 * s, 2.6 * s, 2.8 * s], [0.88, 0.55, 0.18], 0.3, rnd);
      return;
    }
    const growth = 0.72 + 0.85 * cellNoise(x * 0.19, z * 0.17);
    const h = s * growth, radius = s * (0.76 + growth * 0.23);
    props.box([x - tw * radius, y - 1, z - tw * radius], [x + tw * radius, y + trunk * h, z + tw * radius], [0.32, 0.25, 0.19]);
    if (kind === 0 || snow) {
      const needles = mul(snow ? [0.18, 0.32, 0.31] : [0.18, 0.36, 0.25], green);
      const tips = mul(snow ? [0.82, 0.89, 0.93] : [0.32, 0.47, 0.30], green);
      const lean = Math.sin(rot * 2) * radius * 0.18;
      const crown = (width, bottom, height, turn, lower) => {
        const rim = [], shoulder = [];
        for (let i = 0; i < 6; i++) {
          const angle = turn + i * TAU / 6;
          const reach = width * radius * (0.92 + 0.09 * Math.cos(i * 2.6 + rot));
          const dx = Math.cos(angle) * reach, dz = Math.sin(angle) * reach;
          rim.push([x + dx, y + (bottom + 0.23 * Math.sin(i * 2.4 + rot)) * h, z + dz]);
          if (lower) shoulder.push([x + dx * 0.74, y + (bottom + height * 0.36) * h, z + dz * 0.74]);
        }
        const tip = [x + lean, y + (bottom + height) * h, z];
        for (let i = 0; i < 6; i++) {
          const n = (i + 1) % 6;
          if (lower) {
            props.triC(rim[i], rim[n], shoulder[n], needles, needles, tips);
            props.triC(rim[i], shoulder[n], shoulder[i], needles, tips, tips);
            props.tri(shoulder[i], shoulder[n], tip, tips);
          } else {
            props.triC(rim[i], rim[n], tip, needles, needles, tips);
          }
        }
      };
      crown(3.15, 1.15, 5.90, rot, true);
      crown(1.98, 4.25, 5.12, rot + 0.47, false);
    } else {
      const colour = kind === 1 ? [0.35, 0.49, 0.27] : [0.62, 0.49, 0.29];
      props.ico([x, y + 4.8 * h, z], [3.25 * radius, 3.1 * h, 2.85 * radius], mul(colour, green), 0.26, rnd);
    }
  }
  function forests(count, kinds, n0, n1) {
    for (let f = 0; f < count; f++) {
      const [fx, fz] = area(), fr = 22 + rnd() * 30, kind = kinds[Math.floor(rnd() * kinds.length)], n = n0 + Math.floor(rnd() * (n1 - n0));
      for (let k = 0; k < n; k++) {
        const a = rnd() * TAU, r = Math.sqrt(rnd()) * fr, x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
        if (okSpot(x, z)) {
          const bend = Math.sin(f * 2.1), swell = Math.cos(f * 2.1);
          const across = (x - fx) * bend + (z - fz) * swell;
          const gx = x - across * bend * 0.49, gz = z - across * swell * 0.49;
          const inGrove = okSpot(gx, gz);
          tree(inGrove ? gx : x, inGrove ? gz : z, 0.8 + rnd() * 0.7, kind === 1 && rnd() < 0.08 ? 2 : kind);
        }
      }
    }
  }
  function rocks(n, col, snowCap) {
    for (let k = 0; k < n; k++) {
      const [x, z] = area(); if (!okSpot(x, z, S * 0.7)) continue;
      const s = 1 + rnd() * 2.4, y = gh(x, z), gr = 0.9 + rnd() * 0.15;
      props.ico([x, y + s * 0.3, z], [s * 1.3, s, s * 1.1], mul(col, gr), 0.35, rnd);
      if (snowCap) props.ico([x, y + s * 0.75, z], [s * 1.0, s * 0.45, s * 0.85], [0.96, 0.97, 1.0], 0.2, rnd);
    }
  }
  // ---- Night City: blocks of towers with lit windows and neon, and a skyline far away
  function tower(x, z, hw, hd, h, far) {
    const y0 = gh(x, z) - 1, shade = 0.12 + rnd() * 0.12, tint = [[1, 1, 1.08], [1.04, 1, 0.96], [0.94, 0.98, 1.12]][Math.floor(rnd() * 3)];
    const col = mul(tint, shade + 0.045);
    props.box([x - hw, y0, z - hd], [x + hw, y0 + h, z + hd], col, mul(col, 0.75));
    if (!far && rnd() < 0.5) props.box([x - hw * 0.45, y0 + h, z - hd * 0.45], [x + hw * 0.45, y0 + h + 3 + rnd() * 7, z + hd * 0.45], mul(col, 1.15));
    const wc = rnd() < 0.68 ? [0.85, 0.72, 0.54] : [0.57, 0.71, 0.81], step = far ? 9 : 4, segs = far ? 2 : 3, lit = far ? 0.35 : 0.42, o = 0.06;
    const faces = [[[x - hw, z + hd + o], [x + hw, z + hd + o]], [[x + hw, z - hd - o], [x - hw, z - hd - o]], [[x + hw + o, z + hd], [x + hw + o, z - hd]], [[x - hw - o, z - hd], [x - hw - o, z + hd]]];
    for (let yA = y0 + 4; yA < y0 + h - 3; yA += step) {
      const yB = yA + (far ? 2.5 : 1.45);
      for (const [a, b] of faces) for (let s = 0; s < segs; s++) {
        if (rnd() > lit) continue;
        const t0 = (s + 0.20) / segs, t1 = (s + 0.65) / segs, k = 0.53 + rnd() * 0.34;
        const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        emissive.quad([p0[0], yA, p0[1]], [p1[0], yA, p1[1]], [p1[0], yB, p1[1]], [p0[0], yB, p0[1]], mul(wc, k));
      }
    }
    if (!far && rnd() < 0.35) {   // neon band around the tower
      const nc = [[0.71, 0.32, 0.46], [0.28, 0.65, 0.72], [0.54, 0.43, 0.72], [0.37, 0.66, 0.56]][Math.floor(rnd() * 4)], yN = y0 + h * (0.55 + rnd() * 0.4);
      for (const [a, b] of faces) emissive.quad([a[0], yN, a[1]], [b[0], yN, b[1]], [b[0], yN + 0.7, b[1]], [a[0], yN + 0.7, a[1]], nc);
    }
  }
  // A double-sided illuminated eight identifies the same junction from the
  // approach below and from the elevated road. Its base clears both lanes.
  function crossingBeacon() {
    const bridge = trk.tiles.find(t => t.aboveTrack && t.kind === 'straight');
    if (!bridge) return;
    const foot = add(bridge.c, add(mul(bridge.d, 13), mul(bridge.r, 13)));
    const groundY = gh(foot[0], foot[2]), origin = [foot[0], bridge.y0, foot[2]];
    const face = norm(mul(add(bridge.d, bridge.r), -1)), side = rightOf(face);
    const casing = [0.18, 0.23, 0.28], iron = [0.09, 0.12, 0.16];
    const point = (x, y, z) => add(add(add(origin, mul(side, x)), [0, y, 0]), mul(face, z));
    const casingBox = (x0, x1, y0, y1, z0, z1, colour) =>
      props.lbox(origin, side, face, x0, x1, y0, y1, z0, z1, colour);

    casingBox(-2, 2, groundY - bridge.y0 - 0.5, groundY - bridge.y0 + 1, -1.45, 1.45, casing);
    casingBox(-0.85, 0.85, groundY - bridge.y0 + 1, 2, -0.75, 0.75, iron);
    casingBox(-3.15, 3.15, 1.8, 14.1, -0.58, 0.58, casing);
    const ring = (cy, sx, sy, thickness, z, colour) => {
      const corners = [[-0.62, 1], [0.62, 1], [1, 0.60], [1, -0.60],
                       [0.62, -1], [-0.62, -1], [-1, -0.60], [-1, 0.60]];
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i], b = corners[(i + 1) % corners.length];
        emissive.quad(point(a[0]*sx, cy+a[1]*sy, z), point(b[0]*sx, cy+b[1]*sy, z),
          point(b[0]*(sx-thickness), cy+b[1]*(sy-thickness), z),
          point(a[0]*(sx-thickness), cy+a[1]*(sy-thickness), z), colour);
      }
    };
    const cyan = [0.22, 0.88, 0.96], amber = [1.0, 0.59, 0.15];
    for (const z of [-0.61, 0.61]) {
      ring(10.55, 2.22, 2.38, 0.48, z, cyan);
      ring(5.72, 2.48, 2.45, 0.5, z, cyan);
      emissive.quad(point(-2.5, 2.16, z), point(2.5, 2.16, z),
                    point(2.5, 2.55, z), point(-2.5, 2.55, z), amber);
    }
  }
  function cityScenery() {
    const placed = [];
    for (let k = 0; k < 900 && placed.length < 130; k++) {
      const x = cx + (rnd() - 0.5) * (spanX + 380), z = cz + (rnd() - 0.5) * (spanZ + 380), hw = 7 + rnd() * 13, hd = 7 + rnd() * 13, m = Math.max(hw, hd);
      if (distToTrack(x, z) < m + 17 || inLake(x, z, m + 8) || nearLandmark(x, z, m + 10)) continue;
      if (placed.some(p => Math.abs(p[0] - x) < p[2] + hw + 5 && Math.abs(p[1] - z) < p[3] + hd + 5)) continue;
      placed.push([x, z, hw, hd]);
      tower(x, z, hw, hd, 16 + rnd() * (distToTrack(x, z) > 110 ? 120 : 55), false);
    }
  }
  function citySkyline() {
    for (let k = 0; k < 46; k++) {
      const ang = rnd() * TAU, dist = 700 + rnd() * 600, x = cx + Math.cos(ang) * dist, z = cz + Math.sin(ang) * dist;
      const hw = 18 + rnd() * 22, hd = 18 + rnd() * 22, h = 110 + rnd() * 260;
      if (distToTrack(x, z) > Math.hypot(hw, hd) + S) tower(x, z, hw, hd, h, true);
    }
  }
  // Distance boards count down to the first bend. On the outside of the turn,
  // a cut-metal sunrise and a single oversized arrow mark the change of direction.
  function sunnyStartCorner() {
    const turn = trk.tiles.find(t => t.kind === 'arc');
    const entry = arcPoint(turn, 0), forward = arcTangent(turn, 0), side = rightOf(forward);
    const ink = [0.10, 0.19, 0.22], steel = [0.32, 0.37, 0.36];
    // Sample solid swatches inside the existing sign atlas for reflective
    // lettering. This keeps the face legible in shadow without an extra material.
    // Use a small solid area. Zero-area UVs make anisotropic sampling
    // unstable and can punch black speckles through the arrow and sun.
    const white = uvOf([7,7,9,9]);  // inside a white square of the start checker
    const [adX, adY] = ATLAS.slot(2);
    const orange = uvOf([adX + 7, adY + 5,9,8]);
    const at = (origin, x, y, depth) => add(add(add(origin, mul(side, x)), [0, y, 0]), mul(forward, depth));
    const paint = (origin, x0, x1, y0, y1, colour, depth = -0.17) =>
      signs.quad(at(origin, x0,y0,depth), at(origin, x1,y0,depth),
                 at(origin, x1,y1,depth), at(origin, x0,y1,depth), colour);
    const leg = (origin, x, top, width) => {
      const p = at(origin, x, 0, 0);
      post(props, p[0], p[2], gh(p[0],p[2]) - 0.2, origin[1] + top, width, steel);
    };
    // Block lettering stays sharp on Low. The left orange stripe ties the
    // numbered brake boards to the much larger pointer at the corner.
    const bars = [[0.05,0.60,0.52,0.67],[0.49,0.61,0.00,0.59],[0.49,0.61,-0.58,0.01],
      [0.05,0.60,-0.66,-0.50],[0.04,0.16,-0.58,0.01],[0.04,0.16,0.00,0.59],[0.05,0.60,-0.07,0.08]];
    const digits = { '0':[0,1,2,3,4,5], '2':[0,1,6,4,3], '5':[0,5,6,2,3] };
    for (const distance of [50,25]) {
      const origin = at(entry, -10.1, 0, -distance);
      leg(origin, 0, 1.20, 0.16);
      props.obox(at(origin,0,2.12,0), side,UP,forward, 1.48,1.04,0.13, ink);
      paint(origin,-1.36,-1.19,1.18,3.06,orange);
      Array.from(String(distance)).forEach((digit,i) => {
        const left = -0.98 + 1.07*i;
        for (const k of digits[digit]) {
          const [x0,x1,y0,y1] = bars[k];
          paint(origin,left+x0*1.38,left+x1*1.38,2.12+y0*1.23,2.12+y1*1.23,white);
        }
      });
    }
    const origin = at(entry, 0, 0, 26);
    leg(origin,-3.8,3.6,0.27); leg(origin,3.8,3.6,0.27);
    props.obox(at(origin,0,5.65,0),side,UP,forward,5.55,2.22,0.24,ink);
    const front = -0.28;
    paint(origin,-5.38,5.38,3.54,3.75,orange,front);
    // The sun disk rises above the steel panel; the cut bands stop at its edges.
    const sunX = -2.67, horizon = 7.54, radius = 2.60;
    for (let i=0;i<14;i++) {
      const a = Math.PI*i/14, b = Math.PI*(i+1)/14;
      const tip = at(origin,sunX+radius*Math.cos(b),horizon+radius*Math.sin(b),front);
      signs.quad(at(origin,sunX,horizon,front),
        at(origin,sunX+radius*Math.cos(a),horizon+radius*Math.sin(a),front),tip,tip,orange);
    }
    for (const [y0,y1,w] of [[7.05,7.38,2.54],[6.58,6.85,2.31],[6.16,6.36,1.91]]) {
      paint(origin,sunX-w,sunX+w,y0,y1,orange,front);
    }
    // Positive local x is the driver's right when approaching the bend.
    paint(origin,-0.15,2.72,5.09,5.99,white,front);
    const upper = at(origin,2.55,6.90,front);
    signs.quad(at(origin,2.55,4.18,front),at(origin,4.95,5.54,front),upper,upper,white);
  }
  function valleyScenery() {
    forests(11, [0, 0, 1], 14, 30);
    for (let k = 0; k < 45; k++) { const [x, z] = area(); if (okSpot(x, z)) tree(x, z, 0.9 + rnd() * 0.6, rnd() < 0.15 ? 2 : (rnd() < 0.5 ? 0 : 1)); }
    rocks(35, [0.58, 0.57, 0.55]);
    if (lake) {   // jetty
      const a = rnd() * TAU, p0 = [lake[0] + Math.cos(a) * (lakeR + 4), lake[1] + Math.sin(a) * (lakeR + 4)];
      const dj = [-Math.cos(a), 0, -Math.sin(a)], sd = rightOf(dj);
      props.lbox([p0[0], GROUND_Y, p0[1]], sd, dj, -1.6, 1.6, 0.0, 0.4, 0, 14, COL.wood);
      for (const k of [0, 5, 10, 14]) for (const s of [-1.4, 1.4]) { const pp = add(add([p0[0], 0, p0[1]], mul(dj, k)), mul(sd, s)); post(props, pp[0], pp[2], GROUND_Y - 1.5, GROUND_Y + 0.4, 0.15, COL.wood); }
    }
    if (landmark) {   // farm: barn, windmill (moving blades), fence
      const [fx, fz] = landmark, y = gh(fx, fz), ax = [1, 0, 0], az = [0, 0, 1];
      props.lbox([fx + 14, y, fz], ax, az, -6, 6, -1, 6, -9, 9, [0.72, 0.16, 0.12]);
      props.lbox([fx + 14, y, fz], ax, az, -1.6, 1.6, 0, 4.5, -9.05, -8.9, COL.white);
      const rA = [fx + 7.4, y + 6, fz - 9.4], rB = [fx + 20.6, y + 6, fz - 9.4], rC = [fx + 20.6, y + 6, fz + 9.4], rD = [fx + 7.4, y + 6, fz + 9.4];
      const r0 = [fx + 14, y + 10, fz - 9.4], r1 = [fx + 14, y + 10, fz + 9.4];
      props.quad(rA, r0, r1, rD, [0.36, 0.30, 0.28]); props.quad(rB, r0, r1, rC, [0.40, 0.33, 0.30]);
      props.tri([fx + 8, y + 6, fz - 9], [fx + 20, y + 6, fz - 9], [fx + 14, y + 10, fz - 9], [0.72, 0.16, 0.12]);
      props.tri([fx + 8, y + 6, fz + 9], [fx + 20, y + 6, fz + 9], [fx + 14, y + 10, fz + 9], [0.72, 0.16, 0.12]);
      props.cone([fx, y - 1, fz], 3.4, 2.0, 15, 8, [0.95, 0.93, 0.88]);
      props.cone([fx, y + 14, fz], 2.3, 0, 3.4, 8, [0.30, 0.30, 0.34]);
      const blades = new MeshBuilder();
      blades.box([-0.5, -0.5, -0.4], [0.5, 0.5, 0.4], [0.3, 0.3, 0.33]);
      for (let k = 0; k < 4; k++) {
        const a = k / 4 * TAU, d = [Math.cos(a), Math.sin(a), 0], s = [-Math.sin(a), Math.cos(a), 0];
        blades.obox(mul(d, 4.6), d, s, [0, 0, 1], 4.2, 0.12, 0.08, COL.wood);
        blades.obox(add(mul(d, 5.4), mul(s, 0.75)), d, s, [0, 0, 1], 3.2, 0.65, 0.04, [0.96, 0.94, 0.88]);
      }
      const hub = [fx, y + 13.2, fz - 2.6];
      anims.push({ mesh: blades, fn: t => m4mul(m4T(hub[0], hub[1], hub[2]), m4Rz(t * 0.9)) });
      for (let k = 0; k < 18; k++) {
        const a0 = -0.6 + k * 0.17, x = fx + 14 + Math.cos(a0) * 32, z = fz + Math.sin(a0) * 32;
        if (distToTrack(x, z) < S) continue;
        const gy = gh(x, z);
        post(props, x, z, gy - 1, gy + 1.6, 0.15, COL.wood);
        const a1 = a0 + 0.17, x1 = fx + 14 + Math.cos(a1) * 32, z1 = fz + Math.sin(a1) * 32;
        if (k < 17) for (const hy of [0.7, 1.3]) {
          const d = norm([x1 - x, 0, z1 - z]);
          props.obox([(x + x1) / 2, gy + hy, (z + z1) / 2], rightOf(d), UP, d, 0.06, 0.08, Math.hypot(x1 - x, z1 - z) / 2, COL.wood);
        }
      }
    }
    // hot-air balloon drifting around
    const balloon = new MeshBuilder();
    const prof = [[0, 0.8], [1.6, 2.2], [3.6, 3.6], [6, 4.6], [8.6, 4.8], [10.8, 4.2], [12.4, 2.8], [13.2, 1.2], [13.4, 0]];
    for (let k = 0; k < prof.length - 1; k++) {
      const [y0, r0] = prof[k], [y1, r1] = prof[k + 1];
      for (let q = 0; q < 12; q++) {
        const a0 = q / 12 * TAU, a1 = (q + 1) / 12 * TAU, col = q % 2 ? [0.9, 0.2, 0.18] : [1, 0.82, 0.22];
        const Pp = (yy, rr, a) => [Math.cos(a) * rr, yy, Math.sin(a) * rr];
        balloon.quad(Pp(y0, r0, a0), Pp(y0, r0, a1), Pp(y1, r1, a1), Pp(y1, r1, a0), col);
      }
    }
    balloon.box([-0.7, -3.6, -0.7], [0.7, -2.4, 0.7], COL.wood);
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) balloon.box([x - 0.04, -2.4, z - 0.04], [x + 0.04, 0.4, z + 0.04], COL.dark);
    // At the title screen the balloon first enters over the grandstand.
    const startPhase = opts.homeGrid ? 4.10 : 0;
    anims.push({ mesh: balloon, fn: t => m4T(cx + Math.cos(startPhase + t * 0.02) * 160, 60 + Math.sin(t * 0.4) * 3,
      cz + Math.sin(startPhase + t * 0.02) * 160), noShadow: true });
  }
  function cactus(x, z, s) {
    const y = gh(x, z), g = [0.33, 0.48, 0.32], g2 = [0.29, 0.42, 0.29];
    const cw = 0.45 + rnd() * 0.2, ch = 5.6 + rnd() * 1.8;
    props.box([x - cw * s, y - 1, z - cw * s], [x + cw * s, y + ch * s, z + cw * s], g, g2);
    const arms = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < arms; k++) {
      const sx = k === 0 ? 1 : -1, ay = y + (2.2 + rnd() * 2) * s, al = (1.4 + rnd() * 0.6) * s;
      const xa = x + sx * (0.5 * s + al);
      props.box([Math.min(x + sx * 0.5 * s, xa), ay - 0.4 * s, z - 0.4 * s], [Math.max(x + sx * 0.5 * s, xa), ay + 0.4 * s, z + 0.4 * s], g2);
      props.box([xa - 0.4 * s, ay - 0.4 * s, z - 0.4 * s], [xa + 0.4 * s, ay + (1.8 + rnd()) * s, z + 0.4 * s], g);
    }
  }
  function desertScenery() {
    // mesas and rock spires near the track
    for (let k = 0; k < 16; k++) {
      const [x, z] = area(); if (distToTrack(x, z) < 70 || inLake(x, z, 20) || nearLandmark(x, z, 50)) continue;
      const r = 14 + rnd() * 26, hh = 18 + rnd() * 34, y = gh(x, z) - 2, rot = rnd() * 3;
      const bands = [[0.76, 0.40, 0.25], [0.84, 0.52, 0.32], [0.70, 0.36, 0.24], [0.88, 0.60, 0.38]];
      const nb = 3 + Math.floor(rnd() * 2);
      for (let q = 0; q < nb; q++) props.cone([x, y + q * hh / nb, z], r * (1 - q * 0.06), r * (0.94 - q * 0.06), hh / nb, 7, bands[q % 4], rot);
    }
    for (let k = 0; k < 18; k++) {
      const [x, z] = area(); if (!okSpot(x, z, 50)) continue;
      const r = 3 + rnd() * 4, hh = 12 + rnd() * 22, y = gh(x, z) - 1;
      props.cone([x, y, z], r, r * 0.45, hh, 6, [0.78, 0.44, 0.27], rnd() * 3);
    }
    // a rock arch
    { const [x, z] = area(); if (okSpot(x, z, 60)) { const y = gh(x, z) - 1, col = [0.80, 0.46, 0.28];
      props.box([x - 14, y, z - 3], [x - 8, y + 20, z + 3], col); props.box([x + 8, y, z - 3], [x + 14, y + 20, z + 3], col);
      props.box([x - 15, y + 18, z - 3.5], [x + 15, y + 25, z + 3.5], mul(col, 1.08)); } }
    for (let k = 0; k < 120; k++) { const [x, z] = area(); if (okSpot(x, z)) cactus(x, z, 0.8 + rnd() * 0.6); }
    for (let k = 0; k < 140; k++) {   // dry shrubs
      const [x, z] = area(); if (!okSpot(x, z, S * 0.7)) continue;
      const s = 0.8 + rnd() * 1.2; props.ico([x, gh(x, z) + s * 0.4, z], [s * 1.3, s * 0.8, s * 1.3], [0.58, 0.55, 0.30], 0.4, rnd);
    }
    rocks(50, [0.78, 0.55, 0.38]);
    if (landmark) {   // oil pump with a nodding head, and a water tower
      const [fx, fz] = landmark, y = gh(fx, fz);
      props.box([fx - 4, y - 1, fz - 1.5], [fx + 4, y + 0.6, fz + 1.5], [0.35, 0.35, 0.38]);
      props.obox([fx - 1.3, y + 3.2, fz], [0.8, -0.6, 0], [0.6, 0.8, 0], [0, 0, 1], 0.25, 3.4, 0.25, [0.25, 0.25, 0.28]);
      props.obox([fx + 1.3, y + 3.2, fz], [0.8, 0.6, 0], [-0.6, 0.8, 0], [0, 0, 1], 0.25, 3.4, 0.25, [0.25, 0.25, 0.28]);
      props.box([fx + 3.5, y + 0.6, fz - 1], [fx + 5.5, y + 2.4, fz + 1], [0.85, 0.75, 0.15]);
      const beam = new MeshBuilder();
      beam.box([-5.5, -0.35, -0.35], [4.5, 0.35, 0.35], [0.85, 0.75, 0.15]);
      beam.hexa([[-6.8, -2.6, -0.4], [-5.2, -2.6, -0.4], [-5.2, -2.6, 0.4], [-6.8, -2.6, 0.4], [-7.2, 0.6, -0.4], [-5.2, 0.6, -0.4], [-5.2, 0.6, 0.4], [-7.2, 0.6, 0.4]], [0.25, 0.25, 0.28]);
      const piv = [fx, y + 6.6, fz];
      anims.push({ mesh: beam, fn: t => m4mul(m4T(piv[0], piv[1], piv[2]), m4Rz(Math.sin(t * 1.4) * 0.28)) });
      const tx = fx + 22, tz = fz + 8, ty = gh(tx, tz);
      for (const [dx, dz] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) props.box([tx + dx - 0.25, ty - 1, tz + dz - 0.25], [tx + dx + 0.25, ty + 14, tz + dz + 0.25], COL.wood);
      props.cone([tx, ty + 14, tz], 4.5, 4.5, 7, 10, [0.62, 0.42, 0.28]);
      props.cone([tx, ty + 21, tz], 4.8, 0, 3, 10, [0.40, 0.30, 0.25]);
    }
  }
  function snowman(x, z, s) {
    const y = gh(x, z), w = [0.97, 0.98, 1.0];
    props.ico([x, y + 1.1 * s, z], [1.4 * s, 1.3 * s, 1.4 * s], w);
    props.ico([x, y + 3.0 * s, z], [1.0 * s, 0.95 * s, 1.0 * s], w);
    props.ico([x, y + 4.5 * s, z], [0.7 * s, 0.7 * s, 0.7 * s], w);
    props.obox([x, y + 4.5 * s, z + 0.85 * s], [1, 0, 0], UP, [0, 0, 1], 0.12 * s, 0.12 * s, 0.4 * s, [1, 0.5, 0.1]);
    props.box([x - 0.32 * s, y + 4.7 * s, z + 0.58 * s], [x - 0.16 * s, y + 4.86 * s, z + 0.7 * s], COL.black);
    props.box([x + 0.16 * s, y + 4.7 * s, z + 0.58 * s], [x + 0.32 * s, y + 4.86 * s, z + 0.7 * s], COL.black);
    props.box([x - 0.75 * s, y + 5.05 * s, z - 0.75 * s], [x + 0.75 * s, y + 5.15 * s, z + 0.75 * s], COL.black);
    props.box([x - 0.5 * s, y + 5.15 * s, z - 0.5 * s], [x + 0.5 * s, y + 5.9 * s, z + 0.5 * s], COL.black);
    props.obox([x, y + 3.9 * s, z], [1, 0, 0], UP, [0, 0, 1], 0.75 * s, 0.14 * s, 0.75 * s, [0.85, 0.1, 0.15]);
    for (const sx of [-1, 1]) props.obox([x + sx * 1.6 * s, y + 3.4 * s, z], norm([sx, 0.5, 0]), [0, 0, 1], cross(norm([sx, 0.5, 0]), [0, 0, 1]), 0.9 * s, 0.07 * s, 0.07 * s, COL.wood);
  }
  function cabin(x, z, rot) {
    const y = gh(x, z), ax = [Math.cos(rot), 0, Math.sin(rot)], az = [-Math.sin(rot), 0, Math.cos(rot)], o = [x, y, z];
    for (let k = 0; k < 6; k++) props.lbox(o, ax, az, -5, 5, -1 + k * 0.9, -0.1 + k * 0.9, -4, 4, k % 2 ? [0.50, 0.32, 0.18] : [0.44, 0.28, 0.16]);
    props.lbox(o, ax, az, -1, 1, 0, 3, 4, 4.15, [0.3, 0.2, 0.12]);
    props.lbox(o, ax, az, 2, 3.6, 2, 3.4, 4, 4.12, [1, 0.85, 0.45]);
    const p = (lx, ly, lz) => add(add(add(o, mul(ax, lx)), [0, ly, 0]), mul(az, lz));
    props.quad(p(-5.8, 4.4, -4.8), p(-5.8, 4.4, 4.8), p(0, 8.2, 4.8), p(0, 8.2, -4.8), [0.96, 0.97, 1.0]);
    props.quad(p(5.8, 4.4, -4.8), p(5.8, 4.4, 4.8), p(0, 8.2, 4.8), p(0, 8.2, -4.8), [0.92, 0.94, 0.98]);
    props.tri(p(-5, 4.4, 4), p(5, 4.4, 4), p(0, 7.8, 4), [0.50, 0.32, 0.18]);
    props.tri(p(-5, 4.4, -4), p(5, 4.4, -4), p(0, 7.8, -4), [0.50, 0.32, 0.18]);
    props.lbox(o, ax, az, 2.4, 3.6, 5, 9.5, -2, -0.8, [0.45, 0.42, 0.4]);
    smoke.push(p(3, 9.8, -1.4));
  }
  function snowScenery() {
    forests(13, [3], 16, 32);
    for (let k = 0; k < 60; k++) { const [x, z] = area(); if (okSpot(x, z)) tree(x, z, 0.9 + rnd() * 0.7, 3); }
    rocks(40, [0.52, 0.54, 0.58], true);
    for (let k = 0; k < 6; k++) { const [x, z] = area(); if (okSpot(x, z, 30)) snowman(x, z, 0.9 + rnd() * 0.4); }
    // a snowman next to the start gate
    { const t = trk.start, side = trk.occ.has((t.cell[0] - Math.round(t.r[0])) + ',' + (t.cell[1] - Math.round(t.r[2]))) ? 1 : -1;
      const p = add(t.c, mul(t.r, side * -(W / 2 + 6))); snowman(p[0], p[2], 1.1); }
    if (landmark) {
      const [fx, fz] = landmark;
      cabin(fx, fz, rnd() * TAU); cabin(fx + 18, fz + 10, rnd() * TAU); cabin(fx - 10, fz + 20, rnd() * TAU);
    }
    // ski lift going up a hill
    { let best = null; for (let k = 0; k < 60; k++) { const [x, z] = area(); const d = distToTrack(x, z); if (d > 140 && d < 360 && !inLake(x, z, 30)) { best = [x, z]; break; } }
      if (best) {
        const dir = norm([best[0] - cx, 0, best[1] - cz]);
        let prev = null;
        for (let k = 0; k < 7; k++) {
          const p = [best[0] + dir[0] * k * 40, 0, best[1] + dir[2] * k * 40], y = gh(p[0], p[2]);
          props.box([p[0] - 0.5, y - 1, p[2] - 0.5], [p[0] + 0.5, y + 12, p[2] + 0.5], [0.45, 0.47, 0.5]);
          props.obox([p[0], y + 12, p[2]], rightOf(dir), UP, dir, 3.2, 0.3, 0.3, [0.45, 0.47, 0.5]);
          const top = [p[0], y + 11.6, p[2]];
          if (prev) for (const s of [-3, 3]) {
            const a = add(prev, mul(rightOf(dir), s)), b = add(top, mul(rightOf(dir), s)), mid = mul(add(a, b), 0.5), dd = norm(sub(b, a));
            props.obox(mid, rightOf(dir), cross(dd, rightOf(dir)), dd, 0.06, 0.06, len(sub(b, a)) / 2, COL.dark);
            const chair = lerp3(a, b, 0.5);
            props.box([chair[0] - 0.8, chair[1] - 2.6, chair[2] - 0.6], [chair[0] + 0.8, chair[1] - 2.2, chair[2] + 0.6], s > 0 ? [0.85, 0.15, 0.15] : [0.2, 0.4, 0.85]);
            props.box([chair[0] - 0.05, chair[1] - 2.2, chair[2] - 0.05], [chair[0] + 0.05, chair[1], chair[2] + 0.05], COL.dark);
          }
          prev = top;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------
// Cars: shared paint and wheel finishes
// ---------------------------------------------------------------------
// Body indices are stored in saves and replays: append new bodies before SOVEREIGN only with care.
const CAR_STYLES = ['COMET', 'BRICK', 'DART', 'BOLT', 'MANTIS', 'KESTREL', 'TYPHOON', 'SIDEWINDER', 'PULSAR', 'NIGHTJAR', 'SOVEREIGN'];
// Paint IDs are stored in saved cars and shared replays. Append new finishes here.
const PAINTS = [
  ['Ember', '#f25c1e'], ['Red', '#d92b2b'], ['Yellow', '#f5c518'], ['Green', '#7ac943'],
  ['Teal', '#18a999'], ['Blue', '#2a6fdb'], ['Violet', '#7b4bd6'], ['White', '#f2f2f2'],
  ['Graphite', '#2b2d33'], ['Lime', '#b6f03b'], ['Neon pink', '#ff3fa4'], ['Pearl', '#ece6d6'],
  ['Gold', '#d9a520'], ['Midnight', '#1c2a6e'], ['Cyan', '#14d9f0'], ['Lagoon', '#91dec9'],
  ['Gulf Blue', '#7bbfd6'], ['British Racing Green', '#12583f'], ['Signal Yellow', '#ffe135'],
  ['Mulberry', '#8f416a'], ['Chalk', '#dcd8cf'], ['Vermilion', '#f34b34'],
  ['Sunset', '#ff805c', '#652e6b'], ['Glacier', '#b8ecfa', '#2456c8'],
  ['Afterburn', '#ffc044', '#b91f42'], ['Aurora', '#79f2c4', '#8045c4'],
  ['Tidepool', '#3cd1c9', '#183764'], ['Heatwave', '#ffdf39', '#ca287f'],
].map(([name, front, rear]) => ({ name, front, rear })).concat(RushCollection.ofKind('paint'));
const paintName = index => PAINTS[index].name;
function paintSwatch(index) {
  const { front, rear } = PAINTS[index];
  return rear ? 'linear-gradient(120deg, ' + front + ', ' + rear + ')' : front;
}
const ACCENTS = ['#f7f7f7', '#1b1c20', '#ffd23f', '#e3262f', '#2a6fdb', '#ff7a1a', '#d9a520', '#39ff14', '#ff3fa4']
  .concat(RushCollection.ofKind('accent').map(item => item.color));
const WHEELS = [{ name: 'SILVER', rim: [0.75, 0.76, 0.8], hub: [0.35, 0.36, 0.4] }, { name: 'BLACK', rim: [0.15, 0.15, 0.17], hub: [0.3, 0.3, 0.33] },
                { name: 'WHITE', rim: [0.94, 0.94, 0.96], hub: [0.5, 0.5, 0.53] }, { name: 'RED', rim: [0.86, 0.12, 0.12], hub: [0.32, 0.05, 0.05] },
                { name: 'GOLD', rim: [0.96, 0.76, 0.26], hub: [0.55, 0.4, 0.12] }, { name: 'NEON', rim: [0.2, 1.0, 0.85], hub: [0.08, 0.4, 0.34] },
                { name: 'COPPER', rim: [0.88, 0.52, 0.36], hub: [0.31, 0.17, 0.15] }].concat(RushCollection.ofKind('wheel'));
const STICKERS = ['NUMBER', 'NONE', 'STAR', 'FLAMES', 'BOLT', 'CHECKER'];
const hex3 = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// Bake the finish into the RGB channels that the renderer already interpolates.
// Only vertices explicitly built with the main paint use the nose-to-tail blend.
class GradientPaintBody extends MeshBuilder {
  constructor(front, rear) {
    super();
    this.front = front; this.rear = rear;
  }
  colorAt(point, color) {
    return color === this.front ? lerp3(this.rear, this.front, clamp((point[2] + 2) / 4, 0, 1)) : color;
  }
  tri(a, b, c, color) {
    if (color === this.front) this.triC(a, b, c, color, color, color);
    else super.tri(a, b, c, color);
  }
  triC(a, b, c, ca, cb, cc) {
    super.triC(a, b, c, this.colorAt(a, ca), this.colorAt(b, cb), this.colorAt(c, cc));
  }
}

// Join adjacent cross-sections into a closed, faceted shell. The bottom edge
// can rise around a wheel while the painted shoulder continues above the arch.
function coachwork(mesh, stations, color, centerX = 0) {
  let last;
  for (const [z, bottom, top, lowWidth, topWidth] of stations) {
    const ring = [[centerX-lowWidth,bottom,z], [centerX+lowWidth,bottom,z],
      [centerX+topWidth,top,z], [centerX-topWidth,top,z]];
    if (!last) mesh.quad(ring[3],ring[2],ring[1],ring[0],color);
    else for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      mesh.quad(last[i],last[j],ring[j],ring[i],color);
    }
    last = ring;
  }
  mesh.quad(last[0],last[1],last[2],last[3],color);
}

function chassisTube(mesh, a, b, radius, color) {
  const dir = norm(sub(b,a));
  const side = norm(cross(Math.abs(dir[1]) > 0.9 ? [1,0,0] : UP, dir));
  const up = cross(dir, side);
  mesh.obox(lerp3(a,b,0.5), side, up, dir, radius, radius, len(sub(b,a)) / 2, color);
}

function mantisBody(body, paint, acc, trim, glass, lamp, rim) {
  const steel = surfaceColor([0.30,0.33,0.35], 'trim');
  const tire = surfaceColor([0.09,0.096,0.10], 'trim');
  const frame = surfaceColor([0.16,0.18,0.19], 'trim');
  const light = [1,0.94,0.71], red = [0.96,0.13,0.10];
  const tube = (a,b,w,color=frame) => chassisTube(body,a,b,w,color);
  // A narrow belly tub keeps the double wishbones and shock towers exposed.
  coachwork(body,[[-1.74,.54,.76,.32,.52],[-1.05,.43,.86,.55,.76],
    [.50,.46,.80,.52,.72],[1.03,.55,1.005,.43,.53],[1.68,.62,1.005,.37,.47],[2.01,.66,.82,.25,.36]],paint);
  coachwork(body,[[-1.83,.45,.53,.35,.43],[-1.10,.32,.43,.48,.58],[.61,.34,.47,.46,.56],[1.94,.58,.67,.27,.34]],steel);
  // Open two-hoop roll cage with an inset seat and visible helmet.
  body.box([-.43,.81,-.47],[.43,1.16,-.17],trim);
  body.box([-.37,.90,-.06],[.37,1.02,.19],trim);
  body.ico([0,1.28,-.20],[.23,.24,.22],acc);
  body.box([-.175,1.255,-.040],[.175,1.34,.027],glass);
  for (const side of [-1,1]) {
    const s = side, rearFoot=[s*.76,.83,-1.00], frontFoot=[s*.70,.81,.69];
    const rearTop=[s*.59,1.99,-.76],frontTop=[s*.58,1.87,.18];
    tube(rearFoot,rearTop,.059);tube(frontFoot,frontTop,.056);tube(rearTop,frontTop,.060);
    tube(rearTop,[s*.49,.83,-1.75],.051);tube(frontFoot,rearFoot,.063);
    tube([s*.75,.83,-.96],[s*.70,1.13,.42],.038,steel);
    body.hexa([[s*.73,.71,-1],[s*.76,.71,-1],[s*.70,.72,.50],[s*.67,.72,.50],
      [s*.73,.96,-1],[s*.76,.96,-1],[s*.70,.85,.50],[s*.67,.85,.50]],acc);
    for (const z of [-1.38,1.45]) {
      const hub=[s*1.19,.52,z], tower=[s*.48,1.12,z-.12];
      tube([s*.38,.48,z-.36],hub,.042,steel);
      tube([s*.38,.48,z+.36],hub,.042,steel);
      tube([s*.44,.77,z+.19],[s*1.13,.67,z],.038);
      tube(tower,hub,.047,steel);
      for (const t of [.14,.30,.46]) tube(lerp3(tower,hub,t),lerp3(tower,hub,t+.10),.081,[.92,.64,.18]);
    }
    tube([s*.45,.80,1.46],[s*.66,1.06,1.60],.05);
    lamp(s*.66,1.13,1.72,.132,.13,.16,1,light);
    tube([s*.57,.67,-1.43],[s*.70,.83,-1.94],.047);
    lamp(s*.7,.87,-1.96,.112,.074,.13,-1,red);
  }
  tube([-.59,1.99,-.76],[.59,1.99,-.76],.059);tube([-.58,1.87,.18],[.58,1.87,.18],.057);
  tube([-.50,1.92,-.75],[.59,1.87,.18],.033,steel);
  tube([-.61,.57,1.76],[.61,.57,1.76],.059,steel);
  body.box([-.28,.72,-1.98],[.28,.83,-1.42],trim);
  body.box([-.22,.55,-1.97],[.22,.67,-1.78],steel);
  // A full-size inclined spare sits on the rear carrier, with the rim facing the chase camera.
  const spare = [0,1.18,-1.68], axis=[0,.45,-.893], rise=[0,.893,.45];
  const at = (i, radius, depth) => {
    const a = i * TAU / 12;
    return add(add(add(spare,mul(axis,depth)),mul(rise,Math.cos(a)*radius)),[Math.sin(a)*radius,0,0]);
  };
  for(let i=0;i<12;i++) {
    body.quad(at(i,.54,-.18),at(i+1,.54,-.18),at(i+1,.54,.16),at(i,.54,.16),i%2?tire:trim);
    for(const depth of [-.18,.16]) {
      body.quad(at(i,.54,depth),at(i+1,.54,depth),at(i+1,.31,depth),at(i,.31,depth),tire);
      body.quad(at(i,.31,depth),at(i+1,.31,depth),at(i+1,.25,depth),at(i,.25,depth),rim.rim);
      body.tri(add(spare,mul(axis,depth)),at(i,.25,depth),at(i+1,.25,depth),i%2?rim.hub:steel);
    }
  }
  const r=.55,rearScale=1.045;
  return {r,rearScale,wheelHalfWidth:.25,wheels:[[1.21,r,1.45],[-1.21,r,1.45],[1.23,r*rearScale,-1.38],[-1.23,r*rearScale,-1.38]],
    decal:[1.012,1.34,.29],heads:[[.66,1.13,1.72],[-.66,1.13,1.72]],tails:[[.7,.87,-1.96],[-.7,.87,-1.96]],exhaust:[[0,.61,-1.99]]};
}

function kestrelBody(body, paint, acc, trim, glass, lamp, cabin) {
  // Longitudinal sections. Raising the outer sill around each axle leaves
  // real wheel openings; the centre tub continues underneath the cockpit.
  // Each row is z, half width, outer sill, fender crown and centre deck height.
  const sections = [
    [-2.48, .96, .47, .81, .85], [-2.22, 1.08, .35, .89, .92],
    [-2.05, 1.16, .40, .96, .94], [-1.93, 1.19, .71, 1.00, .95],
    [-1.74, 1.21, .91, 1.06, .96], [-1.49, 1.22, .98, 1.09, .96],
    [-1.24, 1.20, .91, 1.05, .96], [-1.05, 1.17, .71, .99, .96],
    [-.92, 1.14, .39, .94, .96], [-.56, 1.13, .34, .91, .96],
    [.55, 1.10, .34, .90, .96], [.99, 1.14, .39, .95, .93],
    [1.12, 1.16, .71, 1.00, .91], [1.31, 1.18, .91, 1.05, .89],
    [1.56, 1.19, .98, 1.08, .87], [1.81, 1.17, .91, 1.02, .83],
    [2.00, 1.12, .71, .94, .80], [2.13, 1.08, .40, .89, .77],
    [2.43, .99, .39, .86, .71], [2.60, .90, .43, .80, .65]
  ];
  const ring = ([z, width, sill, crown, deck]) => {
    const side = [[.74,.32],[.77,sill-.02],[width*.965,sill],[width,Math.max(sill+.045,crown-.13)],
      [width*.91,crown],[width*.64,(crown+deck)/2],[width*.47,deck]];
    return [...side.map(([x,y]) => [-x,y,z]), ...side.slice().reverse().map(([x,y]) => [x,y,z])];
  };
  const rings = sections.map(ring);
  for (let i = 0; i < rings.length-1; i++) {
    const a = rings[i], b = rings[i+1];
    for (let k = 0; k < a.length; k++) {
      const n = (k+1)%a.length;
      body.quad(a[k],a[n],b[n],b[k], k < 2 || k >= a.length-3 ? trim : paint);
    }
    // Two narrow racing stripes follow the deck instead of floating above
    // its changing curvature. The cockpit glazing interrupts the stripes.
    if (sections[i][0] >= .55 || sections[i+1][0] <= -2.05) {
      for (const s of [-1,1]) {
        const p = (row,x) => [s*x,row[4]+.006,row[0]];
        body.quad(p(sections[i],.06),p(sections[i],.17),p(sections[i+1],.17),p(sections[i+1],.06),acc);
      }
    }
  }
  for (const i of [0,rings.length-1]) {
    const row = rings[i], center = [0,.58,sections[i][0]];
    for (let k=0;k<row.length;k++) body.tri(center,row[k],row[(k+1)%row.length],paint);
  }

  // A short roof sits behind the centreline. The unbroken trailing window
  // falls almost a metre back to the cut-off tail of the fastback.
  cabin([[-.79,.966,-2.06],[.79,.966,-2.06],[.80,.966,.53],[-.80,.966,.53],
         [-.61,1.49,-1.13],[.61,1.49,-1.13],[.60,1.49,-.30],[-.60,1.49,-.30]], .54);
  for (const s of [-1,1]) {
    body.quad([s*.70,.970,-2.068],[s*.835,.955,-2.02],[s*.64,1.49,-1.13],[s*.555,1.49,-1.13],paint);
    // Chrome rocker between the axles.
    body.quad([s*1.095,.438,-.91],[s*1.096,.470,-.91],[s*1.065,.468,.99],[s*1.065,.435,.99],acc);
  }

  // Elliptical, slightly convex lamps, grille surround and tailpipes all
  // face along z. The trim ring and its inset face share their perimeter.
  const metal = [.56,.58,.58], headGlass = [.99,.94,.73], tailRed = [.82,.105,.065];
  const oval = (x,y,z,rx,ry,direction,face,edge) => {
    const point = (k,r,depth) => {
      const t = k*TAU/12;
      return [x+rx*r*Math.cos(t), y+ry*r*Math.sin(t), z+direction*depth];
    };
    const center = [x,y,z+direction*.018];
    for (let k=0;k<12;k++) {
      body.quad(point(k,1,-.035),point(k+1,1,-.035),point(k+1,1,0),point(k,1,0),edge);
      body.quad(point(k,1,0),point(k+1,1,0),point(k+1,.84,.002),point(k,.84,.002),edge);
      body.tri(point(k,.84,.002),point(k+1,.84,.002),center,face);
    }
  };
  oval(0,.548,2.625,.52,.102,1,trim,metal);
  for (const x of [-.25,0,.25]) body.box([x-.011,.486,2.64],[x+.011,.606,2.65],metal);
  body.box([-.91,.578,-2.505],[.91,.828,-2.484],trim);
  for (const s of [-1,1]) {
    oval(s*.724,.697,2.622,.147,.147,1,headGlass,metal);
    for (const x of [.58,.79]) oval(s*x,.713,-2.516,.083,.083,-1,tailRed,metal);
    oval(s*.60,.405,-2.53,.091,.059,-1,trim,metal);
  }
  const r = .45;
  return { r,rearScale:1,wheelHalfWidth:.19,
    wheels:[[1.015,r,1.56],[-1.015,r,1.56],[1.035,r,-1.49],[-1.035,r,-1.49]],
    heads:[[.724,.697,2.65],[-.724,.697,2.65]],tails:[[.79,.713,-2.54],[-.79,.713,-2.54]],
    exhaust:[[.60,.405,-2.55],[-.60,.405,-2.55]],decal:[1.497,-.715,.35] };
}

function typhoonBody(body, paint, acc, trim, glass, lamp) {
  const metal=surfaceColor([.30,.32,.36],'trim'), light=[.91,.97,1], red=[.96,.075,.075];
  // A central carbon floor connects the separate front fender pods without
  // filling the two deep channels on either side of the nose.
  coachwork(body,[[-2.66,.20,.29,1.29,1.30],[-1.78,.15,.25,1.38,1.37],[.77,.15,.23,1.31,1.28],
    [2.03,.15,.26,1.38,1.34],[2.69,.19,.25,1.16,1.23]],trim);
  coachwork(body,[[-2.49,.26,.64,.88,.8],[-1.34,.24,.83,.92,.82],[-.58,.24,.79,.8,.71],
    [.42,.23,.60,.60,.58],[1.16,.23,.55,.39,.44],[2.17,.24,.55,.33,.39],[2.55,.24,.35,.34,.42]],paint);
  for (const s of [-1,1]) {
    const x=s*1.035;
    coachwork(body,[[-2.54,.29,.66,.26,.31],[-2.14,.34,.85,.28,.35],[-2.05,.65,.91,.29,.36],
      [-1.82,.85,.98,.31,.38],[-1.53,.93,1.00,.32,.39],[-1.24,.83,.95,.31,.37],[-1.04,.57,.84,.29,.34],
      [-.85,.30,.71,.28,.27],[.24,.27,.55,.25,.25],[.80,.35,.67,.28,.31],[.97,.57,.82,.29,.34],
      [1.20,.82,.94,.30,.37],[1.48,.92,.99,.31,.39],[1.77,.84,.96,.31,.38],[2.01,.65,.86,.30,.36],
      [2.19,.40,.74,.29,.34],[2.49,.28,.48,.26,.31]],paint,x);
    // Shoulder blades and almost vertical headlamp stacks read at chase-camera distances.
    const stripe = [[1.48,.99],[1.77,.96],[2.01,.86],[2.19,.74],[2.49,.48]];
    for (let i=1;i<stripe.length;i++) {
      const [az,ay]=stripe[i-1], [bz,by]=stripe[i];
      body.quad([s*.84,ay+.006,az],[s*.925,ay+.006,az],[s*.925,by+.006,bz],[s*.84,by+.006,bz],acc);
    }
    lamp(x,.425,2.50,.20,.065,.12,1,light);
    lamp(x,.526,2.424,.168,.052,.10,1,light);
    lamp(s*1.03,.55,-2.552,.245,.060,.15,-1,red);
    body.box([s*.68-.023,.31,-2.65],[s*.68+.023,.57,-2.24],metal);
    // The tunnel beside the cockpit narrows to a dark side intake.
    const sideFace=q=>q.map(([fx,y,z])=>[s*fx,y,z]);
    body.quad(...sideFace([[.73,.36,-.85],[.72,.64,-.86],[.71,.57,-.29],[.72,.32,-.30]]),trim);
    body.quad(...sideFace([[1.28,.28,-.77],[1.28,.38,-.72],[1.26,.38,.57],[1.24,.29,.65]]),acc);
    body.box([s*.72-.040,.66,-2.40],[s*.72+.040,1.09,-2.15],trim);
    body.box([s*1.295-.032,1.00,-2.61],[s*1.295+.032,1.18,-2.18],acc);
    body.box([s*.43-.11,.45,-2.56],[s*.43+.11,.56,-2.34],metal);
  }
  // Five longitudinal ribs make a low continuous bubble windscreen, deliberately
  // narrower than the raised front wings.
  const canopy=[[-1.49,.76,.15,.89],[-1.12,.76,.45,1.18],[-.67,.753,.57,1.36],[-.42,.739,.58,1.375],[-.36,.735,.58,1.38],
    [.04,.69,.55,1.30],[.47,.60,.46,1.08],[.84,.55,.31,.79],[.99,.545,.14,.61]];
  const arc=(z,base,w,roof)=>[[-w,base,z],[-.76*w,base+.68*(roof-base),z],[-.32*w,roof,z],
    [.32*w,roof,z],[.76*w,base+.68*(roof-base),z],[w,base,z]];
  const rimGlass=surfaceColor([.085,.14,.20],'glass'), skyGlass=surfaceColor([.24,.33,.42],'glass');
  const glazing=[rimGlass,glass,skyGlass,skyGlass,glass,rimGlass];
  let last;
  for (const row of canopy) {
    const ring=arc(...row);
    if (last) for(let i=0;i<5;i++) {
      if ((i===2 && row[0]<-.35) || row[0]===-.36) body.quad(last[i],last[i+1],ring[i+1],ring[i],paint);
      else {
        body.triC(last[i],last[i+1],ring[i+1],glazing[i],glazing[i+1],glazing[i+1]);
        body.triC(last[i],ring[i+1],ring[i],glazing[i],glazing[i+1],glazing[i]);
      }
    }
    last=ring;
  }
  // Tall centreline fin grows from the engine cover, with a long sloping leading edge.
  const fin=[[-2.42,.64],[-2.42,1.23],[-1.24,1.35],[-.72,1.40],[-1.08,.82]];
  const side=(s,i)=>[s*.043,fin[i][1],fin[i][0]];
  for (const s of [-1,1]) for(let i=1;i<fin.length-1;i++) body.tri(side(s,0),side(s,i),side(s,i+1),paint);
  for(let i=0;i<fin.length;i++) {const j=(i+1)%fin.length;body.quad(side(-1,i),side(1,i),side(1,j),side(-1,j),acc);}
  coachwork(body,[[-2.65,1.085,1.14,1.29,1.29],[-2.42,1.056,1.105,1.29,1.29],[-2.19,1.075,1.11,1.25,1.25]],trim);
  const r=.435;
  return {r,rearScale:1,wheelHalfWidth:.213,wheels:[[1.21,r,1.48],[-1.21,r,1.48],[1.21,r,-1.53],[-1.21,r,-1.53]],
    decal:[.553,1.67,.37],heads:[[1.035,.425,2.50],[-1.035,.425,2.50]],
    tails:[[1.03,.55,-2.552],[-1.03,.55,-2.552]],exhaust:[[.43,.505,-2.58],[-.43,.505,-2.58]]};
}

function sidewinderBody(body, paint, acc, trim, glass, lamp, cabin) {
  const rail = surfaceColor([.24,.26,.27],'trim'), floor = surfaceColor([.13,.15,.16],'trim');
  const red=[1,.12,.09], light=[1,.93,.74];
  // The exposed bed floor is below the cab sill. Its two upright rails,
  // wheel tubs and separate tailgate leave a real well, even from chase view.
  coachwork(body,[[-2.59,.22,.48,.91,.91],[-1.89,.18,.48,.89,.89],[-.68,.16,.48,.86,.88],
    [-.54,.16,.76,.88,.90],[1.06,.18,.84,.82,.87],[2.11,.22,.78,.76,.86],[2.52,.24,.68,.79,.83]],paint);
  body.box([-.88,.476,-2.47],[.88,.503,-.64],floor);
  for(const x of [-.68,-.45,-.22,0,.22,.45,.68]) body.box([x-.023,.502,-2.42],[x+.023,.53,-.70],rail);
  const sides=[[-2.59,.28,1.025,.13,.105],[-2.24,.24,1.025,.14,.105],[-2.10,.65,1.025,.145,.105],
    [-1.91,.84,1.025,.16,.115],[-1.64,.94,1.045,.17,.12],[-1.38,.84,1.025,.16,.115],[-1.18,.62,1.02,.15,.105],
    [-1.07,.24,1.015,.15,.105],[-.61,.22,1.01,.12,.10],[.88,.21,.95,.12,.13],
    [1.03,.58,.96,.14,.13],[1.24,.81,.985,.17,.15],[1.48,.91,1.015,.18,.16],
    [1.73,.83,.98,.17,.15],[1.97,.59,.91,.15,.13],[2.09,.23,.85,.14,.13],[2.52,.24,.76,.105,.095]];
  for(const s of [-1,1]) {
    coachwork(body,sides,paint,s*1.035);
    coachwork(body,[[-2.13,.50,.53,.11,.11],[-1.94,.50,.78,.12,.10],[-1.73,.50,.85,.13,.13],
      [-1.47,.50,.85,.13,.13],[-1.27,.50,.77,.12,.1],[-1.13,.50,.53,.11,.11]],floor,s*.80);
    body.box([s*1.035-.11,1.02,-2.47],[s*1.035+.11,1.048,-.63],rail);
    body.quad([s*1.156,.35,-1.035],[s*1.156,.47,-.98],[s*1.156,.47,.86],[s*1.156,.34,.94],acc);
    body.box([s*.99-.07,1.09,.54],[s*.99+.07,1.16,.70],trim);
    body.box([s*1.10-.12,1.11,.51],[s*1.10+.12,1.22,.67],paint);
    lamp(s*.92,.65,2.535,.19,.091,.1,1,light);
    lamp(s*1.025,.65,-2.60,.091,.255,.1,-1,red);
  }
  body.box([-.94,.47,-2.585],[.94,1.005,-2.45],paint);
  body.box([-.85,.54,-2.603],[.85,.597,-2.583],acc);
  body.box([-.19,.87,-2.607],[.19,.924,-2.583],trim);
  body.box([-.88,.30,-2.629],[.88,.41,-2.52],rail);
  body.box([-.91,.50,-.71],[.91,1.02,-.56],paint);
  cabin([[-.94,.93,-.60],[.94,.93,-.60],[.91,.93,.99],[-.91,.93,.99],
    [-.79,1.65,-.51],[.79,1.65,-.51],[.73,1.65,.38],[-.73,1.65,.38]],0);
  body.box([-.91,.74,-.58],[.91,.94,1.00],paint);
  body.hexa([[-.89,.79,.98],[.89,.79,.98],[.91,.65,2.51],[-.91,.65,2.51],
    [-.89,.947,.98],[.89,.947,.98],[.91,.766,2.51],[-.91,.766,2.51]],paint);
  for(const s of [-1,1]) body.quad([s*.34,.951,1.00],[s*.45,.951,1.00],[s*.45,.773,2.49],[s*.34,.773,2.49],acc);
  body.box([-.68,.43,2.504],[.68,.67,2.534],trim);
  for(const y of [.47,.55,.63]) body.box([-.65,y,2.527],[.65,y+.014,2.546],rail);
  body.box([-1.13,.185,2.39],[1.13,.255,2.605],trim);
  for(const x of [-.63,.63]) body.box([x-.12,.237,-2.66],[x+.12,.29,-2.48],rail);
  const r=.439;
  return {r,rearScale:1,wheelHalfWidth:.208,wheels:[[1.04,r,1.48],[-1.04,r,1.48],[1.055,r,-1.64],[-1.055,r,-1.64]],
    decal:[1.655,-.055,.386],heads:[[.92,.65,2.54],[-.92,.65,2.54]],tails:[[1.025,.65,-2.61],[-1.025,.65,-2.61]],
    exhaust:[[.63,.26,-2.67],[-.63,.26,-2.67]]};
}

function pulsarBody(body,paint,acc,trim,glass,lamp,cabin) {
  const alloy=surfaceColor([.38,.40,.42],'trim'), grille=surfaceColor([.11,.135,.15],'trim');
  const light=[1,.93,.72], red=[.97,.11,.085];
  // Compact forward-set passenger cell, large rear intercooler and shallow front overhang.
  coachwork(body,[[-2.1,.32,.85,.88,.83],[-1.74,.23,1.15,.90,.85],[-.79,.22,1.20,.84,.77],
    [-.40,.23,.96,.83,.85],[.84,.23,.89,.82,.82],[1.38,.27,.78,.78,.75],[1.95,.31,.60,.68,.70]],paint);
  body.box([-.82,.99,-1.86],[.82,1.15,-.79],trim);
  for (const z of [-1.76,-1.56,-1.36,-1.16,-.96]) {
    body.hexa([[-.78,1.13,z],[.78,1.13,z],[.78,1.13,z+.11],[-.78,1.13,z+.11],
      [-.78,1.17,z],[.78,1.17,z],[.78,1.226,z+.11],[-.78,1.226,z+.11]],grille);
  }
  const arch=[[-2.08,.29,.86,.225,.15],[-1.89,.31,1.05,.25,.19],[-1.78,.64,1.11,.26,.20],
    [-1.56,.89,1.12,.27,.20],[-1.34,.97,1.12,.28,.21],[-1.11,.89,1.12,.27,.20],[-.90,.68,1.11,.26,.19],
    [-.78,.31,1.0,.24,.17],[-.47,.24,.91,.18,.12],[.47,.23,.84,.18,.12],[.72,.27,.91,.20,.15],
    [.83,.57,.98,.22,.18],[1.02,.84,1.02,.24,.18],[1.23,.915,1.035,.25,.19],
    [1.43,.855,1.02,.24,.18],[1.65,.62,.95,.22,.17],[1.77,.36,.87,.21,.15],[1.98,.30,.72,.19,.13]];
  for(const s of [-1,1]) {
    coachwork(body,arch,paint,s*1.02);
    // Twin ducts in the flanks feed the rear-mounted engine.
    for(const z of [-.62,-.43]) {
      body.quad([s*1.235,.59,z],[s*1.222,.87,z],[s*1.209,.88,z+.10],[s*1.228,.61,z+.086],grille);
    }
    body.quad([s*1.206,.27,-.49],[s*1.206,.39,-.43],[s*1.205,.39,.50],[s*1.205,.27,.56],acc);
    chassisTube(body,[s*.60,.92,-1.89],[s*.88,1.49,-1.82],.045,alloy);
    body.box([s*1.26-.03,1.42,-2.12],[s*1.26+.03,1.59,-1.62],acc);
    lamp(s*.92,.68,1.989,.206,.098,.10,1,light);
    lamp(s*.97,.73,-2.113,.19,.078,.12,-1,red);
    body.box([s*.23-.112,.44,-2.152],[s*.23+.112,.54,-2.02],alloy);
  }
  cabin([[-.85,1.075,-.73],[.85,1.075,-.73],[.85,.866,1.16],[-.85,.866,1.16],
    [-.695,1.59,-.56],[.695,1.59,-.56],[.64,1.59,.57],[-.64,1.59,.57]],.52);
  // Forward-facing roof intake discharges through the louvred engine cover.
  coachwork(body,[[-.64,1.591,1.66,.37,.24],[-.28,1.591,1.76,.365,.30],
    [.22,1.591,1.76,.34,.31],[.34,1.591,1.735,.34,.32]],paint);
  body.box([-.275,1.607,.337],[.275,1.701,.35],grille);
  coachwork(body,[[-2.155,1.51,1.55,1.26,1.26],[-1.97,1.472,1.514,1.26,1.26],[-1.64,1.48,1.516,1.21,1.22]],trim);
  body.box([-.67,.38,1.946],[.67,.55,1.978],grille);
  body.box([-1.18,.22,1.82],[1.18,.30,2.065],trim);
  body.box([-.85,.66,-2.108],[.85,.84,-2.09],grille);
  const r=.44,rearScale=1.046;
  return {r,rearScale,wheelHalfWidth:.228,wheels:[[1.102,r,1.23],[-1.102,r,1.23],[1.12,r*rearScale,-1.34],[-1.12,r*rearScale,-1.34]],
    decal:[1.766,-.035,.239],heads:[[.92,.68,2.00],[-.92,.68,2.00]],tails:[[.97,.73,-2.12],[-.97,.73,-2.12]],
    exhaust:[[.23,.49,-2.165],[-.23,.49,-2.165]]};
}

function nightjarBody(body, paint, acc, trim, glass, lamp, cabin) {
  // The central teardrop and the four wheel fairings have rounded octagonal
  // shoulders. Station order is z, half-width, floor and crown height.
  function fairing(stations, centerX, color, flat = .38) {
    let last;
    for (const [z,w,lo,hi] of stations) {
      const h = hi-lo;
      const section = [[-.77,0],[-1,.19],[-.98,.65],[-.74,.91],[-flat,1],
        [flat,1],[.74,.91],[.98,.65],[1,.19],[.77,0]];
      const row = section.map(([x,y]) => [centerX+x*w,lo+y*h,z]);
      if (last) {
        for (let i=0; i<row.length; i++) {
          const j=(i+1)%row.length;
          body.quad(last[i],last[j],row[j],row[i],color);
        }
      } else {
        const c=[centerX, lo+.45*h, z];
        for (let i=0; i<row.length; i++) body.tri(c,row[(i+1)%row.length],row[i],color);
      }
      last = row;
    }
    const s=stations[stations.length-1], cap=[centerX,(s[2]+s[3])*.5,s[0]];
    for (let i=0; i<last.length; i++) body.tri(cap,last[i],last[(i+1)%last.length],color);
  }

  // Pinch the nose between the front wheel nacelles. At the opposite end
  // the centre body tapers past both rear spats to a narrow exhaust nozzle.
  fairing([[-2.96,.115,.335,.482],[-2.72,.34,.23,.56],[-2.27,.59,.195,.73],
    [-1.74,.79,.18,.866],[-1.50,.91,.178,.925],[-.73,.94,.178,.925],
    [-.28,.96,.17,.868],[.41,.94,.17,.818],[1.05,.84,.19,.776],
    [1.61,.73,.22,.700],[2.15,.64,.25,.607],[2.48,.51,.31,.54],
    [2.67,.31,.369,.482],[2.72,.16,.39,.445]],0,paint,.45);
  for (const s of [-1,1]) {
    // Rear wheels sit behind solid, detachable skirts. Only the lowest strip
    // of each tyre projects below the skirt, as on a land-speed streamliner.
    fairing([[-2.56,.115,.36,.55],[-2.42,.23,.25,.67],[-2.16,.32,.175,.80],
      [-1.84,.38,.15,.914],[-1.43,.405,.143,.971],[-1.09,.40,.15,.95],
      [-.82,.357,.17,.88],[-.61,.301,.21,.784],[-.34,.228,.28,.67],
      [-.07,.135,.39,.566]],s*1.005,paint);
    // At the nose the fenders arch over exposed, steerable wheels.
    fairing([[.05,.16,.32,.57],[.47,.27,.24,.735],[.83,.318,.26,.87],
      [1.00,.325,.44,.937],[1.12,.349,.665,1.005],[1.30,.357,.822,1.045],
      [1.50,.362,.888,1.057],[1.70,.350,.818,1.012],[1.87,.334,.69,.955],
      [2.03,.306,.43,.875],[2.16,.282,.278,.802],[2.38,.239,.30,.697],
      [2.53,.183,.332,.60],[2.61,.145,.369,.53]],s*1.025,paint);
    // The narrow waist between the fairings shows the lower body in shadow.
    coachwork(body,[[-.93,.245,.52,.19,.15],[.08,.235,.55,.18,.14],[.88,.25,.57,.16,.115]],trim,s*.93);
    // A painted flash is laid onto the broad face of the removable wheel cover.
    // Each section follows the skirt's actual plane rather than crossing the tyre.
    const trimStations=[[-2.16,.32,.175,.80],[-1.84,.38,.15,.914],[-1.43,.405,.143,.971],
      [-1.09,.40,.15,.95],[-.82,.357,.17,.88],[-.61,.301,.21,.784]];
    for (let i=0; i<trimStations.length-1; i++) {
      const flash=(row,t)=>{
        const [z,w,lo,hi]=row;
        // On the flat side wall x falls from 1.00 at 19% to .98 at 65%.
        const width=w*(1-.02*(t-.19)/.46);
        return [s*(1.009+width),lo+(hi-lo)*t,z];
      };
      const t0=i===0?.51:.41, t1=i===trimStations.length-2?.51:.41;
      body.quad(flash(trimStations[i],t0),flash(trimStations[i],.53),
        flash(trimStations[i+1],.53),flash(trimStations[i+1],t1),acc);
    }
    lamp(s*1.025,.474,2.627,.124,.052,.076,1,[1,.90,.66]);
    lamp(s*1.005,.461,-2.574,.099,.049,.082,-1,[.93,.115,.075]);
  }

  // A faceted glass blister rises directly out of the centre deck. Narrow
  // painted ribs follow two cross-sections, leaving a single wraparound pane.
  const bubble=[[-.72,.19,.89,.954],[-.59,.356,.873,1.10],[-.32,.456,.849,1.256],
    [-.10,.47,.831,1.327],[.20,.463,.795,1.341],[.43,.431,.786,1.29],
    [.68,.38,.769,1.186],[.916,.303,.765,1.022],[1.106,.174,.762,.832]];
  fairing(bubble,0,glass,.24);
  for (const [a,b] of [[2,3],[5,6]]) {
    const r=bubble[a], n=bubble[b];
    const rib = at => r.map((v,i) => v+(n[i]-v)*at+(i===1?.007:i===3?.007:0));
    fairing([rib(.40),rib(.59)],0,paint,.24);
  }

  // At speed the rear view reads as an unwinged boat-tail. This low dorsal
  // spine tapers to the exhaust instead of finishing in a separate rear wing.
  coachwork(body,[[-2.94,.399,.487,.078,.039],[-2.69,.505,.678,.142,.049],
    [-2.32,.673,.895,.184,.061],[-1.99,.786,1.033,.219,.079],
    [-1.742,.850,1.073,.211,.071],[-1.53,.90,.951,.141,.064]],paint);
  const keel=[[-2.923,.494,.034],[-2.69,.686,.043],[-2.32,.903,.055],
    [-1.99,1.041,.068],[-1.742,1.081,.061],[-1.55,.969,.054]];
  for (let i=0;i<keel.length-1;i++) {
    const p=(row,sign)=>[sign*row[2],row[1],row[0]];
    body.quad(p(keel[i],-1),p(keel[i],1),p(keel[i+1],1),p(keel[i+1],-1),acc);
  }
  const nozzle=(k,rx,ry,z)=>[rx*Math.cos(k*TAU/10),.409+ry*Math.sin(k*TAU/10),z];
  for(let k=0;k<10;k++) {
    body.quad(nozzle(k,.102,.063,-2.948),nozzle(k+1,.102,.063,-2.948),
      nozzle(k+1,.116,.069,-3.005),nozzle(k,.116,.069,-3.005),trim);
    body.quad(nozzle(k,.116,.069,-3.005),nozzle(k+1,.116,.069,-3.005),
      nozzle(k+1,.082,.046,-3.000),nozzle(k,.082,.046,-3.000),[.37,.39,.40]);
    body.tri([0,.409,-2.995],nozzle(k,.082,.046,-3.000),nozzle(k+1,.082,.046,-3.000),trim);
  }
  const r=.418;
  return {r,rearScale:1,wheelHalfWidth:.176,
    wheels:[[1.086,r,1.50],[-1.086,r,1.50],[1.036,r,-1.36],[-1.036,r,-1.36]],
    heads:[[1.025,.474,2.645],[-1.025,.474,2.645]],tails:[[1.005,.461,-2.59],[-1.005,.461,-2.59]],
    exhaust:[[0,.409,-3.018]],decal:[.933,-1.116,.326]};
}

function sovereignBody(body, paint, acc, trim, glass, lamp) {
  const bronze = surfaceColor([.78,.51,.20],'trim'), alloy = surfaceColor([.39,.43,.49],'trim');
  const shadow = surfaceColor([.051,.067,.082],'trim'), bright = [.93,.98,1], red = [1,.12,.075];
  // Open front suspension and a long, pointed nose frame the single-seat tub.
  coachwork(body,[[-2.38,.23,.38,.72,.72],[-1.33,.165,.31,1.10,1.14],[-.36,.16,.28,1.21,1.20],
    [.55,.16,.28,.94,.95],[1.00,.19,.31,.41,.39],[2.41,.235,.32,.19,.22]],trim);
  coachwork(body,[[-2.27,.33,.65,.45,.35],[-1.73,.27,.89,.64,.54],[-1.02,.26,.91,.67,.60],
    [-.39,.25,.87,.67,.54],[.5,.25,.73,.58,.47],[1.05,.24,.646,.36,.32],
    [1.94,.26,.646,.29,.26],[2.38,.30,.508,.25,.26],[2.71,.33,.392,.16,.17]],paint);

  // Build a swept airfoil from spanwise stations. Each station gives the
  // leading edge, trailing edge and height, so the blade can rise at its tips.
  function wing(stations, color, tipColor) {
    let previous;
    for (const [x,leading,trailing,y] of stations) {
      const chord=leading-trailing;
      const ring=[[x,y,trailing],[x,y-.041,trailing+.36*chord],[x,y-.033,leading],[x,y+.011,leading],
        [x,y+.048,trailing+.32*chord],[x,y+.025,trailing]];
      if (previous) for (let j=0;j<ring.length;j++) {
        const next=(j+1)%ring.length;
        body.quad(previous[j],previous[next],ring[next],ring[j],j===5?tipColor:color);
      }
      if (!previous || x===stations[stations.length-1][0]) {
        const mid=[x,y,trailing+.50*chord];
        for(let j=0;j<ring.length;j++) body.tri(ring[j],ring[(j+1)%ring.length],mid,tipColor);
      }
      previous=ring;
    }
  }
  wing([[-1.43,2.28,1.80,.34],[-1.19,2.43,1.91,.245],[-.55,2.68,2.20,.205],
    [0,2.78,2.33,.205],[.55,2.68,2.20,.205],[1.19,2.43,1.91,.245],[1.43,2.28,1.80,.34]],trim,bronze);
  // The rear wing folds downward between two upturned outer panels.
  wing([[-1.43,-1.93,-2.49,1.27],[-1.12,-1.91,-2.53,1.22],[-.70,-1.99,-2.55,1.05],
    [0,-2.04,-2.60,1.05],[.70,-1.99,-2.55,1.05],[1.12,-1.91,-2.53,1.22],[1.43,-1.93,-2.49,1.27]],paint,bronze);

  for (const s of [-1,1]) {
    // Each pod stops just ahead of the rear wheel. Its forward face surrounds
    // a large recessed radiator mouth visible beside the narrow cockpit.
    coachwork(body,[[-1.62,.33,.50,.20,.14],[-1.21,.30,.67,.23,.19],[-.76,.27,.82,.30,.255],
      [-.37,.24,.88,.32,.285],[.26,.23,.81,.32,.265],[.54,.27,.67,.27,.255]],paint,s*.88);
    const Q=(x,y,z)=>[s*x,y,z];
    body.quad(Q(.663,.345,.545),Q(1.106,.345,.545),Q(1.082,.618,.545),Q(.679,.618,.545),shadow);
    for (const y of [.408,.476,.544]) body.quad(Q(.687,y,.547),Q(1.078,y,.547),Q(1.071,y+.014,.553),Q(.687,y+.014,.553),alloy);
    body.quad(Q(1.19,.28,-.66),Q(1.207,.38,-.48),Q(1.201,.38,.19),Q(1.205,.28,.23),acc);
    // A light bridge doubles as the outer end fence of the front wing.
    coachwork(body,[[1.84,.28,.51,.04,.037],[2.12,.269,.487,.045,.039],[2.32,.246,.423,.04,.037]],paint,s*1.36);
    lamp(s*1.36,.371,2.34,.044,.033,.076,1,bright);
    for (const z of [1.07,1.81]) {
      chassisTube(body,Q(.36,.32,z),Q(1.16,.39,1.45),.039,alloy);
      chassisTube(body,Q(.345,.56,z),Q(1.16,.51,1.45),.033,trim);
    }
    for (const z of [-1.18,-1.91]) chassisTube(body,Q(.56,.44,z),Q(1.14,.46,-1.55),.048,trim);
    chassisTube(body,Q(.48,.65,-1.82),Q(.78,1.055,-2.24),.047,trim);
    lamp(s*.49,.545,-2.291,.18,.040,.13,-1,red);
    body.box([s*.24-.108,.351,-2.397],[s*.24+.108,.464,-2.19],alloy);
    body.box([s*.24-.072,.375,-2.402],[s*.24+.072,.439,-2.393],shadow);
  }

  const canopy=[[-1.08,.16,.89,.971],[-.86,.35,.86,1.22],[-.61,.425,.846,1.37],
    [-.28,.441,.827,1.41],[.19,.392,.751,1.32],[.56,.31,.708,1.07],[.89,.14,.669,.739]];
  const blueGlass=surfaceColor([.25,.35,.43],'glass');
  let last;
  for (const [z,w,lo,hi] of canopy) {
    const h=hi-lo, row=[[-w,lo,z],[-w*.74,lo+h*.69,z],[-w*.29,hi,z],
      [w*.29,hi,z],[w*.74,lo+h*.69,z],[w,lo,z]];
    if (last) for (let k=0;k<row.length-1;k++) {
      const material=k===2?blueGlass:glass;
      body.quad(last[k],last[k+1],row[k+1],row[k],z<=-.86?paint:material);
    }
    last=row;
  }
  // Three hollow ram-air scoops form a crown behind the cockpit. The middle
  // duct sits higher and longer; their bronze lips read clearly from the rear.
  for (const x of [-.35,0,.35]) {
    const rise=x===0?.20:0, back=x===0?-2.06:-1.89, front=x===0?-1.02:-1.12;
    coachwork(body,[[back,.73,.82,.10,.057],[-1.64,.79,1.10+rise,.139,.09],
      [front,.853,1.27+rise,.13,.101]],paint,x);
    const low=1.000+rise, high=1.226+rise, z=front+.004;
    body.quad([x-.106,low-.022,z],[x+.106,low-.022,z],[x+.091,high+.018,z],[x-.091,high+.018,z],bronze);
    body.quad([x-.087,low,z+.003],[x+.087,low,z+.003],[x+.076,high,z+.003],[x-.076,high,z+.003],shadow);
  }
  const r=.431, rearScale=1.065;
  return {r,rearScale,wheelHalfWidth:.223,
    wheels:[[1.18,r,1.45],[-1.18,r,1.45],[1.16,r*rearScale,-1.55],[-1.16,r*rearScale,-1.55]],
    heads:[[1.36,.371,2.351],[-1.36,.371,2.351]],tails:[[.49,.545,-2.308],[-.49,.545,-2.308]],
    exhaust:[[.24,.409,-2.414],[-.24,.409,-2.414]],decal:[.650,1.51,.242]};
}

// All face dimensions are fractions of the selected car's tyre radius and width.
// Each face is built on both sides so a steered wheel still has a complete rim.
function collectionWheelFace(wheel, finish, k, sides, point, rubber) {
  const step=TAU/sides, a=k*step, b=a+step;
  const ring=(outer, lip, inner, well, color) =>
    wheel.quad(point(a,outer,lip),point(b,outer,lip),point(b,inner,well),point(a,inner,well),color);
  const cap=(radius,edge,center,color) => wheel.tri(point(0,0,center),point(a,radius,edge),point(b,radius,edge),color);
  const {id,rim,hub}=finish;
  if (id==='wheel-whitewall') {
    ring(.91,1,.855,1.02,rubber);ring(.855,1.02,.615,1.016,rim);
    ring(.615,1.016,.55,.962,rubber);ring(.55,.962,.417,.995,hub);
    ring(.417,.995,.305,1.12,[.68,.71,.72]);cap(.305,1.12,1.20,hub);
  } else if (id==='wheel-turbofan') {
    ring(.91,1,.725,1,rubber);ring(.725,1,.66,1.027,rim);
    ring(.66,1.027,.22,.82,hub);
    // Deep, swept vanes bridge the center cap to the outer lip, leaving windways between them.
    wheel.quad(point(a,.65,1.02),point(a+.65*step,.65,1.01),
      point(b+.70*step,.23,1.07),point(b+.48*step,.23,1.09),rim);
    ring(.23,1.09,.15,1.12,hub);cap(.15,1.12,1.14,rim);
  } else if (id==='wheel-mesh-gold') {
    ring(.91,1,.71,1,rubber);ring(.71,1,.65,1.04,rim);
    ring(.65,1.04,.58,.85,hub);cap(.58,.85,.85,rubber);
    // Crossing thin spokes form open diamond-shaped pockets over the recessed hub.
    for (const s of [-1,1]) {
      const at=a+s*.96*step, depth=s>0?1.045:1.006;
      wheel.quad(point(a-.10*step,.19,1.055),point(a+.10*step,.19,1.055),
        point(at+.10*step,.653,depth),point(at-.10*step,.653,depth),rim);
    }
    ring(.19,1.055,.13,1.105,rim);cap(.13,1.105,1.115,hub);
  } else {
    // A closed, dished aero cover with a single contrasting center lock.
    ring(.91,1,.75,1,rubber);ring(.75,1,.705,1.07,hub);
    ring(.705,1.07,.30,1.24,rim);ring(.30,1.24,.13,1.23,rim);
    ring(.13,1.23,.095,1.27,rubber);cap(.095,1.27,1.29,hub);
    if (k===0) wheel.tri(point(a,.63,1.117),point(a+.43*step,.60,1.124),point(a,.43,1.189),hub);
  }
}

function buildCarModel(style, finish, accentHex, wheelIdx = 0, stickerIdx = 0) {
  const paint = hex3(typeof finish === 'string' ? finish : finish.front), acc = hex3(accentHex);
  const body = finish.rear ? new GradientPaintBody(paint, hex3(finish.rear)) : new MeshBuilder();
  const wheel = new MeshBuilder();
  const dark = [0.10, 0.11, 0.13], glass = [0.14, 0.2, 0.29], light = [1.0, 0.96, 0.72], red = [0.9, 0.1, 0.1];
  glass.surface = 'glass'; dark.surface = 'trim';
  let wheels, r = 0.46, rearScale = 1, fit = null;
  // Keep the original canopy, roof and window outlines. The gasket, pillars and
  // panes tile each side of the same shell, so the glass can't flicker at distance.
  function cabin(v, divider) {
    body.quad(v[0], v[1], v[2], v[3], glass);
    body.quad(v[4], v[5], v[6], v[7], paint);
    const gasket = [0.10, 0.12, 0.145], low = [0.125, 0.16, 0.20], high = [0.215, 0.265, 0.31];
    gasket.surface = 'trim'; low.surface = high.surface = 'glass';
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      const at = (u, h) => lerp3(lerp3(v[k], v[n], u), lerp3(v[k + 4], v[n + 4], u), h);
      function panel(left, right, bottom, top, pane) {
        const a = at(left, bottom), b = at(right, bottom), c = at(right, top), d = at(left, top);
        if (pane) {
          body.triC(a, b, c, low, low, high);
          body.triC(a, c, d, low, high, high);
        } else body.quad(a, b, c, d, gasket);
      }
      panel(0, 1, 0, 0.055, false); panel(0, 1, 0.94, 1, false);
      panel(0, 0.025, 0.055, 0.94, false); panel(0.975, 1, 0.055, 0.94, false);
      if (divider && (k === 1 || k === 3)) {
        const u = k === 1 ? divider : 1 - divider;
        panel(0.025, u - 0.018, 0.055, 0.94, true);
        panel(u - 0.018, u + 0.018, 0.055, 0.94, false);
        panel(u + 0.018, 0.975, 0.055, 0.94, true);
      } else panel(0.025, 0.975, 0.055, 0.94, true);
    }
  }
  // Fit a bevelled lens inside the original lamp housing. The outside dimensions
  // stay fixed, including the depth of the rear face underneath the glow sprite.
  function fittedLamp(x, y, face, width, height, depth, direction, color) {
    const rear = face - direction * depth;
    const pad = face - direction * 0.009;
    body.box([x - width, y - height, Math.min(rear, pad)], [x + width, y + height, Math.max(rear, pad)], dark);
    const w = width - 0.021, h = height - 0.014, corner = Math.min(h * 0.4, 0.026);
    const edge = [[-w + corner,-h],[w - corner,-h],[w,-h + corner],[w,h - corner],
                  [w - corner,h],[-w + corner,h],[-w,h - corner],[-w,-h + corner]];
    const center = [x, y, face], mid = mul(color, 0.91), low = mul(color, 0.78);
    for (let j = 0; j < edge.length; j++) {
      const a = edge[j], b = edge[(j + 1) % edge.length];
      body.triC(center, [x + a[0], y + a[1], face], [x + b[0], y + b[1], face],
                mid, a[1] > 0 ? color : low, b[1] > 0 ? color : low);
    }
  }
  const roundel = (y, z, rr) => {
    for (let k = 0; k < 8; k++) {
      const a0 = k / 8 * TAU, a1 = (k + 1) / 8 * TAU;
      body.tri([0, y, z], [Math.cos(a0) * rr, y, z + Math.sin(a0) * rr], [Math.cos(a1) * rr, y, z + Math.sin(a1) * rr], [0.97, 0.97, 0.97]);
    }
    body.box([-0.2, y, z + 0.16], [0.2, y + 0.015, z + 0.24], dark);
    body.obox([0.02, y + 0.007, z - 0.08], [0.83, 0, -0.55], UP, [0.55, 0, 0.83], 0.05, 0.008, 0.26, dark);
  };
  if (style >= 4 && style < CAR_STYLES.length) {
    if (style === 4) fit = mantisBody(body, paint, acc, dark, glass, fittedLamp, WHEELS[wheelIdx] || WHEELS[0]);
    if (style === 5) fit = kestrelBody(body, paint, acc, dark, glass, fittedLamp, cabin);
    if (style === 6) fit = typhoonBody(body, paint, acc, dark, glass, fittedLamp);
    if (style === 7) fit = sidewinderBody(body, paint, acc, dark, glass, fittedLamp, cabin);
    if (style === 8) fit = pulsarBody(body, paint, acc, dark, glass, fittedLamp, cabin);
    if (style === 9) fit = nightjarBody(body, paint, acc, dark, glass, fittedLamp, cabin);
    if (style === 10) fit = sovereignBody(body, paint, acc, dark, glass, fittedLamp);
    ({ wheels, r, rearScale } = fit);
  } else if (style === 1) {   // BRICK: boxy rally hatch
    r = 0.5;
    body.hexa([[-1.05, 0.32, -2.0], [1.05, 0.32, -2.0], [1.05, 0.32, 2.0], [-1.05, 0.32, 2.0],
               [-1.05, 1.0, -2.0], [1.05, 1.0, -2.0], [1.05, 0.95, 2.0], [-1.05, 0.95, 2.0]], paint);
    body.box([-1.1, 0.28, -1.95], [1.1, 0.5, 1.95], dark);
    cabin([[-0.95, 0.98, -1.8], [0.95, 0.98, -1.8], [0.95, 0.95, 0.7], [-0.95, 0.95, 0.7],
               [-0.85, 1.75, -1.7], [0.85, 1.75, -1.7], [0.85, 1.75, 0.15], [-0.85, 1.75, 0.15]], 0.49);
    for (const side of [-1, 1]) {
      const x = side * 0.816;
      body.box([x - 0.044, 1.2, -1.75], [x + 0.044, 1.75, -1.4], paint);
      const outlet = side * 0.48;
      body.box([outlet - 0.10, 0.365, -2.048], [outlet + 0.10, 0.47, -1.99], dark);
    }
    body.box([-0.86, 1.68, -1.75], [0.86, 1.75, -1.4], paint);
    body.box([-1.06, 0.6, -1.2], [1.06, 0.78, 1.2], acc);
    body.box([-0.9, 1.75, -1.4], [0.9, 1.8, 0.0], dark);
    for (let k = 0; k < 4; k++) body.box([-0.75 + k * 0.42, 1.8, -0.05], [-0.5 + k * 0.42, 2.0, 0.1], light);
    body.box([-1.0, 1.7, -2.05], [1.0, 1.82, -1.7], acc);
    for (const sign of [-1, 1]) fittedLamp(sign * 0.75, 0.72, 2.08, 0.20, 0.10, 0.10, 1, light);
    for (const sign of [-1, 1]) fittedLamp(sign * 0.79, 0.75, -2.08, 0.19, 0.10, 0.10, -1, red);
    body.box([-1.08, 0.3, 2.0], [1.08, 0.55, 2.2], dark);
    wheels = [[1.08, r, 1.3], [-1.08, r, 1.3], [1.08, r, -1.3], [-1.08, r, -1.3]];
  } else if (style === 2) {   // DART: open-wheel racer
    r = 0.42; rearScale = 1.18;
    body.hexa([[-0.42, 0.3, 0.2], [0.42, 0.3, 0.2], [0.18, 0.3, 2.4], [-0.18, 0.3, 2.4],
               [-0.42, 0.75, 0.2], [0.42, 0.75, 0.2], [0.12, 0.48, 2.4], [-0.12, 0.48, 2.4]], paint);
    body.hexa([[-0.7, 0.28, -2.0], [0.7, 0.28, -2.0], [0.7, 0.28, 0.4], [-0.7, 0.28, 0.4],
               [-0.5, 0.85, -2.0], [0.5, 0.85, -2.0], [0.55, 0.8, 0.4], [-0.55, 0.8, 0.4]], paint);
    body.box([-1.0, 0.3, -1.2], [-0.6, 0.6, 0.2], acc); body.box([0.6, 0.3, -1.2], [1.0, 0.6, 0.2], acc);
    body.box([-0.35, 0.8, -0.9], [0.35, 0.95, 0.15], dark);
    body.ico([0, 1.12, -0.35], [0.3, 0.3, 0.32], acc);
    body.box([-0.28, 1.05, -0.12], [0.28, 1.17, -0.02], glass);
    body.box([-1.25, 0.25, 2.3], [1.25, 0.32, 2.75], acc);
    body.box([-1.1, 1.25, -2.35], [1.1, 1.38, -1.8], acc);
    body.box([-1.12, 0.6, -2.35], [-1.04, 1.38, -1.8], dark); body.box([1.04, 0.6, -2.35], [1.12, 1.38, -1.8], dark);
    body.box([-0.08, 0.8, -2.1], [0.08, 1.26, -1.95], dark);
    body.box([-0.4, 0.86, -1.1], [0.4, 1.4, -0.85], dark);
    // The diffuser follows the rear tub. Its two channels feed into the same
    // gearbox casing that carries the exhaust, rain light and rear wing pylon.
    const casing = [0.20, 0.215, 0.23], recess = [0.082, 0.090, 0.100];
    casing.surface = recess.surface = 'trim';
    for (const side of [-1, 1]) {
      const outerLow = [side * 0.69, 0.285, -2.032], outerHigh = [side * 0.57, 0.62, -2.015];
      const innerLow = [side * 0.16, 0.285, -2.10], innerHigh = [side * 0.18, 0.62, -2.075];
      const crease = [side * 0.50, 0.37, -2.11];
      body.quad(outerHigh, innerHigh, innerLow, crease, recess);
      body.tri(outerHigh, crease, outerLow, casing);
      body.tri(outerLow, crease, innerLow, dark);
      body.quad(outerHigh, [outerHigh[0], 0.62, -1.99], [innerHigh[0], 0.62, -1.99], innerHigh, casing);
    }
    body.hexa([[-0.185,0.282,-2.105],[0.185,0.282,-2.105],[0.21,0.282,-1.98],[-0.21,0.282,-1.98],
               [-0.105,1.018,-2.23],[0.105,1.018,-2.23],[0.085,1.018,-2.00],[-0.085,1.018,-2.00]], casing);
    const exhaustRing = (i, radius, z) => {
      const a = (i + 0.5) * TAU / 8;
      return [Math.cos(a) * radius, 0.70 + Math.sin(a) * radius, z];
    };
    for (let i = 0; i < 8; i++) {
      body.quad(exhaustRing(i, 0.092, -2.14), exhaustRing(i + 1, 0.092, -2.14),
                exhaustRing(i + 1, 0.10, -2.275), exhaustRing(i, 0.10, -2.275), dark);
      body.quad(exhaustRing(i, 0.10, -2.275), exhaustRing(i + 1, 0.10, -2.275),
                exhaustRing(i + 1, 0.067, -2.268), exhaustRing(i, 0.067, -2.268), casing);
      body.tri([0, 0.70, -2.26], exhaustRing(i, 0.067, -2.268), exhaustRing(i + 1, 0.067, -2.268), recess);
    }
    fittedLamp(0, 0.95, -2.30, 0.092, 0.075, 0.23, -1, red);
    for (const sign of [-1, 1]) {
      fittedLamp(sign * 0.55, 0.288, 2.75, 0.115, 0.029, 0.06, 1, light);
      for (const [z, mounts] of [[1.55, [0.9, 1.65]], [-1.45, [-1.78, -0.95]]]) {
        for (const mount of mounts) {
          const a = [sign * 0.35, 0.44, mount], b = [sign * 1.02, 0.43, z];
          const forward = norm(sub(b, a)), right = norm(cross(forward, UP));
          body.obox(lerp3(a, b, 0.5), right, cross(right, forward), forward, 0.027, 0.024, len(sub(b, a)) / 2, dark);
        }
      }
    }
    wheels = [[1.12, r, 1.55], [-1.12, r, 1.55], [1.16, r * rearScale, -1.45], [-1.16, r * rearScale, -1.45]];
  } else if (style === 3) {   // BOLT: low hypercar (reward)
    r = 0.47;
    body.hexa([[-1.08, 0.28, -2.2], [1.08, 0.28, -2.2], [0.98, 0.28, 2.3], [-0.98, 0.28, 2.3],
               [-1.08, 0.86, -2.2], [1.08, 0.86, -2.2], [0.94, 0.5, 2.3], [-0.94, 0.5, 2.3]], paint);
    body.box([-1.12, 0.24, -2.1], [1.12, 0.4, 2.2], dark);
    cabin([[-0.72, 0.8, -1.25], [0.72, 0.8, -1.25], [0.62, 0.62, 0.95], [-0.62, 0.62, 0.95],
               [-0.5, 1.26, -0.75], [0.5, 1.26, -0.75], [0.46, 1.26, 0.3], [-0.46, 1.26, 0.3]], 0);
    body.box([-1.13, 0.45, -1.1], [-1.0, 0.75, 0.2], dark); body.box([1.0, 0.45, -1.1], [1.13, 0.75, 0.2], dark);
    body.box([-0.16, 0.5, 0.95], [0.16, 0.66, 2.25], acc);
    body.box([-1.2, 1.32, -2.35], [1.2, 1.42, -1.85], acc);
    body.box([-0.85, 0.86, -2.15], [-0.72, 1.34, -1.95], dark); body.box([0.72, 0.86, -2.15], [0.85, 1.34, -1.95], dark);
    body.box([-1.0, 0.2, 2.2], [1.0, 0.3, 2.55], dark);
    for (const sign of [-1, 1]) fittedLamp(sign * 0.70, 0.505, 2.31, 0.25, 0.045, 0.07, 1, light);
    fittedLamp(0, 0.72, -2.27, 1.0, 0.06, 0.08, -1, red);
    body.box([0.18, 0.34, -2.32], [0.42, 0.48, -2.15], [0.25, 0.25, 0.27]); body.box([-0.42, 0.34, -2.32], [-0.18, 0.48, -2.15], [0.25, 0.25, 0.27]);
    wheels = [[1.08, r, 1.42], [-1.08, r, 1.42], [1.1, r, -1.42], [-1.1, r, -1.42]];
  } else {   // COMET: the original wedge racer
    body.hexa([[-1, 0.3, -2.1], [1, 0.3, -2.1], [1, 0.3, 2.15], [-1, 0.3, 2.15],
               [-1, 0.88, -2.1], [1, 0.88, -2.1], [1, 0.66, 2.15], [-1, 0.66, 2.15]], paint);
    body.box([-1.04, 0.26, -2.0], [1.04, 0.44, 2.05], dark);
    cabin([[-0.86, 0.86, -1.35], [0.86, 0.86, -1.35], [0.86, 0.8, 0.75], [-0.86, 0.8, 0.75],
               [-0.66, 1.48, -1.05], [0.66, 1.48, -1.05], [0.66, 1.48, 0.0], [-0.66, 1.48, 0.0]], 0.32);
    // The centre stripe meets the bonnet at the nose and rises to the windscreen.
    body.hexa([[-0.22, 0.730, 0.75], [0.22, 0.730, 0.75], [0.205, 0.661, 2.12], [-0.205, 0.661, 2.12],
               [-0.20, 0.798, 0.75], [0.20, 0.798, 0.75], [0.195, 0.674, 2.12], [-0.195, 0.674, 2.12]], acc);
    body.box([-0.22, 0.86, -2.12], [0.22, 0.9, -1.35], acc);
    body.box([-0.98, 1.12, -2.22], [0.98, 1.22, -1.76], dark);
    body.box([-0.7, 0.86, -2.05], [-0.55, 1.14, -1.85], dark); body.box([0.55, 0.86, -2.05], [0.7, 1.14, -1.85], dark);
    for (const sign of [-1, 1]) fittedLamp(sign * 0.675, 0.525, 2.2, 0.175, 0.075, 0.1, 1, light);
    for (const sign of [-1, 1]) fittedLamp(sign * 0.70, 0.675, -2.19, 0.20, 0.075, 0.11, -1, red);
    body.box([0.35, 0.36, -2.25], [0.6, 0.5, -2.1], [0.25, 0.25, 0.27]); body.box([-0.6, 0.36, -2.25], [-0.35, 0.5, -2.1], [0.25, 0.25, 0.27]);
    wheels = [[1.02, r, 1.35], [-1.02, r, 1.35], [1.02, r, -1.35], [-1.02, r, -1.35]];
  }
  // sticker on the roof (or the engine cover on DART)
  const [sy, sz, ss] = fit ? fit.decal : style === 1 ? [1.81, -0.85, 0.5] : style === 2 ? [0.87, -1.5, 0.34] : style === 3 ? [1.265, -0.22, 0.38] : [1.49, -0.52, 0.42];
  const stk = STICKERS[stickerIdx] || 'NUMBER', yy = sy + 0.008;
  if (stk === 'NUMBER') roundel(sy, sz, ss);
  else if (stk === 'STAR') for (let k = 0; k < 5; k++) {
    const a0 = k / 5 * TAU - Math.PI / 2, a1 = a0 + TAU / 10, a2 = a0 - TAU / 10, P = (a, rr) => [Math.cos(a) * rr, yy, sz + Math.sin(a) * rr];
    body.tri([0, yy, sz], P(a0, ss), P(a1, ss * 0.42), [1.0, 0.82, 0.15]); body.tri([0, yy, sz], P(a2, ss * 0.42), P(a0, ss), [1.0, 0.82, 0.15]);
  } else if (stk === 'FLAMES') for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
    const x = sx * ss * (0.3 + k * 0.28), z0 = sz + ss * 0.9, z1 = sz - ss * (0.7 + k * 0.25);
    body.tri([x - ss * 0.14, yy, z0], [x + ss * 0.14, yy, z0], [x + sx * ss * 0.1, yy, z1], k % 2 ? [1.0, 0.82, 0.15] : [1.0, 0.36, 0.08]);
  } else if (stk === 'BOLT') {
    const P = (x, z) => [x * ss, yy, sz + z * ss], c = [1.0, 0.86, 0.12];
    body.tri(P(0.15, 1), P(-0.45, -0.05), P(0.05, -0.05), c); body.tri(P(0.15, 1), P(0.05, -0.05), P(0.25, 0.1), c);
    body.tri(P(-0.05, 0.1), P(0.45, 0.05), P(-0.15, -1), c); body.tri(P(-0.05, 0.1), P(-0.25, -0.05), P(0.45, 0.05), c);
  } else if (stk === 'CHECKER') for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    const x0 = -ss + a * ss / 2, z0 = sz - ss + b * ss / 2;
    body.quad([x0, yy, z0], [x0 + ss / 2, yy, z0], [x0 + ss / 2, yy, z0 + ss / 2], [x0, yy, z0 + ss / 2], (a + b) % 2 ? [0.95, 0.95, 0.95] : [0.08, 0.08, 0.09]);
  }
  const wl = WHEELS[wheelIdx] || WHEELS[0];
  const hw = fit ? fit.wheelHalfWidth : style === 2 ? 0.26 : 0.2;
  const rubber = [0.082, 0.085, 0.092], sidewall = [0.106, 0.109, 0.118];
  rubber.surface = sidewall.surface = 'trim';
  // Keep the ten-sided tyre and five broad alloy spokes. Only the shoulder and
  // rim lip step inwards, leaving the original contact radius and track width.
  const radial = (x, angle, radius) => [x, Math.cos(angle) * radius * r, Math.sin(angle) * radius * r];
  const wheelSides = wl.id ? (wl.id === 'wheel-turbofan' || wl.id === 'wheel-mesh-gold' ? 12 : 16) : 10;
  for (let k = 0; k < wheelSides; k++) {
    const a = k * TAU / wheelSides, b = (k + 1) * TAU / wheelSides;
    wheel.quad(radial(-hw * 0.83, a, 1), radial(hw * 0.83, a, 1),
               radial(hw * 0.83, b, 1), radial(-hw * 0.83, b, 1), rubber);
    if (style === 4) {
      // Raised alternating blocks across the buggy's wider tread keep their profile as the wheel spins.
      const lead = k % 2 ? .06 : .21, span = b - a;
      for (const sign of [-1, 1]) wheel.quad(radial(0, a + lead * span, 1), radial(sign * hw * .85, a + (lead + .21) * span, 1),
        radial(sign * hw * .85, a + (lead + .60) * span, 1), radial(0, a + (lead + .42) * span, 1), sidewall);
    }
    for (const sign of [-1, 1]) {
      const point = (angle, radius, depth) => radial(sign * hw * depth, angle, radius);
      wheel.quad(point(a, 1, 0.83), point(b, 1, 0.83), point(b, 0.91, 1), point(a, 0.91, 1), sidewall);
      if (wl.id) { collectionWheelFace(wheel, wl, k, wheelSides, point, rubber); continue; }
      wheel.quad(point(a, 0.91, 1), point(b, 0.91, 1), point(b, 0.64, 1), point(a, 0.64, 1), rubber);
      wheel.quad(point(a, 0.64, 1), point(b, 0.64, 1), point(b, 0.55, 0.96), point(a, 0.55, 0.96), wl.rim);
      wheel.tri(point(a, 0, 0.99), point(a, 0.55, 0.96), point(b, 0.55, 0.96), k % 2 ? wl.rim : mul(wl.hub, 0.68));
    }
  }
  const tails = fit ? fit.tails : style === 1 ? [[0.79, 0.75, -2.1], [-0.79, 0.75, -2.1]] : style === 2 ? [[0, 0.95, -2.3]] : style === 3 ? [[0.75, 0.72, -2.28], [-0.75, 0.72, -2.28]] : [[0.7, 0.675, -2.2], [-0.7, 0.675, -2.2]];
  const heads = fit ? fit.heads : style === 1 ? [[0.75, 0.72, 2.12], [-0.75, 0.72, 2.12]] : style === 2 ? [[0.55, 0.288, 2.76], [-0.55, 0.288, 2.76]] : style === 3 ? [[0.7, 0.5, 2.32], [-0.7, 0.5, 2.32]] : [[0.67, 0.53, 2.24], [-0.67, 0.53, 2.24]];
  const exhaust = fit ? fit.exhaust : style === 1 ? [[0.48, 0.42, -2.065], [-0.48, 0.42, -2.065]] : style === 2 ? [[0, 0.7, -2.3]] : style === 3 ? [[0.3, 0.41, -2.34], [-0.3, 0.41, -2.34]] : [[0.48, 0.43, -2.3], [-0.48, 0.43, -2.3]];
  return { body, wheel, wheels, r, scales: [1, 1, rearScale, rearScale], exhaust, tails, heads };
}

if (typeof module !== 'undefined') module.exports = { TRACKS, THEMES };
