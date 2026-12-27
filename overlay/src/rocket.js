import * as THREE from 'three';
import { Earth } from './earth.js';
import { BURNS, motion } from './flight.js';

// 機体は公表寸法（全長約18m、直径1.35m、フェアリング径1.5m）に合わせた概略形状。段の長さは推定。
const R = 0.675, PARTS = { s1: [0, 9.4], s2: [9.4, 12.6], s3: [12.6, 14.2], pbs: [14.2, 14.9], fairing: [14.5, 18] };
const std = (color, rough = 0.55, metal = 0.1, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...o });
const WHITE = std(0xe9ebec), DARK = std(0x23272c, 0.7), METAL = std(0x8e959c, 0.35, 0.8), GOLD = std(0xb98a3c, 0.4, 0.6),
  INNER = std(0xc9c2ae, 0.8, 0, { side: THREE.DoubleSide }), PANEL = std(0x1b2f63, 0.3, 0.4);

const cyl = (r0, r1, y0, y1, mat, seg = 64) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg), mat); m.position.y = (y0 + y1) / 2; return m;
};
const nozzle = (r, len, y) => {
  const p = []; for (let i = 0; i <= 16; i++) { const s = i / 16; p.push(new THREE.Vector2(r * (0.32 + 0.68 * Math.sqrt(s)), y - len * s)); }
  return new THREE.Mesh(new THREE.LatheGeometry(p, 48), std(0x3a3d40, 0.5, 0.6, { side: THREE.DoubleSide }));
};
function plume(len, r) {
  const g = new THREE.Group();
  const layer = (l, w, c0, c1, power) => {
    const geo = new THREE.CylinderGeometry(r * 0.85, w, l, 40, 24, true); geo.translate(0, -l / 2, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { a: { value: new THREE.Color(c0) }, b: { value: new THREE.Color(c1) }, gain: { value: power }, len: { value: l } },
      vertexShader: 'varying float s; varying vec3 n, v; uniform float len; void main(){ s = -position.y/len; vec4 p = modelViewMatrix*vec4(position,1.); n = normalMatrix*normal; v = -p.xyz; gl_Position = projectionMatrix*p; }',
      fragmentShader: 'varying float s; varying vec3 n, v; uniform vec3 a,b; uniform float gain; void main(){ float f = abs(dot(normalize(n),normalize(v))); gl_FragColor = vec4(mix(a,b,s)*gain*pow(f,2.2)*pow(1.-s,1.7)*smoothstep(0.,.05,s), 1.); }',
    });
    g.add(new THREE.Mesh(geo, mat));
  };
  layer(len, r * 5.5, '#ff9a4a', '#7a2f10', 0.42); layer(len * 0.55, r * 2.6, '#ffd9a0', '#ff7a2a', 0.8); layer(len * 0.22, r * 1.2, '#ffffff', '#ffd9a0', 1.3);
  return g;
}

function fairingHalf(side) {
  const p = [new THREE.Vector2(R, 14.3), new THREE.Vector2(0.75, 14.75), new THREE.Vector2(0.75, 16.3)];
  for (let i = 1; i <= 14; i++) { const s = i / 14; p.push(new THREE.Vector2(0.75 * Math.sqrt(Math.max(1 - s ** 1.9, 0)), 16.3 + 1.7 * s)); }
  const g = new THREE.Group(), a = side > 0 ? 0 : Math.PI;
  g.add(new THREE.Mesh(new THREE.LatheGeometry(p, 40, a, Math.PI), WHITE));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(p.map((q) => new THREE.Vector2(Math.max(q.x - 0.03, 0), q.y - 0.02)), 40, a, Math.PI), INNER));
  return g;
}

export class RocketView {
  constructor() {
    this.earth = new Earth();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.5, 4000);
    this.sun = new THREE.DirectionalLight(0xfff1de, 3.4); this.fill = new THREE.HemisphereLight(0x7f9fc8, 0x3b6390, 1.3);
    this.scene.add(this.sun, this.sun.target, this.fill);
    this.body = new THREE.Group(); this.scene.add(this.body);
    const G = (...m) => { const g = new THREE.Group(); g.add(...m); this.body.add(g); return g; };
    const ring = (y) => cyl(R + 0.012, R + 0.012, y - 0.04, y + 0.04, METAL);
    this.s1 = G(cyl(R, R, 0.5, 8.7, WHITE), cyl(R, R, 8.7, 9.4, DARK), cyl(R, R, 0, 0.5, DARK), ring(3.2), ring(6), nozzle(0.5, 0.9, 0.05));
    this.s2 = G(cyl(R, R, 9.9, 12.1, WHITE), cyl(R, R, 12.1, 12.6, DARK), cyl(R * 0.9, R, 9.4, 9.9, DARK), nozzle(0.42, 0.9, 9.5));
    this.s3 = G(cyl(R * 0.94, R * 0.94, 12.9, 13.9, WHITE), cyl(R * 0.8, R * 0.94, 12.6, 12.9, METAL), cyl(R * 0.94, R, 13.9, 14.2, DARK), nozzle(0.32, 0.6, 12.65));
    this.pbs = G(cyl(R, R, 14.2, 14.6, GOLD), cyl(R * 0.7, R * 0.5, 14.6, 14.95, METAL), nozzle(0.12, 0.25, 14.2));
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.55), GOLD); box.position.y = 15.35;
    this.sat = G(box);
    this.wings = [-1, 1].map((s) => { const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.55, 1.2), PANEL); w.position.set(0, 15.35, s * 0.9); this.sat.add(w); return w; });
    this.halves = [1, -1].map((s) => { const h = fairingHalf(s); this.body.add(h); return h; });
    this.flames = [plume(16, 0.5), plume(13, 0.45), plume(10, 0.34)];
    [-0.8, 8.65, 12.1].forEach((y, i) => { this.flames[i].position.y = y; this.body.add(this.flames[i]); });
  }

  // 前・上・右 の座標。機体の軸は +y を飛行方向へ倒す
  render(renderer, t, { width, height, x = 0, y = 0, inset = false }) {
    const m = motion(t), drift = (t0, v, max = 40) => { const a = t - t0; return a <= 0 ? 0 : a > max ? null : v * a * Math.min(1, 0.35 + a * 0.12); };
    const place = (g, s, spin, axis = 'z') => { g.visible = s !== null; if (s === null) return; g.position.set(0, -s, 0); g.rotation.set(0, 0, 0); g.rotation[axis] = spin; };
    const d1 = drift(140, 3.2), d2 = drift(279, 3), d3 = drift(470, 2);
    place(this.s1, d1, (d1 ?? 0) * 0.0022); place(this.s2, d2, (d2 ?? 0) * -0.004); place(this.s3, d3, (d3 ?? 0) * 0.005);
    const f = t - 158;
    this.halves.forEach((h, i) => {
      const s = i ? -1 : 1; h.visible = f < 25; h.position.set(0, 0, 0); h.rotation.set(0, 0, 0);
      // 根元を軸に開いてから離れる
      if (f > 0) { const o = Math.min(f * 0.35, 1.2) ; h.rotation.x = s * o * 0.9; h.position.set(0, -f * 0.9 + (1 - Math.cos(o * 0.9)) * 14.3, s * (f * 1.2 - Math.sin(o * 0.9) * 14.3)); }
    });
    const q = t - 3233; this.sat.position.y = q > 0 ? q * 0.45 : 0; this.sat.rotation.y = q > 0 ? q * 0.05 : 0;
    const open = Math.min(Math.max((q - 4) / 4, 0), 1); this.wings.forEach((w, i) => { w.scale.z = 0.12 + 0.88 * open; w.position.z = (i ? 1 : -1) * (0.3 + 0.6 * w.scale.z); });
    this.flames.forEach((g, i) => {
      const b = BURNS[i], on = t >= b.from && t < b.to; g.visible = on;
      if (on) { const k = 1 + 0.04 * Math.sin(t * 61) + 0.03 * Math.sin(t * 97), grow = 1 + Math.min(m.h / 90, 1) * 0.7; g.scale.set(grow, k * Math.min((t - b.from) * 1.4 + 0.2, 1), grow); }
    });
    // 残っている機体の中心を画面に置く
    const lerp = (a, b, s) => a + (b - a) * Math.min(Math.max(s, 0), 1), ease = (s) => { s = Math.min(Math.max(s, 0), 1); return s * s * (3 - 2 * s); };
    let c = 8.4, size = inset ? 27 : 23;
    c = lerp(c, 11.5, ease((t - 143) / 9)); size = lerp(size, 16, ease((t - 147) / 8));
    c = lerp(c, 13, ease((t - 283) / 12)); size = lerp(size, 11, ease((t - 283) / 12));
    c = lerp(c, 14.8, ease((t - 473) / 12)); size = lerp(size, 6.5, ease((t - 473) / 12));
    if (q > 0) { c += q * 0.2; size += q * 0.25; }
    this.body.rotation.z = m.pitch - Math.PI / 2;
    const axis = new THREE.Vector3(Math.cos(m.pitch), Math.sin(m.pitch), 0);
    this.body.position.copy(axis).multiplyScalar(-c);
    // 進行方向の斜め前から振り返り、後ろに日本が見える向き
    const a = (inset ? 0.62 : 0.80) + Math.sin(t * 0.012) * 0.22, tilt = 0.30 + 0.12 * Math.min(m.h / 200, 1);
    const cam = this.camera, dist = (size / 2) / Math.tan((cam.fov * Math.PI) / 360) / (inset ? 0.9 : 1);
    cam.position.set(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)).multiplyScalar(dist);
    cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.aspect = width / height;
    if (inset) cam.clearViewOffset(); else cam.setViewOffset(width, height, width * 0.07, height * 0.09, width, height);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    renderer.setViewport(x, y, width, height); renderer.setScissor(x, y, width, height); renderer.setScissorTest(true);
    renderer.autoClear = false; renderer.clear();
    const s = this.earth.render(renderer, cam, m.d, m.h);
    this.sun.position.copy(s).multiplyScalar(100); this.sun.intensity = 3.4 * Math.min(Math.max(s.y * 6 + 1.6, 0.6), 1);
    renderer.clearDepth(); renderer.render(this.scene, cam);
  }
}
