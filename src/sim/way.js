// The way in: the path the fire will take to a place, counting the lines already ordered and the one being drawn.
// It only looks. Nothing here changes the fire or the orders, so saved fires replay the same with or without it.
import { G, NONE, cx, cz } from './land.js'; import { hyp } from './util.js'; import { Ahead } from './fire.js';
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
export class Way extends Ahead {
  // extra: { u, cells, go }, a line that is not ordered yet
  constructor(g, extra) {
    super(g.fire, Math.min(160, Math.max(12, g.len - g.t))); this.g = g; this.f.line = this.f.line.slice(); this.jobs = [];
    for (const u of g.units) { const j = extra?.u === u ? { k: 'line', cells: extra.cells, n: 0, w: 0 } : u.job; if (u.out || u.fleeing || !j?.cells || j.lit) continue; let t = 0; if (extra?.u === u) t = extra.go; else if (u.path) { const c = g.cost(u); for (let k = u.pi + 1; k < u.path.length; k++) { const a = u.path[k - 1], b = u.path[k], m = c(b); t += hyp(cx(b) - cx(a), cz(b) - cz(a)) * (m === Infinity ? .04 : m); } } const due = []; for (let k = j.n; k < j.cells.length; k++) { t += g.cutMins(u, j.cells[k], j.cells[k - 1]) - (k === j.n ? j.w : 0); due.push([j.cells[k], t]); } this.jobs.push({ due, k: 0 }); }
  }
  // Each piece of line counts from the minute it will be ready, unless the fire is there first.
  run(windAt, steps) { for (; steps > 0; steps--) { const f = this.f; for (const j of this.jobs) while (j.k < j.due.length && j.due[j.k][1] <= this.t) { const i = j.due[j.k++][0]; if (f.state[i] === 1 && f.flame(i) > .3) { j.k = 1e9; break; } if (f.fuel[i] !== NONE && f.state[i] !== 2) { f.line[i] = 1; f.bar[i] = 1; if (f.state[i] === 1) f.douse(i); } } if (super.run(windAt, 1)) return true; } return false; }
  // For every place the fire reaches: when, and the cells it comes through, from the fire to the first house.
  get ways() {
    const a = this.answer, f = this.f, out = []; for (const p of this.g.places) {
      let i = -1; for (const c of p.cells || p.houses.map(h => h.i)) if (!this.was[c] && a[c] < Infinity && (i < 0 || a[c] < a[i])) i = c; if (i < 0) continue;
      const mins = a[i], cells = [i]; for (let n = 0; n < 900 && a[i] > 0; n++) { let b = -1, bv = 0; for (const [x, z] of STEPS) { const j = i + x + z * G; if (!(a[j] < a[i])) continue; /* finished line the fire never crossed has no time at all */ if (x && z) { const X = Math.sign(x), Z = Math.sign(z) * G, long = Math.abs(x) + Math.abs(z) > 2, shut = c => f.bar[c] && a[c] === Infinity, q = shut(i + (!long || Math.abs(x) === 2 ? X : Z)), r = shut(i + (long ? X + Z : Z)); if (long ? q || r : q && r) continue; } const v = (a[i] - a[j]) / hyp(x, z); if (v > bv) { bv = v; b = j; } } if (b < 0) break; i = b; cells.push(i); }
      out.push({ p, mins, cells: cells.reverse() });
    }
    return out;
  }
}
