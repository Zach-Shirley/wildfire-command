// A small kit for building coloured shapes out of simple parts and joining them into one mesh.
import * as THREE from '../../vendor/three.module.js';
const col = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.g = []; }
  // geometry g, colour, position, rotation, scale. glow: 0 to 1, lit from within.
  add(g, c, at = [0, 0, 0], rot = [0, 0, 0], sc = [1, 1, 1], glow = 0, shade) { g = g.index ? g.toNonIndexed() : g; M.compose(new THREE.Vector3(...at), Q.setFromEuler(E.set(...rot)), new THREE.Vector3(...(Array.isArray(sc) ? sc : [sc, sc, sc]))); const h = g.clone().applyMatrix4(M); h.computeVertexNormals && !shade && 0; const P = h.attributes.position, N = h.attributes.normal; col.set(c); for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); const s = shade ? shade(P.getX(i), P.getY(i), P.getZ(i)) : 1; this.c.push(col.r * s, col.g * s, col.b * s); this.g.push(glow); } return this; }
  box(c, w, h, d, at, rot, bevel = 0, glow = 0) { return this.add(bevel ? soft(w, h, d, bevel) : new THREE.BoxGeometry(w, h, d), c, at, rot, 1, glow); }
  tube(c, r0, r1, h, at, rot, seg = 10, glow = 0) { return this.add(new THREE.CylinderGeometry(r1, r0, h, seg), c, at, rot, 1, glow); }
  ball(c, r, at, sc = [1, 1, 1], seg = 8, glow = 0) { return this.add(new THREE.SphereGeometry(r, seg, Math.max(4, seg * .7 | 0)), c, at, [0, 0, 0], sc, glow); }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('glow', new THREE.Float32BufferAttribute(this.g, 1)); g.computeBoundingSphere(); return g; }
}
// A box with its long edges cut back, so it catches the light.
export function soft(w, h, d, b) { const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b; s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.lineTo(w / 2, -y); s.lineTo(w / 2, y); s.lineTo(x, h / 2); s.lineTo(-x, h / 2); s.lineTo(-w / 2, y); s.lineTo(-w / 2, -y); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b * .8, bevelOffset: -b * .8, bevelSegments: 1 }); g.translate(0, 0, -(d - b * 2) / 2); g.deleteAttribute('uv'); return g; }
// A solid shape from a side outline [[z, y], ...], w wide.
export function side(pts, w, b = .06) { const s = new THREE.Shape(); pts.forEach((p, i) => s[i ? 'lineTo' : 'moveTo'](p[0], p[1])); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: w - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }); g.translate(0, 0, -(w - b * 2) / 2); g.rotateY(-Math.PI / 2); return g; }
