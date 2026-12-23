// The rules of a mission. Times are in game minutes; at normal speed one real second is one minute.
import { G, CS, W, NONE, GRASS, BRUSH, TIMBER, GREEN, HOUSE, ROAD, at, cx, cz, makeLand, route } from './land.js';
import { Fire, FUEL, Ahead, lookAhead, emberReach, EMBER_HEAT } from './fire.js';
import { clamp, lerp, smooth, rng, hyp } from './util.js';
export const TICK = .2, N = G * G;
export const KINDS = {
  crew: { name: 'Crew', speed: 58, cut: 14, reach: 46, flames: .4, rate: .9, tough: 1, orders: ['go', 'line', 'burn'], text: 'Goes anywhere on foot. Cuts line by hand and lights burnouts.' },
  dozer: { name: 'Bulldozer', speed: 62, road: 115, cut: 36, tough: 1.8, orders: ['go', 'line'], text: 'Cuts line three times as fast. Slow on steep ground.' },
  engine: { name: 'Engine', speed: 46, road: 210, reach: 62, flames: .85, rate: 2.4, tank: 90, tough: 1.6, orders: ['go'], text: 'Fast on roads. Puts out flames and guards houses.' },
  heli: { name: 'Helicopter', speed: 330, air: 1, orders: ['water'], text: 'Scoops from the nearest water and keeps dropping where you tap.' },
  tanker: { name: 'Air tanker', speed: 620, air: 1, orders: ['drop'], text: 'Lays a strip of retardant along the line you draw, then flies back to reload.' },
  van: { name: 'Evacuation team', speed: 50, road: 230, reach: 80, tough: 1.4, orders: ['go'], text: 'Send it to a place to bring everyone out.' },
};
export const STEEP = .5, DROP_R = 40, STRIP = 380, RELOAD = 16, LEAVE = 5, WATCH = 14;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), rad = d => d * Math.PI / 180;
// Wind is written as where it blows FROM, in compass degrees. North is -z.
export const windVec = (deg, spd) => ({ x: -Math.sin(rad(deg)) * spd, z: Math.cos(rad(deg)) * spd, deg, spd });
const mixWind = (a, b, k) => { const d = wrap(rad(b.deg - a.deg)); return windVec((a.deg + d * 180 / Math.PI * k + 360) % 360, lerp(a.spd, b.spd, k)); };
const between = (keys, t, len = 8) => { let w = windVec(keys[0].deg, keys[0].spd); for (let i = 1; i < keys.length; i++) { const k = keys[i]; if (t <= k.t - len / 2) break; w = mixWind(w, k, smooth(k.t - len / 2, k.t + len / 2, t)); } return w; };
export const SURE = { deg: 14, spd: 4, mins: 8 };

export class Game {
  constructor(def, seed = def.seed) {
    this.def = def; this.land = makeLand(def); this.fire = new Fire(this.land, def.dry ?? 1); this.r = rng(seed * 31 + 7); this.t = 0; this.len = def.mins; this.over = null; this.events = []; this.places = this.land.places; this.safe = 0; this.lostPeople = 0; this.folk = this.places.reduce((a, p) => a + p.people, 0); this.hectares = 0; this.embers = []; this.strips = []; this.lines = []; this.version = 0;
    this.sure = { ...SURE, ...def.sure }; this.keys = def.wind; this.reseed(seed);
    this.units = []; const count = {}; for (const u of def.units) { const n = count[u.type] = (count[u.type] || 0) + 1, many = def.units.filter(q => q.type === u.type).length > 1; this.addUnit(u, KINDS[u.type].name + (many ? ' ' + n : '')); }
    for (const p of def.sparks) this.spark(p[0], p[1], p[2]); this.late = (def.later || []).slice(); this.wind = this.windAt(0); this.look(); this.said = {};
  }
  reseed(seed) { const r = this.r = rng(seed * 31 + 7), j = this.sure; this.real = this.keys.map((k, i) => ({ t: i ? k.t + r.range(-1, 1) * j.mins : 0, deg: k.deg + r.range(-.7, .7) * j.deg, spd: Math.max(0, k.spd + r.range(-.7, .7) * j.spd) })); this.gust = r() * 9; }
  stated(t) { return between(this.keys, t); }
  spark(x, z, r = 26) { for (let i = 0; i < N; i++) if (hyp(cx(i) - x, cz(i) - z) <= r) this.fire.light(i, .4); }
  addUnit(u, name) { const K = KINDS[u.type]; if (K.road) { let b = 1e9, q = -1; for (let i = 0; i < N; i++) if (this.land.road[i] && !this.land.water[i]) { const d = hyp(cx(i) - u.x, cz(i) - u.z); if (d < b && !this.units.some(v => at(v.x, v.z) === i)) { b = d; q = i; } } if (b < 260) u = { ...u, x: cx(q), z: cz(q) }; } this.units.push({ id: this.units.length, type: u.type, name, x: u.x, z: u.z, px: u.x, pz: u.z, dir: 0, job: null, path: null, hurt: 0, risk: 0, out: '', water: K.tank || 0, load: 0, ready: u.type === 'tanker' ? 0 : undefined, base: [u.x, u.z], state: 'Waiting', work: 0, hold: 0, dead: 0 }); }
  // The wind now: the forecast, shifted by an error that stays inside the stated limits, with small gusts.
  windAt(t) { const w = between(this.real, t), g = this.gust; return windVec(w.deg + this.sure.deg * .3 * Math.sin(t * .13 + g), Math.max(0, w.spd + this.sure.spd * .3 * Math.sin(t * .31 + g * 2))); }
  forecast(t) { const f = between(this.keys, t), lag = t - this.t; return lag < 12 ? mixWind(this.wind, f, clamp(lag / 12)) : f; }
  look() { this.eta = lookAhead(this.fire, t => this.forecast(t), Math.min(100, Math.max(12, this.len - this.t))); this.etaAt = this.t; this.next = null; this.version++; }
  // The forecast is worked out a little every step, so the game never stutters for it.
  glance() { this.next ||= new Ahead(this.fire, Math.min(100, Math.max(12, this.len - this.t))); if (this.next.run(t => this.forecast(t), this.soon ? 12 : 5)) { this.eta = this.next.answer; this.etaAt = this.next.t0; this.next = null; this.soon = 0; this.version++; } }
  etaOf(i) { return this.eta[i] - (this.t - this.etaAt); }
  say(kind, text, o = {}) { this.events.push({ kind, text, t: this.t, ...o }); }
  once(k, kind, text, o) { if (!this.said[k]) { this.said[k] = 1; this.say(kind, text, o); } }

  // ---- orders ----
  cost(u) { const L = this.land, f = this.fire, K = KINDS[u.type], own = at(u.x, u.z); return i => { if (L.water[i]) return Infinity; const hotter = f.flame(i); if (hotter > .12 && i !== own) return Infinity; const near = this.eta[i] < 2 && !f.state[i] ? 3 : 1, road = L.road[i], sl = hyp(L.sx[i], L.sz[i]), k = L.fuel[i]; if (u.type === 'crew') return near * (1 + sl * 1.1) / K.speed * (road ? .8 : 1); if (road) return near / K.road; if (u.type === 'dozer' && sl > STEEP) return near * 3.2 * (1 + sl) / K.speed; if (u.type !== 'dozer' && sl > .34) return Infinity; if (u.type !== 'dozer' && k === TIMBER && f.state[i] !== 2) return near * 5 / K.speed; return near * (1 + sl) / K.speed; }; }
  // Orders return null when fine, or a short reason when not.
  order(u, kind, pts) {
    if (u.out) return `${u.name} is out for today.`; const K = KINDS[u.type]; if (!K.orders.includes(kind)) return `${u.name} can't do that.`; const kept = u.safe; u.safe = 0; const e = this.give(u, kind, pts, K); if (e) u.safe = kept; else u.fleeing = 0; return e;
  }
  give(u, kind, pts, K) {
    if (kind === 'water') { if (!this.source(u.x, u.z)) return 'No water to scoop here.'; u.job = { k: 'water', x: pts[0][0], z: pts[0][1] }; u.phase = u.load ? 'drop' : 'fill'; return null; }
    if (kind === 'drop') { if (this.t < u.ready) return `Reloading. Ready in ${Math.ceil(u.ready - this.t)} min.`; let [a, b] = [pts[0], pts[pts.length - 1]], d = hyp(b[0] - a[0], b[1] - a[1]); if (d < 60) return 'Draw a longer line.'; if (d > STRIP) b = [a[0] + (b[0] - a[0]) * STRIP / d, a[1] + (b[1] - a[1]) * STRIP / d]; d = Math.min(d, STRIP); const ux = (b[0] - a[0]) / d, uz = (b[1] - a[1]) / d; u.job = { k: 'drop', a, b, ux, uz, d, s: -900 }; u.ready = this.t + RELOAD; u.state = 'On its way'; return null; }
    const from = at(u.x, u.z);
    if (kind === 'go') { let g = at(...pts[0]); const c = this.cost(u); if (c(g) === Infinity) { let b = 1e9, q = -1; for (let i = 0; i < N; i++) { const d = hyp(cx(i) - pts[0][0], cz(i) - pts[0][1]); if (d < 130 && d < b && c(i) < Infinity) { b = d; q = i; } } if (q < 0) return u.type === 'crew' ? "They can't get there." : 'Too steep, or no way in.'; g = q; } const p = route(from, g, c, 1 / (K.road || K.speed) * .8); if (!p) return u.type === 'crew' ? 'No safe way there.' : 'No way there by road or open ground.'; u.path = p; u.pi = 0; u.job = { k: 'go', x: cx(g), z: cz(g), mins: p.mins }; u.hold = 0; return null; }
    const cells = this.trace(kind === 'line' ? this.snap(pts) : pts), L = this.land; let list = cells.filter(i => !L.water[i]); 
    if (list.length < 2) return 'Draw a longer line.'; const c = this.cost(u); let p = route(from, list[0], c, 0, 90); const alt = route(from, list[list.length - 1], c, 0, 90); if (!p && !alt) return 'No safe way to reach that line.'; if (!p || (alt && alt.mins + 2 < p.mins)) { list.reverse(); p = alt; }
    u.path = p; u.pi = 0; u.hold = 0; u.job = { k: kind, cells: list, n: 0, w: 0, go: p.mins, side: kind === 'burn' ? this.sideOf(list) : 0 }; this.lines.push({ u: u.id, kind, cells: list, id: this.lines.length }); return null;
  }
  halt(u) { u.safe = 0; u.fleeing = 0; u.job = null; u.path = null; u.state = 'Waiting'; }
  trace(pts) { const o = []; for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]], n = Math.max(1, Math.ceil(hyp(b[0] - a[0], b[1] - a[1]) / 4)); for (let k = 0; k <= n; k++) { const c = at(clamp(lerp(a[0], b[0], k / n), CS, W - CS), clamp(lerp(a[1], b[1], k / n), CS, W - CS)); if (o[o.length - 1] !== c) o.push(c); } } return o; }
  cutMins(u, i, prev) { const f = this.fire, d = prev === undefined ? CS : hyp(cx(i) - cx(prev), cz(i) - cz(prev)); if (this.land.fuel[i] === NONE || f.line[i] || f.state[i] === 2) return d / 60; return d / KINDS[u.type].cut * FUEL[this.land.fuel[i]].cut * (u.type === 'crew' ? 1 + .5 * hyp(this.land.sx[i], this.land.sz[i]) : hyp(this.land.sx[i], this.land.sz[i]) > STEEP ? 3 : 1); }
  // The cells touching a line on one side of it (side 1 or -1).
  beside(c, k, side) { const a = c[Math.max(0, k - 2)], b = c[Math.min(c.length - 1, k + 2)], dx = b % G - a % G, dz = Math.floor(b / G) - Math.floor(a / G), o = []; for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const m = (-dz * x + dx * z) * side / (hyp(dx, dz) || 1) / hyp(x, z); if (m > .6) o.push(c[k] + x + z * G); } return o; }
  // Which side of a burnout to light: the side the fire is expected from, decided once for the whole line.
  sideOf(c) { let v = 0; for (let k = 0; k < c.length; k++) { const e = [1, -1].map(s => { const q = this.beside(c, k, s)[0]; if (q === undefined) return 0; const far = c[k] + (q - c[k]) * 3, i = far > 0 && far < N ? far : q; return Math.min(this.fire.state[i] ? 0 : this.eta[i], 200) + this.fireDist(i) * .5; }); v += clamp(e[1] - e[0], -20, 20); } return v >= 0 ? 1 : -1; }
  // For a line about to be drawn: how long it takes, and from which cell the fire gets there first.
  // Ends drawn close to another line, a road or their own start are joined up, so a small slip never leaves a gap.
  snap(pts) { if (pts.length < 2) return pts; const p = pts.slice(), a = p[0], b = p[p.length - 1], L = this.land, F = this.fire, plan = new Set(); for (const u of this.units) if (u.job?.k === 'line' && !u.out) for (const i of u.job.cells) plan.add(i); let len = 0; for (let i = 1; i < p.length; i++) len += hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (len > 200 && hyp(a[0] - b[0], a[1] - b[1]) < 55) { p.push(a); return p; } if (len < 50) return p; const stop = i => F.line[i] || L.road[i] || L.fuel[i] === NONE || F.state[i] === 2 || plan.has(i); for (const [q, end] of [[a, 0], [b, 1]]) { if (stop(at(...q))) continue; let bd = 44, w = -1; const X = Math.floor(q[0] / CS), Z = Math.floor(q[1] / CS); for (let z = Math.max(0, Z - 3); z <= Math.min(G - 1, Z + 3); z++) for (let x = Math.max(0, X - 3); x <= Math.min(G - 1, X + 3); x++) { const i = z * G + x, d = hyp(cx(i) - q[0], cz(i) - q[1]); if (d < bd && stop(i)) { bd = d; w = i; } } if (w >= 0) end ? p.push([cx(w), cz(w)]) : p.unshift([cx(w), cz(w)]); } return p; }
  plan(u, kind, pts) { const c = this.trace(kind === 'line' ? this.snap(pts) : pts), p = route(at(u.x, u.z), c[0], this.cost(u), 0, 90); let t = p ? p.mins : Infinity, bad = -1, steep = -1; c.forEach((i, k) => { t += this.cutMins(u, i, c[k - 1]); if (bad < 0 && this.etaOf(i) < t + 1) bad = k; if (steep < 0 && u.type === 'dozer' && hyp(this.land.sx[i], this.land.sz[i]) > STEEP) steep = k; }); return { cells: c, mins: t, bad, steep, go: p ? p.mins : Infinity }; }
  source(x, z) { if (!this.wetCells) { this.wetCells = []; for (let i = 0; i < N; i++) if (this.land.water[i] && [1, -1, G, -G].every(o => this.land.water[i + o])) this.wetCells.push(i); } let b = null, bd = 1e9; for (const i of this.wetCells) { const d = hyp(cx(i) - x, cz(i) - z); if (d < bd) { bd = d; b = i; } } return b === null ? null : [cx(b), cz(b)]; }

  // ---- time ----
  step() {
    if (this.over) return; const dt = TICK, f = this.fire; this.t += dt; this.wind = this.windAt(this.t); f.step(dt, this.wind.x, this.wind.z); this.slow = (this.slow || 0) + dt;
    if (this.slow >= 1) { this.slow = 0; f.dryOut(1, 1); this.throwEmbers(); this.checkPlaces(); this.risks(); }
    for (const e of this.embers) { if (e.done) continue; if (this.t >= e.land) { e.done = 1; const i = at(e.x, e.z); if (f.burnable(i) && this.land.fuel[i] !== ROAD && f.wet[i] < .3 && f.slurry[i] < .2 && this.land.damp[i] < .3) { if (f.smoulder(i)) { e.lit = 1; this.once('ember', 'warn', 'An ember has landed ahead of the front. Get someone to it before it spreads.', { x: e.x, z: e.z }); } } } } if (this.embers.length && this.embers[0].done && this.t - this.embers[0].land > 3) this.embers.shift();
    if (this.late.length && this.t >= this.late[0].t) { const s = this.late.shift(); this.spark(s.x, s.z, s.r); this.say('warn', s.text || 'A new fire has started.', { x: s.x, z: s.z }); this.look(); }
    for (const u of this.units) { u.px = u.x; u.pz = u.z; if (!u.out) this.act(u, dt); }
    if (this.next || this.t - this.etaAt >= 3) this.glance(); this.finish();
  }
  throwEmbers() { const w = this.wind, far = emberReach(w.spd); if (!far) return; const f = this.fire, r = this.r; for (const i of f.live) { const h = f.flame(i); if (h < EMBER_HEAT || this.fuelAt(i) < BRUSH) continue; if (r() > .0014 * (h / .8) * (1 + (w.spd - 18) / 14)) continue; const d = 34 + (far - 34) * r() ** 1.5, a = Math.atan2(w.z, w.x) + r.range(-.22, .22), x = cx(i) + Math.cos(a) * d, z = cz(i) + Math.sin(a) * d; if (x < 0 || z < 0 || x >= W || z >= W) continue; this.embers.push({ x0: cx(i), z0: cz(i), x, z, t: this.t, land: this.t + .8 + d / 120, d }); } }
  fuelAt(i) { return this.land.fuel[i]; }
  risks() { const f = this.fire; for (const u of this.units) { if (u.out || KINDS[u.type].air) { u.risk = 0; continue; } const i = at(u.x, u.z), e = f.state[i] === 2 || this.land.fuel[i] === NONE && !this.hotNear(u, 40) && !(this.eta[i + 1] < WATCH || this.eta[i - 1] < WATCH) ? Infinity : f.state[i] === 1 ? 0 : Math.min(this.etaOf(i), ...[1, -1, G, -G].map(o => f.state[i + o] === 0 ? this.etaOf(i + o) : Infinity)); u.eta = e; const fierce = this.fierce(i); const was = u.risk; u.risk = e < LEAVE && fierce > .3 ? 2 : e < WATCH && fierce > .3 ? 1 : 0; if (u.risk < 2) { if (!u.path && !u.fleeing) u.warned = null; } else if (was < 2) u.warned ??= this.t; if (u.risk === 2 && was < 2 && !u.fleeing && !u.safe) this.say('danger', `${u.name}: fire reaches us in ${Math.max(1, Math.round(e))} min.`, { u: u.id, x: u.x, z: u.z }); } }
  fierce(i) { let m = 0; const o = {}; for (const q of [0, 1, -1, G, -G]) { const j = i + q; if (!FUEL[this.land.fuel[j]] || this.fire.state[j] === 2 || this.fire.line[j]) continue; this.fire.pace(j, this.wind.x, this.wind.z, o); m = Math.max(m, o.r * FUEL[this.land.fuel[j]].heat / 11); } return m; }
  hotNear(u, R) { const f = this.fire, x0 = Math.floor((u.x - R) / CS), x1 = Math.floor((u.x + R) / CS), z0 = Math.floor((u.z - R) / CS), z1 = Math.floor((u.z + R) / CS); let m = 0; for (let z = Math.max(0, z0); z <= Math.min(G - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(G - 1, x1); x++) { const i = z * G + x; if (f.state[i] === 1 && hyp(cx(i) - u.x, cz(i) - u.z) <= R) m = Math.max(m, f.flame(i)); } return m; }
  checkPlaces() {
    const f = this.fire; this.hectares = f.burned * CS * CS / 1e4;
    for (const p of this.places) { let lost = 0;
      if (p.kind === 'grove') { for (const i of p.cells) if (f.state[i]) lost++; p.left = 1 - lost / p.cells.length; if (lost) this.once('g' + p.id, 'warn', `${p.name} is burning.`, { x: p.x, z: p.z }); }
      else { for (const h of p.houses) { if (f.state[h.i]) { lost++; if (!h.lost) { h.lost = 1; if (h.folk) { this.lostPeople += h.folk; p.people -= h.folk; p.dead = (p.dead || 0) + h.folk; this.say('loss', `${h.folk} ${h.folk === 1 ? 'person was' : 'people were'} caught at ${p.name}.`, { x: h.x, z: h.z }); h.folk = 0; } else this.say('burn', `A building is burning at ${p.name}.`, { x: h.x, z: h.z }); } } } p.left = 1 - lost / p.houses.length; }
      p.eta = Infinity; for (const i of p.cells || p.houses.map(h => h.i)) if (!f.state[i]) p.eta = Math.min(p.eta, this.etaOf(i)); if (p.people && p.eta < 30) this.once('e' + p.id, 'warn', `Fire could reach ${p.name} in ${Math.max(1, Math.round(p.eta))} min. ${p.people} people are still there.`, { x: p.x, z: p.z });
    }
  }
  get value() { let a = 0, b = 0; for (const p of this.places) { a += p.value * (p.left ?? 1); b += p.value; } return b ? a / b : 1; }
  finish() {
    if (this.t > this.len) return this.end('time'); if (this.t > 8 && !this.late.length && !this.embers.some(e => !e.done) && this.eta.grew === 0) { if (this.calmV !== this.version) { this.calmV = this.version; this.calm = (this.calm || 0) + 1; if (this.calm > 2) this.end('held'); } } else if (this.eta.grew) this.calm = 0;
  }
  end(why) { this.slow = 0; this.checkPlaces(); this.over = this.result(why); this.say('end', ''); }
  result(why) { const v = this.value, crews = this.units.filter(u => u.out === 'lost').length, hurt = this.units.filter(u => u.out === 'hurt').length, d = this.def, win = !this.lostPeople && v >= (d.pass ?? .5); let stars = win ? v >= (d.gold ?? .95) ? 3 : v >= (d.silver ?? .8) ? 2 : 1 : 0; if (crews) stars = Math.min(stars, 1); else if (hurt) stars = Math.min(stars, 2); return { why, win, stars, value: v, people: this.lostPeople, stranded: this.places.reduce((a, p) => a + p.people, 0), crews, hurt, teams: this.units.filter(u => u.out).map(u => [u.name, u.out, ...u.how]), hectares: Math.round(this.hectares), t: this.t }; }

  // ---- what each unit does ----
  act(u, dt) {
    const K = KINDS[u.type]; if (u.type === 'heli') return this.fly(u, dt); if (u.type === 'tanker') return this.tank(u, dt); u.spray = null; if (this.harm(u, dt)) return;
    // A team that was pulled out keeps itself safe: it moves again if the fire turns towards it.
    if (u.safe && this.t > (u.lookT || 0)) { u.lookT = this.t + 2; if (u.path ? u.path.slice(u.pi + 1).some(i => this.fire.flame(i) > .12) || !this.keeps(u.path[u.path.length - 1]) : u.risk || this.hotNear(u, 40)) { const e = this.pullOut(u, 1); if (e && u.risk === 2) this.once('trap' + u.id + Math.floor(this.t / 8), 'danger', e, { u: u.id, x: u.x, z: u.z }); } }
    // Crews don't wait to be burned: when flames are on top of them they run for burned or bare ground, if there is any.
    if (!u.fleeing && u.type !== 'x' && this.hotNear(u, 30) > (u.job?.lit ? .7 : .42) && this.fire.state[at(u.x, u.z)] !== 2) this.flee(u);
    // Standing idle, they leave before a fierce fire arrives.
    if (!u.fleeing && !u.job && !u.path && u.eta < 2 && this.fire.state[at(u.x, u.z)] !== 2 && this.fierce(at(u.x, u.z)) > .6 && this.t > (u.nag || 0)) { u.nag = this.t + 3; this.flee(u); }
    if (u.path) { this.move(u, dt); if (u.path) return; if (u.fleeing) { u.fleeing = 0; u.state = u.safe ? 'In a safe spot' : 'Waiting'; } if (u.job?.k === 'go') u.job = null; }
    if (u.job && (u.job.k === 'line' || u.job.k === 'burn')) return this.work(u, dt);
    if (u.type === 'van') return this.evacuate(u, dt); if (!u.safe && this.catchEmber(u)) return; if (K.reach) this.fight(u, dt); else u.state = 'Waiting'; if (u.safe && /Waiting|On guard/.test(u.state)) u.state = 'In a safe spot';
  }
  move(u, dt) { const K = KINDS[u.type]; u.state = u.fleeing ? 'Pulling out' : 'On the way'; let left = dt; const c = this.cost(u); while (left > 1e-6 && u.path) { const i = u.path[u.pi + 1] ?? u.path[u.pi]; if (this.fire.flame(i) > .3 && i !== at(u.x, u.z)) { const g = u.path[u.path.length - 1], p = u.fleeing ? null : route(at(u.x, u.z), g, c, 0, 90); if (p) { u.path = p; u.pi = 0; if (p.length < 2) { u.path = null; } continue; } if (u.safe) { u.path = null; const e = this.pullOut(u, 1); if (!e) return; } u.path = null; u.fleeing = 0; if (u.job) { this.say('note', `${u.name}: fire is across our way. We've stopped.`, { u: u.id, x: u.x, z: u.z }); u.job = null; } return; }
      const X = cx(i), Z = cz(i), d = hyp(X - u.x, Z - u.z), road = this.land.road[i]; const m = c(i); const v = m === Infinity ? K.speed * .5 : 1 / Math.min(m, .4); if (d > .5) u.dir = Math.atan2(X - u.x, Z - u.z); const s = v * left * (u.fleeing ? 1.15 : 1); if (s < d) { u.x += (X - u.x) / d * s; u.z += (Z - u.z) / d * s; return; } u.x = X; u.z = Z; left -= d / v; u.pi++; if (u.pi >= u.path.length - 1) u.path = null; } }
  work(u, dt) {
    const j = u.job, f = this.fire; u.state = j.lit ? 'Lighting the burnout' : j.k === 'burn' ? 'Clearing the edge first' : 'Cutting line'; let left = dt;
    while (left > 0) { const i = j.cells[j.n]; if (i === undefined && j.k === 'burn' && !j.lit) { j.lit = 1; j.n = 0; j.w = 0; j.cells = j.cells.slice().reverse(); continue; } // the edge is ready: walk back along it, lighting
      if (i === undefined) { u.job = null; u.state = 'Waiting'; this.say('done', `${u.name}: ${j.k === 'burn' ? 'burnout lit' : 'line finished'}.`, { u: u.id, x: u.x, z: u.z }); this.next = null; this.soon = 1; this.glance(); return; }
      if (f.flame(i) > .3) { u.job = null; this.say('note', `${u.name}: fire reached our line. We've stopped.`, { u: u.id, x: u.x, z: u.z }); return; }
      const prev = j.cells[j.n - 1], need = j.lit ? CS / 55 : this.cutMins(u, i, prev), d = Math.min(left, need - j.w); j.w += d; left -= d; const k = clamp(j.w / need), a = prev ?? at(u.x, u.z), X = lerp(cx(a), cx(i), k), Z = lerp(cz(a), cz(i), k); if (hyp(X - u.x, Z - u.z) > .3) u.dir = Math.atan2(X - u.x, Z - u.z); u.x = X; u.z = Z;
      if (j.w >= need - 1e-6) { j.w = 0; if (j.lit) { // light the ground beside the finished piece of line, on the side the fire will come from
          for (const q of this.beside(j.cells, j.n, -j.side)) if (f.burnable(q) && this.land.fuel[q] < HOUSE && f.light(q, .22)) { u.lit = 1; } }
        else if (this.land.fuel[i] !== NONE && this.land.fuel[i] !== HOUSE && f.state[i] !== 2) { if (f.state[i] === 1) f.douse(i); f.line[i] = u.type === 'dozer' ? 2 : 1; }
        j.n++; } }
  }
  // Embers still smouldering on the ground, with the minutes left before each one spreads.
  get spots() { const f = this.fire, o = []; for (const i of f.live) if (f.born[i] > this.t) o.push({ i, x: cx(i), z: cz(i), left: f.born[i] - this.t }); return o; }
  // A crew or engine with nothing to do goes to an ember that lands within 170 m, if it can get there in time.
  catchEmber(u) { if (u.type !== 'crew' && u.type !== 'engine' || u.job || u.type === 'engine' && u.dryT || this.t < (u.look || 0)) return false; u.look = this.t + .6; let b = null, bd = 170; for (const s of this.spots) { const d = hyp(s.x - u.x, s.z - u.z); if (d < bd && d > KINDS[u.type].reach * .8 && !this.units.some(v => v !== u && v.job?.spot === s.i)) { bd = d; b = s; } } if (!b) return false; const c = this.cost(u), near = [1, -1, G, -G].map(o => b.i + o).filter(i => c(i) < Infinity && this.fire.state[i] !== 1); if (!near.length) return false; const p = route(at(u.x, u.z), near[0], c, 0, b.left); if (!p || p.mins > b.left - .5) return false; u.path = p; u.pi = 0; u.job = { k: 'go', x: b.x, z: b.z, mins: p.mins, spot: b.i }; u.state = 'Going to an ember'; return true; }
  fight(u, dt) {
    const K = KINDS[u.type], f = this.fire; if (u.type === 'engine' && u.water <= 0) u.dryT = 1; if (u.type === 'engine' && u.dryT) { u.water = Math.min(K.tank, u.water + dt * (this.land.road[at(u.x, u.z)] ? 14 : 9)); u.state = 'Refilling'; if (u.water >= K.tank) u.dryT = 0; else return; }
    u.tick = (u.tick || 0) + dt; let b = -1, bs = -1; const R = K.reach, x0 = Math.floor(u.x / CS), z0 = Math.floor(u.z / CS), q = Math.ceil(R / CS); let hard = 0; const crowd = 1;
    for (let z = z0 - q; z <= z0 + q; z++) for (let x = x0 - q; x <= x0 + q; x++) { if (x < 0 || z < 0 || x >= G || z >= G) continue; const i = z * G + x; if (f.state[i] !== 1) continue; const d = hyp(cx(i) - u.x, cz(i) - u.z); if (d > R) continue; const h = f.flame(i); if (h > K.flames) { hard = 1; continue; } let open = 0; for (const o of [1, -1, G, -G]) if (f.burnable(i + o)) open++; const s = open * 2 + (this.land.fuel[i] === HOUSE ? 6 : 0) - d / R + (f.t < f.born[i] ? 4 : f.t - f.born[i] < 5 ? 2 : 0); if (open + (this.land.fuel[i] === HOUSE) && s > bs) { bs = s; b = i; } }
    if (b < 0) { u.state = hard ? 'Flames too big to approach' : 'On guard'; u.work = 0; if (u.type === 'engine' && !hard) u.water = Math.min(K.tank, u.water + dt * 3); if (u.type === 'engine' && hard) this.soak(u, dt); return; }
    u.state = 'Putting out flames'; u.spray = b; u.dir = Math.atan2(cx(b) - u.x, cz(b) - u.z); u.work += dt * K.rate * (1.25 - f.flame(b) / K.flames * .7); if (u.type === 'engine') { u.water -= dt * 5; } if (u.work >= 1) { u.work = 0; f.douse(b); if (u.type === 'engine') for (const o of [1, -1, G, -G]) f.wet[b + o] = Math.min(1, f.wet[b + o] + .5); }
  }
  fireDist(i) { let b = 1e9; const x = i % G, z = Math.floor(i / G), L = this.fire.live, st = L.length > 400 ? 3 : 1; let any = 1e9; for (let k = 0; k < L.length; k += st) { const d = hyp(L[k] % G - x, Math.floor(L[k] / G) - z); if (d < any) any = d; if (d < b && this.fire.t - this.fire.born[L[k]] > 3) b = d; } return b < 1e9 ? b : any < 1e9 ? any : 0; }
  soak(u, dt) { u.water -= dt * 4; const R = KINDS.engine.reach, f = this.fire; for (let i = 0; i < N; i++) if (f.state[i] === 0 && hyp(cx(i) - u.x, cz(i) - u.z) < R * .75) f.wet[i] = Math.min(1, f.wet[i] + dt * .3); u.state = 'Soaking the ground'; }
  evacuate(u, dt) { let p = null; for (const q of this.places) if (q.people && hyp(q.x - u.x, q.z - u.z) < Math.max(KINDS.van.reach, (q.r || 90) + 20)) p = q; if (!p) { u.state = 'Waiting'; u.at = null; return; } u.state = `Evacuating ${p.name}`; u.at = p.id; u.load += dt * 7; while (u.load >= 1 && p.people > 0) { u.load--; const h = p.houses.filter(h => h.folk).sort((a, b) => this.eta[a.i] - this.eta[b.i])[0]; if (!h) break; h.folk--; p.people--; this.safe++; } if (!p.people) this.say('good', p.dead ? `Everyone left at ${p.name} is out.` : `Everyone is out of ${p.name}.`, { x: p.x, z: p.z }); }
  safeCell(i) { const f = this.fire; return f.state[i] === 2 || !this.hotNear({ x: cx(i), z: cz(i) }, 50) && this.eta[i] > 40 && [1, -1, G, -G].every(o => !(this.eta[i + o] < 25)); }
  flee(u) { const p = route(at(u.x, u.z), i => this.safeCell(i), this.cost(u), 0, 12); if (!p || p.length < 2) { this.once('trap' + u.id + Math.floor(this.t / 6), 'danger', `${u.name}: we're cut off!`, { u: u.id, x: u.x, z: u.z }); return; } u.path = p; u.pi = 0; u.job = null; u.fleeing = 1; this.say('danger', `${u.name} is pulling out.`, { u: u.id, x: u.x, z: u.z }); }
  keeps(i) { return this.fire.state[i] === 2 || !this.fire.state[i] && this.etaOf(i) > 40; }
  // Pulling out goes to ground that stays safe: burned out and cooled, or well away from anything the forecast reaches. Burned ground is preferred, because the forecast can be wrong.
  black(i) { return this.fire.state[i] === 2 && !this.hotNear({ x: cx(i), z: cz(i) }, 45); }
  clear(i) { if (this.fire.state[i] === 1) return false; const now = this.t - this.etaAt; for (let z = -4; z <= 4; z += 2) for (let x = -4; x <= 4; x += 2) if (this.eta[i + x + z * G] - now < 90) return false; return !this.hotNear({ x: cx(i), z: cz(i) }, 90); }
  // The quickest way there that the fire does not reach first.
  wayOut(u, goal, limit) { const c = this.cost(u), shut = new Set(), a = at(u.x, u.z); for (let n = 0; n < 5; n++) { const q = i => shut.has(i) ? Infinity : c(i), p = route(a, goal, q, 0, limit); if (!p) return null; let m = 0, bad = 0; for (let k = 1; k < p.length; k++) { const i = p[k]; m += c(i) * hyp(cx(i) - cx(p[k - 1]), cz(i) - cz(p[k - 1])); if (!this.fire.state[i] && this.etaOf(i) < m + 1 && k > 1) { shut.add(i); bad = 1; } } if (!bad) return p; } return null; }
  refuge(u) { const b = this.wayOut(u, i => this.black(i), 45), c = this.wayOut(u, i => this.clear(i), 60); if (b && (!c || b.mins < c.mins + 8)) return b; return c || route(at(u.x, u.z), i => this.safeCell(i), this.cost(u), 0, 60); }
  pullOut(u, again) { if (u.out || KINDS[u.type].air) return null; const p = this.refuge(u), j = u.job; if (!p) return `${u.name}: no safe way out!`; const left = j?.cells && !j.lit && j.n < j.cells.length ? Math.round(j.n / j.cells.length * 100) : -1; u.safe = 1; u.lookT = this.t + 2; if (p.length < 2) { u.job = u.path = null; u.fleeing = 0; u.state = 'In a safe spot'; if (!again) this.say('note', `${u.name} stopped. They are in a safe spot.`, { u: u.id, x: u.x, z: u.z }); return null; } const e = p[p.length - 1]; u.path = p; u.pi = 0; u.job = { k: 'go', x: cx(e), z: cz(e), mins: p.mins }; u.fleeing = 1; this.say('note', again ? `${u.name} is moving to safer ground.` : `${u.name} is pulling out to ${this.fire.state[e] === 2 ? 'burned' : 'clear'} ground, about ${Math.max(1, Math.round(p.mins))} min.${left >= 0 ? ` Their line is left ${left}% done.` : ''}`, { u: u.id, x: cx(e), z: cz(e) }); return null; }
  // What happened, and what would have prevented it.
  cause(u) { const n = u.warned == null ? null : Math.round(this.t - u.warned), what = u.fleeing ? 'on their way out' : u.job?.lit ? 'lighting a burnout' : u.job?.cells && !u.path ? 'cutting line' : u.path ? 'on the move' : /flames/i.test(u.state) ? 'fighting flames' : 'standing by'; return [`Fire caught them ${what}${n > 0 ? `, ${n} min after their warning` : ''}.`, u.fleeing ? n > 2 ? 'Pull out as soon as the warning comes.' : 'Send them earlier, or work further from the fire.' : n > 0 ? 'Pull out when the warning comes.' : u.path ? 'Check the forecast before sending them close to the fire.' : 'Keep them further back when flames are high.']; }
  harm(u, dt) {
    const i = at(u.x, u.z), h = Math.max(this.fire.flame(i), this.hotNear(u, 19) * .75), K = KINDS[u.type]; if (h > .3) { u.hurt += dt * (h - .12) * .55 / K.tough; u.worst = Math.max(u.worst || 0, h); } else u.hurt = Math.max(0, u.hurt - dt * .1);
    if (u.hurt < 1) return false; u.out = u.worst > .8 ? 'lost' : 'hurt'; u.how = this.cause(u); u.path = u.job = null; u.state = u.out === 'lost' ? 'Lost' : 'Out, injured'; this.say(u.out === 'lost' ? 'loss' : 'danger', u.out === 'lost' ? `We've lost contact with ${u.name}. ${u.how[0]}` : `${u.name} is hurt and out for today. ${u.how[0]}`, { u: u.id, x: u.x, z: u.z }); return true;
  }
  toward(u, x, z, v, dt) { const d = hyp(x - u.x, z - u.z), s = v * dt; if (d > 1) { const a = Math.atan2(x - u.x, z - u.z); u.dir += wrap(a - u.dir) * Math.min(1, dt * 4); } if (s >= d) { u.x = x; u.z = z; return true; } u.x += (x - u.x) / d * s; u.z += (z - u.z) / d * s; return false; }
  fly(u, dt) {
    const j = u.job; if (!j) { u.state = 'Hovering'; return; } const f = this.fire;
    if (u.phase === 'fill') { u.src ||= this.source(lerp(u.x, j.x, .5), lerp(u.z, j.z, .5)); u.state = 'Going for water'; if (this.toward(u, ...u.src, KINDS.heli.speed, dt)) { u.state = 'Filling'; u.dip = (u.dip || 0) + dt; if (u.dip > 1.6) { u.dip = 0; u.load = 1; u.phase = 'drop'; u.src = null; } } return; }
    if (!u.aim || this.t - u.aimT > 1) { let b = -1, bs = 0; for (const i of f.live) { const d = hyp(cx(i) - j.x, cz(i) - j.z); if (d > 110) continue; let open = 0; for (const o of [1, -1, G, -G]) if (f.burnable(i + o)) open++; if (!open) continue; const s = 3 - d / 60 + f.flame(i) + open * .3; if (s > bs) { bs = s; b = i; } } u.aim = b >= 0 ? [cx(b), cz(b)] : [j.x, j.z]; u.aimT = this.t; }
    u.state = 'Bringing water'; if (this.toward(u, u.aim[0], u.aim[1], KINDS.heli.speed * .85, dt)) { this.splash(u.x, u.z); u.load = 0; u.phase = 'fill'; u.aim = null; }
  }
  splash(x, z) { const f = this.fire; let n = 0; for (let i = 0; i < N; i++) { const d = hyp(cx(i) - x, cz(i) - z); if (d > DROP_R) continue; f.wet[i] = Math.min(1, f.wet[i] + 1); if (f.state[i] === 1) { if (f.flame(i) < .85) { f.douse(i); n++; } else { f.hot[i] *= .45; } } } this.say('splash', '', { x, z, n }); }
  tank(u, dt) {
    const j = u.job, S = KINDS.tanker.speed; if (!j) { u.gone = 1; u.state = this.t < u.ready ? 'Reloading' : 'Ready'; if (this.t >= u.ready && u.told === 0) { u.told = 1; this.say('note', `${u.name} is ready.`, { u: u.id }); } return; } u.gone = 0; const s0 = j.s; j.s += S * dt; u.x = j.a[0] + j.ux * j.s; u.z = j.a[1] + j.uz * j.s; if (s0 < -890) { u.px = u.x; u.pz = u.z; } u.dir = Math.atan2(j.ux, j.uz); u.state = j.s < 0 ? 'Lining up' : 'Dropping';
    for (let s = Math.max(0, s0); s <= Math.min(j.d, j.s); s += 5) for (const w of [-12, 0, 12]) { const i = at(clamp(j.a[0] + j.ux * s - j.uz * w, 1, W - 1), clamp(j.a[1] + j.uz * s + j.ux * w, 1, W - 1)); this.fire.slurry[i] = 1; if (this.fire.state[i] === 1 && this.fire.flame(i) < .9) this.fire.douse(i); }
    u.dropping = j.s > 0 && j.s < j.d; if (j.s > j.d + 1300) { u.job = null; u.told = 0; u.dropping = 0; this.strips.push(j); this.next = null; this.soon = 1; this.glance(); }
  }
}
