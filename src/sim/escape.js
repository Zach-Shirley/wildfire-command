// Ways out. Flames hurt from the next cell as well as from where you stand, so a way out has to allow for heat, and for where the fire will be by the time a team gets there.
import { G, CS } from './land.js'; import { FUEL } from './fire.js'; import { clamp } from './util.js';
const N = G * G, STEP = [1, -1, G, -G, G + 1, G - 1, 1 - G, -1 - G], HURTS = .3, BESIDE = .75;
// How hot each cell is now, and when the forecast makes it dangerous. The fire is taken to be a little faster than forecast.
export class Hazard {
  constructor(g) {
    this.t = g.t; const f = g.fire, L = g.land, now = this.now = new Float32Array(N), when = this.when = new Float32Array(N).fill(Infinity), later = this.later = new Float32Array(N), eta = this.eta = new Float32Array(N).fill(Infinity), near = this.near = new Uint8Array(N), winds = [], o = {}; this.f = f; this.L = L;
    for (let i = G + 1; i < N - G - 1; i++) {
      if (f.state[i] === 1) { const h = f.t - f.born[i] < FUEL[L.fuel[i]].mins * .4 ? f.hot[i] : f.flame(i); if (h > now[i]) now[i] = h; for (const d of STEP) if (h * BESIDE > now[i + d]) now[i + d] = h * BESIDE; continue; }
      if (!f.burnable(i)) continue; const e = eta[i] = Math.max(0, g.etaOf(i)); if (e === Infinity) continue; const s = Math.max(0, e * .8 - 1), k = Math.min(100, Math.floor(e / 4)), w = winds[k] ||= g.forecast(g.t + k * 4), h = clamp(f.pace(i, w.x, w.z, o).r * FUEL[L.fuel[i]].heat / 11, .06, 1.25);
      if (h > HURTS) { if (s < when[i]) when[i] = s; if (h > later[i]) later[i] = h; } if (h * BESIDE > HURTS) for (const d of STEP) { if (s < when[i + d]) when[i + d] = s; if (h * BESIDE > later[i + d]) later[i + d] = h * BESIDE; }
    }
    // 2: flames within about 45 m, 1: within about 90 m
    for (const i of f.live) { if (f.state[i] !== 1 || f.flame(i) < .05) continue; const x = i % G, z = Math.floor(i / G); for (let b = Math.max(0, z - 5); b <= Math.min(G - 1, z + 5); b++) for (let a = Math.max(0, x - 5); a <= Math.min(G - 1, x + 5); a++) { const d = (a - x) ** 2 + (b - z) ** 2, v = d <= 8 ? 2 : d <= 32 ? 1 : 0, q = b * G + a; if (v > near[q]) near[q] = v; } }
  }
  // What a minute in cell i costs a team, t minutes from now. A team is out at 1.
  harm(i, t, tough) { const h = Math.max(this.now[i], t >= this.when[i] ? this.later[i] : 0); return h > HURTS ? (h - .12) * .55 / tough : 0; }
  along(u, c, tough) { let t = 0, sum = 0; for (let k = u.pi + 1; k < u.path.length; k++) { const i = u.path[k], d = Math.min(c(i), .2) * CS * (Math.abs(i - u.path[k - 1]) === 1 || Math.abs(i - u.path[k - 1]) === G ? 1 : 1.4142) / 1.15; t += d; sum += d * this.harm(i, t, tough); } return sum; }
  // How good a place is to stop, as minutes of extra walking it is worth: burned ground first, since the forecast can be wrong, then ground the fire keeps well away from, then any it does not touch. With `any`, burned ground beside flames will do: that is for a team already caught.
  rest(i, any) {
    if (any && this.f.state[i] === 2 && this.now[i] <= HURTS) return this.near[i] === 2 || this.when[i] < 40 ? 12 : 0;
    if (this.near[i] === 2 || this.f.state[i] === 1) return -1; const x = i % G, z = Math.floor(i / G); if (x < 5 || z < 5 || x > G - 6 || z > G - 6) return -1; if (this.f.state[i] === 2) return this.when[i] < 40 ? -1 : 0;
    let m = Infinity; for (let b = -4; b <= 4; b += 2) for (let a = -4; a <= 4; a += 2) m = Math.min(m, this.eta[i + a + b * G]); if (m >= 90 && !this.near[i]) return 6; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (this.eta[i + a + b * G] < 45) return -1; return 20;
  }
}
// The best way from cell a to somewhere safe: quick, but willing to go a long way round to stay out of the heat. Null if every way would hurt the team more than `most`.
export function escape(hz, a, cost, tough, most, limit, any) {
  const w = new Float32Array(N).fill(Infinity), t = new Float32Array(N), hurt = new Float32Array(N), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), H = [[0, a]]; w[a] = 0; let best = -1, score = Infinity;
  const push = n => { let i = H.length; H.push(n); while (i) { const p = (i - 1) >> 1; if (H[p][0] <= n[0]) break; H[i] = H[p]; i = p; } H[i] = n; }, pop = () => { const q = H[0], n = H.pop(); if (H.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= n[0]) break; H[i] = H[c]; i = c; } H[i] = n; } return q; };
  while (H.length) {
    const i = pop()[1]; if (done[i]) continue; done[i] = 1; if (w[i] >= score) break; const r = hz.rest(i, any); if (r >= 0 && w[i] + r < score) { score = w[i] + r; best = i; } if (t[i] > limit) continue; const x = i % G, ci = Math.min(cost(i), .2);
    for (let k = 0; k < 8; k++) { const j = i + STEP[k]; if (j < 0 || j >= N || Math.abs(j % G - x) > 1 || done[j]) continue; const c = cost(j); if (c === Infinity) continue; const d = (k > 3 ? 1.4142 : 1) * CS * (c + ci) / 2 / 1.15, T = t[i] + d, h = hurt[i] + d * hz.harm(j, T, tough); if (h > most) continue; const q = w[i] + d + (h - hurt[i]) * 25; if (q < w[j]) { w[j] = q; t[j] = T; hurt[j] = h; from[j] = i; push([q, j]); } }
  }
  if (best < 0) return null; const p = []; for (let i = best; i >= 0; i = from[i]) p.push(i); p.reverse(); p.mins = t[best]; p.hurt = hurt[best]; return p;
}
