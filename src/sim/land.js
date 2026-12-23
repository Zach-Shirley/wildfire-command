// Builds the ground: heights, what grows where, roads, water and places. No page or drawing code in src/sim.
import { clamp, lerp, smooth, fbm, ridged, rng, hyp } from './util.js';
export const W = 2560, G = 160, CS = W / G, HN = 321, HS = W / (HN - 1);
export const NONE = 0, GRASS = 1, BRUSH = 2, TIMBER = 3, GREEN = 4, HOUSE = 5, ROAD = 6;
export const at = (x, z) => clamp(Math.floor(z / CS), 0, G - 1) * G + clamp(Math.floor(x / CS), 0, G - 1);
export const cx = i => (i % G + .5) * CS, cz = i => (Math.floor(i / G) + .5) * CS;

// Shapes of country. Each returns the height in metres at (x, z), also far outside the playing area for the backdrop.
const along = (x, z, a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
export const SHAPES = {
  hills: (x, z, s) => 90 + fbm(x / 820, z / 820, 4, s) * 150 + fbm(x / 260, z / 260, 3, s + 5) * 26,
  valley: (x, z, s, o) => { const [u, v] = along(x - W / 2, z - W / 2, o.turn || 0), c = v - Math.sin(u / 620 + s) * 150 - (o.shift || 0), d = Math.abs(c); return 24 + smooth(90, 1050, d) * 330 + smooth(140, 700, d) * ridged(x / 520, z / 520, 4, s) * 80 + fbm(x / 240, z / 240, 3, s + 3) * 20; },
  canyon: (x, z, s, o) => { const [u, v] = along(x - W / 2, z - W / 2, o.turn || 0), c = Math.abs(v - Math.sin(u / 430 + s) * 170 - fbm(u / 200, v / 400, 2, s) * 90 - (o.shift || 0)); let h = 30 + smooth(60, 520, c) * 210 + fbm(x / 420, z / 420, 4, s + 9) * 70; const st = 62, q = h / st + fbm(x / 300, z / 300, 2, s) * .4, f = q - Math.floor(q); h += (smooth(.25, .85, f) - f) * st * .6; return h; },
  coast: (x, z, s) => { const c = x + fbm(z / 520, 3, 3, s) * 420 - 520; return -26 + smooth(-60, 190, c) * 62 + smooth(100, 1900, c) * 190 + smooth(120, 600, c) * (fbm(x / 460, z / 460, 4, s) * 120 + ridged(x / 700, z / 700, 3, s) * 50); },
  bowl: (x, z, s, o) => { const lx = o.lx || W / 2, lz = o.lz || W / 2, a = Math.atan2(z - lz, x - lx), d = hyp(x - lx, (z - lz) * 1.15) * (1 + .22 * Math.sin(a * 3 + s) + .1 * Math.sin(a * 5)); return 6 + smooth(170, 1350, d) * 330 + smooth(330, 900, d) * ridged(x / 480, z / 480, 4, s) * 105 + fbm(x / 230, z / 230, 3, s) * 16 * smooth(200, 500, d) - (1 - smooth(120, 330, d)) * 30; },
  ridge: (x, z, s, o) => { const [u, v] = along(x - W / 2, z - W / 2, o.turn || 0), c = Math.abs(v - Math.sin(u / 520 + s) * 120); return 40 + (1 - smooth(60, 900, c)) * 260 + ridged(x / 460, z / 460, 4, s) * 70 * smooth(90, 420, c) + fbm(x / 240, z / 240, 3, s) * 16; },
  plain: (x, z, s) => 60 + fbm(x / 1100, z / 1100, 3, s) * 50 + fbm(x / 330, z / 330, 3, s + 2) * 10 + smooth(1500, 3600, hyp(x - W / 2, z - W / 2)) * 160,
};

// Cheapest route on the grid. cost(i) is minutes per metre there, or Infinity.
const DI = [1, -1, G, -G, G + 1, G - 1, -G + 1, -G - 1], DX = [1, -1, 0, 0, 1, -1, 1, -1], DZ = [0, 0, 1, -1, 1, 1, -1, -1];
const best = new Float32Array(G * G), from = new Int32Array(G * G);
export function route(a, goal, cost, est = 0, limit = 1e9) {
  const isGoal = typeof goal === 'function' ? goal : i => i === goal, gx = typeof goal === 'number' ? goal % G : 0, gz = typeof goal === 'number' ? Math.floor(goal / G) : 0;
  best.fill(Infinity); best[a] = 0; from[a] = -1; const H = [[0, a]];
  const push = n => { let i = H.length; H.push(n); while (i) { const p = (i - 1) >> 1; if (H[p][0] <= n[0]) break; H[i] = H[p]; i = p; } H[i] = n; };
  const pop = () => { const t = H[0], n = H.pop(); if (H.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= n[0]) break; H[i] = H[c]; i = c; } H[i] = n; } return t; };
  const done = new Uint8Array(G * G);
  while (H.length) {
    const i = pop()[1]; if (done[i]) continue; done[i] = 1;
    if (isGoal(i)) { const p = []; let q = i; while (q >= 0) { p.push(q); q = from[q]; } p.reverse(); p.mins = best[i]; return p; }
    if (best[i] > limit) return null;
    const x = i % G, z = Math.floor(i / G), ci = Math.min(cost(i), 1e6);
    for (let k = 0; k < 8; k++) { const X = x + DX[k], Z = z + DZ[k]; if (X < 0 || Z < 0 || X >= G || Z >= G) continue; const j = i + DI[k]; if (done[j]) continue; const c = cost(j, i); if (c === Infinity) continue; const d = best[i] + (k > 3 ? 1.4142 : 1) * CS * (c + (ci >= 1e6 ? c : ci)) / 2; if (d < best[j]) { best[j] = d; from[j] = i; push([d + (est ? est * CS * hyp(X - gx, Z - gz) : 0), j]); } }
  }
  return null;
}
const chaikin = p => { const o = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; o.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); } o.push(p[p.length - 1]); return o; };

export function makeLand(def) {
  const s = def.seed, o = def.shapeOpts || {}, shape = SHAPES[def.shape], r = rng(s * 977 + 13), H = new Float32Array(HN * HN), sea = def.sea ?? -999;
  const ponds = def.ponds || [];
  const raw = (x, z) => { let h = shape(x, z, s, o); for (const p of ponds) { const d = hyp(x - p.x, z - p.z) / p.r * (1 + .18 * Math.sin(Math.atan2(z - p.z, x - p.x) * 3 + s)); if (d < 1.9) { p.y ??= shape(p.x, p.z, s, o) - 3; h = lerp(p.y - 7 * (1 - Math.min(1, d) ** 2) + (d > 1 ? (d - 1) * 9 : 0) , h, smooth(.95, 1.9, d)); } } return h; };
  for (let z = 0; z < HN; z++) for (let x = 0; x < HN; x++) H[z * HN + x] = raw(x * HS, z * HS);
  const land = { W, G, H, raw, sea, ponds, roads: [], def };
  land.height = (x, z) => { const u = clamp(x / HS, 0, HN - 1.001), v = clamp(z / HS, 0, HN - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * HN + i; return lerp(lerp(H[k], H[k + 1], a), lerp(H[k + HN], H[k + HN + 1], a), b); };
  const water = land.water = new Uint8Array(G * G), pondOf = (x, z) => ponds.find(p => hyp(x - p.x, z - p.z) < p.r * 1.35 && land.height(x, z) < p.y);
  land.waterY = (x, z) => { const p = pondOf(x, z); return p ? p.y : sea; };
  // flatten the ground under each place so houses sit well
  const places = land.places = (def.places || []).map(p => ({ ...p }));
  for (const p of places) { const R = p.r || 90; let sum = 0, n = 0; for (let a = 0; a < 16; a++) for (const q of [0, .5, .9]) { sum += land.height(p.x + Math.cos(a / 8 * Math.PI) * R * q, p.z + Math.sin(a / 8 * Math.PI) * R * q); n++; } const m = Math.max(sum / n, sea + 5); for (let z = Math.max(0, Math.floor((p.z - R * 2) / HS)); z < Math.min(HN, (p.z + R * 2) / HS); z++) for (let x = Math.max(0, Math.floor((p.x - R * 2) / HS)); x < Math.min(HN, (p.x + R * 2) / HS); x++) { const d = hyp(x * HS - p.x, z * HS - p.z), k = z * HN + x; H[k] = lerp(lerp(H[k], m, .8), H[k], smooth(R * .8, R * 2, d)); } }
  const slopeAt = (x, z) => [(land.height(x + 14, z) - land.height(x - 14, z)) / 28, (land.height(x, z + 14) - land.height(x, z - 14)) / 28];
  const wet = i => water[i]; for (let i = 0; i < G * G; i++) { const x = cx(i), z = cz(i), h = land.height(x, z); if (h < sea || pondOf(x, z)) water[i] = 1; }
  // roads: follow the easy ground between the points given
  const roadCell = land.road = new Uint8Array(G * G);
  for (const pts of def.roads || []) {
    let line = []; for (let k = 0; k < pts.length - 1; k++) { const a = at(...pts[k]), b = at(...pts[k + 1]); const p = route(a, b, (j, i) => wet(j) ? Infinity : (1 + Math.abs(i === undefined ? 0 : land.height(cx(j), cz(j)) - land.height(cx(i), cz(i))) * 1.3) * (roadCell[j] ? .35 : 1)); if (p) line = line.concat(p.map(i => [cx(i), cz(i)]).slice(k ? 1 : 0)); }
    if (line.length < 2) continue; const edge = (a, b) => { const e = [...a]; if (a[0] < CS) e[0] = -30; if (a[0] > W - CS) e[0] = W + 30; if (a[1] < CS) e[1] = -30; if (a[1] > W - CS) e[1] = W + 30; return e; };
    line = line.filter((p, i) => i % 3 === 0 || i === line.length - 1); line[0] = edge(line[0]); line[line.length - 1] = edge(line[line.length - 1]); line = chaikin(chaikin(line)); land.roads.push(line);
    for (let i = 0; i < line.length - 1; i++) { const [ax, az] = line[i], [bx, bz] = line[i + 1], n = Math.ceil(hyp(bx - ax, bz - az) / 4); for (let k = 0; k <= n; k++) { const x = lerp(ax, bx, k / n), z = lerp(az, bz, k / n); if (x < 0 || z < 0 || x >= W || z >= W) continue; roadCell[at(x, z)] = 1; } }
  }
  // bench the roads into the hillside
  const T = new Float32Array(HN * HN), TW = new Float32Array(HN * HN); for (const line of land.roads) for (let i = 0; i < line.length; i += 1) { const [x, z] = line[i], y = land.height(x, z); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const X = Math.round(x / HS) + a, Z = Math.round(z / HS) + b; if (X < 0 || Z < 0 || X >= HN || Z >= HN) continue; const w = Math.max(0, 1 - hyp(X * HS - x, Z * HS - z) / 15); T[Z * HN + X] += y * w; TW[Z * HN + X] += w; } }
  for (let i = 0; i < T.length; i++) if (TW[i] > 0) H[i] = lerp(H[i], T[i] / TW[i], Math.min(1, TW[i] * .9));
  // what grows where
  const fuel = land.fuel = new Uint8Array(G * G), load = land.load = new Float32Array(G * G), damp = land.damp = new Float32Array(G * G), sx = land.sx = new Float32Array(G * G), sz = land.sz = new Float32Array(G * G);
  const f = def.fuel || {}, tree = f.timber ?? .4, brush = f.brush ?? .3;
  land.cover = (x, z, sl) => {
    const n = fbm(x / 420, z / 420, 3, s + 41) * .5 + .5 + fbm(x / 110, z / 110, 2, s + 51) * .16, m = fbm(x / 260, z / 260, 3, s + 61) * .5 + .5;
    let k = n < tree ? TIMBER : m < brush ? BRUSH : GRASS; if (f.fields && k === GRASS && sl < .16) { const fx = Math.floor((x + z * .2) / 210), fz = Math.floor((z - x * .2) / 170), q = Math.abs(Math.sin(fx * 12.9 + fz * 78.2 + s) * 43758.5) % 1; k = q < .3 ? GREEN : GRASS; } return k;
  };
  for (let i = 0; i < G * G; i++) {
    const x = cx(i), z = cz(i), h = land.height(x, z), [a, b] = slopeAt(x, z), sl = hyp(a, b); sx[i] = a; sz[i] = b;
    let k = land.cover(x, z, sl);
    if (sl > (f.rock ?? .95)) k = NONE; load[i] = .85 + .3 * clamp(.5 + fbm(x / 70, z / 70, 2, s + 71)); damp[i] = 0;
    let near = 9; for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const X = i % G + dx, Z = Math.floor(i / G) + dz; if (X >= 0 && Z >= 0 && X < G && Z < G && water[Z * G + X]) near = Math.min(near, hyp(dx, dz)); } if (near < 2.3 && k !== NONE && sea < -99) k = GREEN;
    const e = Math.min(i % G, G - 1 - i % G, Math.floor(i / G), G - 1 - Math.floor(i / G)); if (e < 5) damp[i] = (5 - e) * .16; // the fire dies down toward the edge of the map
    if (water[i] || e < 1) k = NONE; else if (roadCell[i]) k = ROAD; fuel[i] = k;
  }
  // houses and special places
  let id = 0; for (const p of places) {
    const R = p.r || 90; p.id = id++; p.houses = []; p.people = 0; const spots = [];
    if (p.kind === 'grove') { p.cells = []; for (let i = 0; i < G * G; i++) { const d = hyp(cx(i) - p.x, cz(i) - p.z); if (d < R && fuel[i] !== NONE && fuel[i] !== ROAD) { fuel[i] = TIMBER; load[i] = 1.1; p.cells.push(i); } else if (d < R + 34 && fuel[i] === TIMBER) fuel[i] = GRASS; } p.total = p.value; continue; }
    for (let i = 0; i < G * G; i++) { const d = hyp(cx(i) - p.x, cz(i) - p.z); if (d < R * 1.05 && fuel[i] !== NONE && fuel[i] !== ROAD) fuel[i] = d < R * .3 ? GREEN : GRASS; else if (d < R * 1.35 && fuel[i] === TIMBER) fuel[i] = GRASS; }
    for (let k = 0; k < 900 && spots.length < p.n; k++) { const a = r() * 6.283, d = Math.sqrt(r()) * R * .92, i = at(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d); if (fuel[i] === NONE || fuel[i] >= HOUSE) continue; const gap = p.n > 9 ? 1.5 : 2.1; if (spots.some(q => hyp(q % G - i % G, Math.floor(q / G) - Math.floor(i / G)) < gap)) continue; const nr = [1, -1, G, -G, G + 1, G - 1, -G + 1, -G - 1].some(q => roadCell[i + q]); if (!nr && k < 500 && r() < .75) continue; spots.push(i); fuel[i] = HOUSE; }
    const each = Math.floor((p.folk || 0) / Math.max(1, spots.length)); let left = p.folk || 0; spots.forEach((i, k) => { const n = k === spots.length - 1 ? left : each; left -= n; let face = r() * 6.28, bd = 1e9; for (const L of land.roads) for (const q of L) { const d = hyp(q[0] - cx(i), q[1] - cz(i)); if (d < bd) { bd = d; face = Math.atan2(q[0] - cx(i), q[1] - cz(i)); } } p.houses.push({ i, x: cx(i), z: cz(i), folk: n, face, look: k ? 0 : 1 }); }); p.people = p.folk || 0; p.total = p.value;
  }
  return land;
}
