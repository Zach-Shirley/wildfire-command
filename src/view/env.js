// Light, sky, haze and the shader code every material shares, so the whole scene sits in one air.
import * as THREE from '../../vendor/three.module.js';
import { clamp, lerp, smooth, noise } from '../sim/util.js';
import { W } from '../sim/land.js';
const C = h => new THREE.Color(h), V = (x, y, z) => new THREE.Vector3(x, y, z), tex = () => ({ value: null });
export const U = {
  uT: { value: 0 }, uSun: { value: V(0, 1, 0) }, uSunCol: { value: C('#fff') }, uHor: { value: C('#fff') }, uZen: { value: C('#fff') }, uGlowCol: { value: C('#000') }, uFog: { value: .0001 }, uDay: { value: 1 }, uSmokeSky: { value: 0 }, uWind: { value: V(1, 0, 0) },
  uN: tex(), uA: tex(), uB: tex(), uG: tex(), uF: tex(), uP: tex(), uE: tex(), uFlick: { value: 1 }, uCast: { value: 0 }, uCastT: { value: 0 }, uFar: { value: 1 }, uNear: { value: 0 },
};
export const GLSL = `
uniform float uT,uFog,uDay,uSmokeSky,uFlick,uCast,uCastT,uNear; uniform vec3 uSun,uSunCol,uHor,uZen,uGlowCol,uWind; uniform sampler2D uN,uA,uB,uG,uF,uP,uE;
vec4 nz(vec2 p){ return texture2D(uN,p); }
vec2 muv(vec2 p){ return p/${W.toFixed(1)}; }
vec3 skyCol(vec3 d){ float y=max(d.y,0.); vec3 c=mix(uHor,uZen,1.-exp(-y*4.2)); float s=max(dot(d,uSun),0.); c+=uGlowCol*(pow(s,4.)*.5*exp(-y*4.)+pow(s,40.)*.7); return mix(c,vec3(.30,.17,.12)*(.25+uDay),uSmokeSky*exp(-y*2.2)*.55); }
float fireGlow(vec2 p){ vec2 u=muv(p); if(u.x<-.2||u.y<-.2||u.x>1.2||u.y>1.2) return 0.; return texture2D(uG,u).r; }`;
export const HAZE = `{ vec3 vd=vWP-cameraPosition; float ds=length(vd); vec3 fd=vd/max(ds,.001); float f=1.-exp(-pow(ds*uFog,1.25)); f*=mix(1.,.55,smoothstep(0.,420.,vWP.y)); fd.y=max(fd.y,.012); vec3 hz=skyCol(normalize(fd)); hz+=vec3(1.,.32,.07)*fireGlow(vWP.xz)*.5*(1.-uDay*.75); gl_FragColor.rgb=mix(gl_FragColor.rgb,hz,clamp(f,0.,.97)); }`;
// hooks: decl (both shaders), vdecl, vert (after begin_vertex), wpos (may move wp_), color, emit, end
export function mat(params = {}, hooks = {}) {
  const { std, ...p } = params, m = std ? new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0, ...p }) : new THREE.MeshLambertMaterial(p);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, hooks.uniforms || {});
    sh.vertexShader = 'varying vec3 vWP;\n' + GLSL + (hooks.decl || '') + (hooks.vdecl || '') + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (hooks.vert || '')).replace('#include <project_vertex>', `#include <project_vertex>\n vec4 wp_=vec4(transformed,1.);\n#ifdef USE_INSTANCING\n wp_=instanceMatrix*wp_;\n#endif\n wp_=modelMatrix*wp_; vWP=wp_.xyz;`);
    let f = 'varying vec3 vWP;\n' + GLSL + (hooks.decl || '') + (hooks.fdecl || '') + '\n' + sh.fragmentShader; const add = (k, c) => { if (c) f = f.replace(`#include <${k}>`, `#include <${k}>\n${c}`); };
    add('color_fragment', hooks.color); add('normal_fragment_begin', hooks.norm); add('emissivemap_fragment', (hooks.emit || '') + `\n totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.36,.09)*fireGlow(vWP.xz)*uFlick*${(hooks.lit ?? 2.6).toFixed(1)}*(1.-uDay*.55);`);
    f = f.replace('#include <dithering_fragment>', (hooks.end || '') + HAZE + '\n#include <dithering_fragment>'); sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => (hooks.key || '') + JSON.stringify([hooks.vert, hooks.color, hooks.end, hooks.emit, hooks.lit, hooks.decl]); return m;
}
export function noiseTex() {
  const S = 256, d = new Uint8Array(S * S * 4), tile = (x, y, f, o, s) => { let v = 0, a = .5; for (let i = 0; i < o; i++) { const q = f * 2 ** i, n = (X, Y) => noise(X, Y, s + i), u = x / S * q, w = y / S * q, fx = x / S, fy = y / S; v += a * ((n(u, w) * (1 - fx) + n(u - q, w) * fx) * (1 - fy) + (n(u, w - q) * (1 - fx) + n(u - q, w - q) * fx) * fy); a *= .5; } return v; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = (y * S + x) * 4; d[k] = clamp(.5 + tile(x, y, 4, 4, 3) * .95) * 255; d[k + 1] = clamp(.5 + tile(x, y, 9, 3, 23)) * 255; d[k + 2] = clamp(.5 + tile(x, y, 34, 2, 43) * 1.1) * 255; d[k + 3] = clamp(1 - Math.abs(tile(x, y, 7, 3, 63)) * 2.4) * 255; }
  const n = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.magFilter = THREE.LinearFilter; n.minFilter = THREE.LinearMipmapLinearFilter; n.generateMipmaps = true; n.anisotropy = 4; n.needsUpdate = true; return n;
}
const SKY = { // zenith, horizon, sun glow, light, strength, ambient sky, ambient ground, ambient strength
  late: ['#3f6f9e', '#d9b183', '#ffad58', '#ffe2bf', 3.7, '#8fa9cc', '#6b5138', 1.12],
  gold: ['#4d6690', '#f0a868', '#ff8c3c', '#ffcf9e', 3.6, '#9299c4', '#6a4a34', 1.3],
  dusk: ['#2c2c50', '#c8553a', '#ff5a22', '#ff9a62', 2.9, '#7f70a4', '#523630', 1.25],
  night: ['#080d1f', '#1c2439', '#0a1428', '#a9c0f0', 1.9, '#677ea6', '#33353c', 2.2],
}; for (const k in SKY) SKY[k] = SKY[k].map(v => typeof v === 'string' ? C(v) : v);
const cur = SKY.late.map(v => v.isColor ? v.clone() : v);
export class Env {
  constructor(scene, shadow) {
    U.uN.value ||= noiseTex(); this.sun = new THREE.DirectionalLight('#fff', 2); scene.add(this.sun, this.sun.target); this.hemi = new THREE.HemisphereLight('#fff', '#888', 1); scene.add(this.hemi); this.setShadow(shadow);
    const sky = this.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 20), new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }', fragmentShader: 'varying vec3 vD;' + GLSL + `
      float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      void main(){ vec3 d=normalize(vD); vec3 c=skyCol(d); float night=clamp(1.-uDay*1.6,0.,1.);
        vec2 sp=d.xz/(1.+d.y)*110.; vec2 ip=floor(sp); float st=h21(ip); vec2 o=vec2(h21(ip+3.),h21(ip+7.))*.6+.2; c+=vec3(.8,.88,1.)*step(.95,st)*smoothstep(.09,0.,length(fract(sp)-o))*night*smoothstep(.06,.35,d.y)*(.6+.4*sin(uT*2.+st*90.))*(1.-uSmokeSky*.7);
        float sd=dot(d,uSun); vec3 disc=mix(vec3(.75,.82,1.),vec3(1.,.42,.16)*4.,step(.02,uDay)); c+=disc*smoothstep(.99962,.99985,sd)*mix(1.,2.4,uDay)*(1.-uSmokeSky*.35);
        if(d.y>0.){ vec2 cp=d.xz/(d.y+.16); float n=nz(cp*.05+uT*.0004).r*.6+nz(cp*.021*vec2(1.,3.)+uT*.0006).g*.4; float cv=smoothstep(.5,.78,n)*smoothstep(0.,.16,d.y)*.7; float lit=clamp((n-nz(cp*.05+uT*.0004+uSun.xz*.03).r)*3.+.5,0.,1.); vec3 cc=mix(uHor*.62,uHor*1.1+uGlowCol*.45,lit)+uGlowCol*pow(max(sd,0.),6.)*.7; c=mix(c,cc,cv); }
        gl_FragColor=vec4(c,1.); }` })); sky.frustumCulled = false; sky.renderOrder = 5; scene.add(sky);
  }
  setShadow(px) { const s = this.sun.shadow; this.sun.castShadow = !!px; if (px) { s.mapSize.set(px, px); s.map?.dispose(); s.map = null; s.bias = -.0012; s.normalBias = 1.6; } }
  // clock: minutes after midnight. smoke: 0 to 1, how much of the sky is smoke.
  update(clock, smoke, focus, span, dt) {
    const h = clock / 60 % 24, K = [[0, 'night'], [4.6, 'night'], [6.2, 'dusk'], [7.4, 'gold'], [9, 'late'], [15.2, 'late'], [17.3, 'gold'], [19.4, 'dusk'], [20.7, 'night'], [24, 'night']]; let i = 0; while (h >= K[i + 1][0]) i++; const a = SKY[K[i][1]], b = SKY[K[i + 1][1]], k = smooth(K[i][0], K[i + 1][0], h); for (let q = 0; q < 8; q++) if (a[q].isColor) cur[q].copy(a[q]).lerp(b[q], k); else cur[q] = lerp(a[q], b[q], k);
    const day = clamp(smooth(5.4, 7.5, h) * (1 - smooth(18.8, 20.6, h))), moon = h > 20.1 || h < 5.6; this.day = day; const el = moon ? .62 : Math.max(.045, Math.sin(clamp((h - 5.8) / 14.3) * Math.PI) * .95), az = moon ? 2.2 : lerp(-2.1, .62, clamp((h - 5.8) / 14.3)); U.uSun.value.set(Math.cos(az) * -1, el, Math.sin(az) * -.9).normalize();
    const dim = moon ? smooth(20.1, 20.9, h) + (h < 5.6 ? 1 - smooth(5, 5.6, h) : 0) : 1 - smooth(19.6, 20.1, h) * .9; U.uHor.value.copy(cur[1]); U.uZen.value.copy(cur[0]); U.uGlowCol.value.copy(cur[2]); this.sun.color.copy(cur[3]); this.sun.intensity = cur[4] * clamp(dim, .1, 1) * (1 - smoke * .25); U.uSunCol.value.copy(cur[3]).multiplyScalar(this.sun.intensity * .33); this.hemi.color.copy(cur[5]); this.hemi.groundColor.copy(cur[6]); this.hemi.intensity = cur[7]; U.uDay.value = day; U.uSmokeSky.value = smoke; U.uFog.value = lerp(.000105, .00016, smoke) * (1 + (1 - day) * .15); U.uT.value += dt; U.uFlick.value = .86 + .1 * Math.sin(U.uT.value * 9.1) + .08 * Math.sin(U.uT.value * 23.7 + 1);
    const L = U.uSun.value, s = this.sun; if (s.castShadow) { const q = span / 24, x = Math.round(focus.x / q) * q, z = Math.round(focus.z / q) * q, key = `${x},${z},${span},${Math.round(L.y * 90)},${Math.round(L.x * 60)}`; if (key !== this.key || (this.age = (this.age || 0) + dt) > 1.2) { this.key = key; this.age = 0; s.target.position.set(x, focus.y, z); s.position.set(x + L.x * 3000, focus.y + Math.max(L.y, .16) * 3000, z + L.z * 3000); const c = s.shadow.camera; Object.assign(c, { left: -span, right: span, top: span, bottom: -span, near: 200, far: 6000 }); c.updateProjectionMatrix(); this.redo = true; } } else { s.position.copy(L).multiplyScalar(3000); s.target.position.set(0, 0, 0); }
  }
}
