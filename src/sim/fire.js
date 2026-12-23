// The fire. The same few rules everywhere, so it can be learned, and copied to look ahead.
// Heading speed = fuel speed x dryness x (1 + push), where push grows with wind plus slope. A 40% slope pushes like an 18 km/h wind.
import { G, CS, NONE, GRASS, BRUSH, TIMBER, GREEN, HOUSE, ROAD } from './land.js';
import { clamp, hyp } from './util.js';
export const FUEL = { // speed: metres a minute with no wind. wind: how strongly wind helps. heat: how fierce. mins: how long it burns. cut: work to clear it
  [GRASS]: { name: 'Dry grass', speed: 3.3, wind: 3.1, heat: .62, mins: 8, cut: .75 }, [BRUSH]: { name: 'Brush', speed: 2.6, wind: 3, heat: 1.05, mins: 13, cut: 1.15 }, [TIMBER]: { name: 'Forest', speed: 1.75, wind: 2.7, heat: 1.75, mins: 30, cut: 1.5 }, [GREEN]: { name: 'Green field', speed: .8, wind: 1.8, heat: .34, mins: 8, cut: .7 }, [HOUSE]: { name: 'Building', speed: 2.4, wind: 1.2, heat: 2.2, mins: 34, cut: 9 }, [ROAD]: { name: 'Road', speed: 1.4, wind: 2.4, heat: .5, mins: 2.5, cut: .28 },
};
// A road stops small flames. Big ones (over JUMP) get across it, slowly. A cut line stops both; only embers fly over that.
export const JUMP = .42, SLOPE_WIND = 45, SMOULDER = 7, EMBER_WIND = 18, EMBER_HEAT = .5;
export const emberReach = w => w < EMBER_WIND ? 0 : 50 + (w - EMBER_WIND) * 9;
// Sixteen directions: four sides, four corners, eight knight's moves, with the cells each one passes.
const NO = [], NX = [], NZ = [], NI = [], NA = [], NBB = []; for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) { const d = hyp(x, z), X = Math.sign(x), Z = Math.sign(z) * G; NO.push(x + z * G); NX.push(x / d); NZ.push(z / d); NI.push(1 / d / CS); NA.push(Math.abs(z) === 2 ? Z : X); NBB.push(Math.abs(x) === 2 || Math.abs(z) === 2 ? X + Z : Z); }
const MINS = []; for (const k in FUEL) MINS[k] = FUEL[k].mins;
const N = G * G;
export class Fire {
  constructor(land, dry = 1) {
    this.land = land; this.dry = dry; this.fuel = land.fuel; this.t = 0;
    this.state = new Uint8Array(N); // 0 fuel, 1 burning, 2 burned
    this.prog = new Float32Array(N); this.born = new Float32Array(N).fill(-1); this.hot = new Float32Array(N); this.wet = new Float32Array(N); this.slurry = new Float32Array(N); this.line = new Uint8Array(N);
    this.shutIn = new Uint8Array(N); this.lead = new Float32Array(N); this.live = []; this.burned = 0; this.arr = null;
  }
  copy() { const f = Object.create(Fire.prototype); Object.assign(f, this); for (const k of ['state', 'prog', 'born', 'hot', 'shutIn', 'lead', 'wet']) f[k] = this[k].slice(); f.live = this.live.slice(); f.arr = f.byr = f.pc = f.bar = null; return f; }
  burnable(i) { return this.state[i] === 0 && this.fuel[i] !== NONE && !this.line[i]; }
  flame(i) { if (this.state[i] !== 1) return 0; if (this.t < this.born[i]) return .1; const a = (this.t - this.born[i]) / FUEL[this.fuel[i]].mins; return this.hot[i] * (a < .1 ? .35 + 6.5 * a : a < .4 ? 1 : Math.max(.08, 1 - (a - .4) * 1.5)); }
  // Fastest speed at cell i, its heading, and how stretched the spread is.
  pace(i, wx, wz, out) { const F = FUEL[this.fuel[i]]; if (!F) { out.r = out.e = out.x = out.z = 0; return out; } const ex = wx + this.land.sx[i] * SLOPE_WIND, ez = wz + this.land.sz[i] * SLOPE_WIND, w = Math.sqrt(ex * ex + ez * ez), wet = Math.min(1, this.wet[i] + this.land.damp[i]); let r = F.speed * this.land.load[i] * this.dry * (1 + F.wind * (Math.min(w, 60) / 20) ** 1.15); r *= Math.max(0, 1 - wet * 1.15) * (this.slurry[i] > .2 ? .02 : 1); out.r = r; out.e = .93 * w / (w + 9); out.x = w ? ex / w : 0; out.z = w ? ez / w : 0; return out; }
  // An ember smoulders for a few minutes before it spreads: time for someone nearby to stamp it out.
  smoulder(i) { if (this.light(i, .2)) { this.born[i] = this.t + SMOULDER; return true; } return false; }
  light(i, hot = .3) { if (!this.burnable(i)) return false; this.state[i] = 1; this.born[i] = this.t; this.hot[i] = clamp(hot, .06, 1.25); this.live.push(i); this.burned++; return true; }
  douse(i) { if (this.state[i] === 1) { this.state[i] = 2; this.hot[i] = 0; } }
  // Bare ground, finished line and retardant all block the way.
  walls() { const b = this.bar ||= new Uint8Array(N), F = this.fuel, L = this.line, S = this.slurry; for (let i = 0; i < N; i++) b[i] = F[i] === NONE || L[i] || S[i] > .2 ? 1 : 0; }
  step(dt, wx, wz, ahead) {
    this.t += dt; if (!ahead) this.walls(); const bar = this.bar, add = this.arr ||= new Float32Array(N), by = this.byr ||= new Float32Array(N), P = this.pc ||= new Float32Array(N * 3), hit = [], o = {}, done = this.shutIn, st = this.state, live = this.live, F = this.fuel, ld = this.lead, L = this.line; let k = 0;
    for (let q = 0; q < live.length; q++) {
      const i = live[q]; if (st[i] !== 1) continue; if (this.t - this.born[i] > MINS[F[i]]) { st[i] = 2; continue; } live[k++] = i; if (done[i] || this.t < this.born[i]) continue;
      let open = 0, heat = -1; const more = 1 + ld[i] / dt; ld[i] = 0;
      for (let n = 0; n < 16; n++) {
        const j = i + NO[n]; if (st[j] !== 0 || F[j] === NONE || L[j]) continue;
        if (n > 3) { const a = bar[i + NA[n]], b = bar[i + NBB[n]]; if (n < 8 ? a && b : a || b) continue; } // past a corner only when one side is open
        open++; if (F[j] === ROAD) { if (heat < 0) heat = this.flame(i); if (heat < JUMP) continue; }
        const q3 = j * 3; if (add[j] === 0) { hit.push(j); add[j] = 1e-9; this.pace(j, wx, wz, o); P[q3] = o.r * (1 - o.e); P[q3 + 1] = o.e * o.x; P[q3 + 2] = o.e * o.z; }
        const r = P[q3] / (1 - P[q3 + 1] * NX[n] - P[q3 + 2] * NZ[n]), p = r * NI[n] * more; if (p > add[j]) { add[j] = p; by[j] = r; }
      }
      if (!open) done[i] = 1; // nothing left to spread to
    }
    live.length = k;
    // a cell that caught partway through this step gets the rest of the step as a head start, so long and short steps agree
    for (const j of hit) { const a = add[j]; this.prog[j] += a * dt; add[j] = 0; if (this.prog[j] >= 1) if (this.light(j, by[j] * FUEL[F[j]].heat / 11)) this.born[j] -= ld[j] = Math.min(dt, (this.prog[j] - 1) / a); }
  }
  dryOut(dt, all) { const w = this.wet, s = this.slurry; for (let i = 0; i < N; i++) { if (w[i] > 0) w[i] = Math.max(0, w[i] - dt / 32); if (all && s[i] > 0) s[i] = Math.max(0, s[i] - dt / 240); } }
}
// When will fire reach each cell if nothing changes? Runs a copy of the fire with the forecast wind, a few steps at a time if asked.
// The answer is minutes from now; Infinity if not within `mins`.
export class Ahead {
  constructor(fire, mins) { const f = this.f = fire.copy(); f.walls(); this.was = fire.state.slice(); this.t0 = fire.t; this.t = 0; this.mins = mins; this.had = fire.burned; }
  run(windAt, steps) { const f = this.f; for (; steps > 0 && this.t < this.mins && f.live.length; steps--) { const d = this.t < 16 ? 1 : 2, w = windAt(this.t0 + this.t + d / 2); f.step(d, w.x, w.z, 1); this.t += d; if (this.t - (this.dried || 0) >= 6) { f.dryOut(this.t - (this.dried || 0)); this.dried = this.t; } } return this.t >= this.mins || !f.live.length; }
  get answer() { const f = this.f, a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = this.was[i] ? 0 : f.state[i] ? Math.max(0, f.born[i] - this.t0) : Infinity; a.grew = f.burned - this.had; return a; }
}
export const lookAhead = (fire, windAt, mins) => { const a = new Ahead(fire, mins); a.run(windAt, 1e9); return a.answer; };
