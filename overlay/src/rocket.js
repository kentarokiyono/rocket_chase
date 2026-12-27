import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Earth, NOISE, NOISE_GLSL } from './earth.js';
import { BURNS, motion } from './flight.js';

// 外形、継ぎ目、文字の位置はスペースワンの機体図（全長18m、直径1.35m、フェアリング径1.5m）から読み取った。
// 高さはノズル下端からのm。切り離したあとに見える内部の形は推定。
const R = 0.675;
const rng = (s) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const canvas = (w, h, fill) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, w, h); return [c, g]; };

// 塗装面: 継ぎ目、点検口、鋲、汚れを描く。横=周方向、縦=高さ
function skin(len, base, seed, { seams = [], soot = 0, split = false, carbon = false, radius = R, decal = null } = {}) {
  const W = 2048, H = Math.min(4096, Math.round((len / (2 * Math.PI * radius)) * W)), r = rng(seed), px = W / (2 * Math.PI * radius);
  const [c, g] = canvas(W, H, base), [b, k] = canvas(W, H, '#808080'), [q, o] = canvas(W, H, carbon ? '#909090' : '#707070');
  for (let i = 0; i < 260; i++) { // むらと縦のすじ
    const x = r() * W, y = r() * H, w = 20 + r() * 260, h = 60 + r() * 500, a = 0.012 + r() * 0.02, gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${r() < 0.55 ? '60,58,54' : '255,255,255'},${a})`); gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.save(); g.translate(x, y); g.scale(w, h); g.fillStyle = gr; g.fillRect(-1, -1, 2, 2); g.restore(); if (i % 3 === 0) { o.fillStyle = `rgba(${r() < 0.5 ? 255 : 0},${0},0,.04)`; o.fillRect(x, y, w, h); }
  }
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(45,42,38,${0.02 + r() * 0.05})`; g.fillRect(r() * W, r() * H, 1 + r() * 2, 40 + r() * 340); }
  if (carbon) for (let y = 0; y < H; y += 8) for (let x = (y / 8) % 2 ? 8 : 0; x < W; x += 16) { g.fillStyle = 'rgba(255,255,255,.035)'; g.fillRect(x, y, 8, 8); }
  const seam = (y, w = 5) => { g.fillStyle = 'rgba(30,30,32,.55)'; g.fillRect(0, y - w / 2, W, w); k.fillStyle = '#202020'; k.fillRect(0, y - w / 2, W, w); for (let x = 0; x < W; x += 0.055 * px) for (const d of [-0.035, 0.035]) { g.fillStyle = 'rgba(40,40,44,.35)'; g.beginPath(); g.arc(x, y + d * px, 2.2, 0, 7); g.fill(); k.fillStyle = '#c8c8c8'; k.beginPath(); k.arc(x, y + d * px, 2.6, 0, 7); k.fill(); } };
  seams.forEach((s) => seam(H * (1 - s)));
  if (split) for (const x of [0, W / 2, W]) { g.fillStyle = 'rgba(20,20,22,.7)'; g.fillRect(x - 4, 0, 8, H); k.fillStyle = '#101010'; k.fillRect(x - 4, 0, 8, H); }
  for (let i = 0; i < len * 0.5; i++) { // 点検口
    const w = (0.1 + r() * 0.16) * px, h = (0.12 + r() * 0.2) * px, x = r() * (W - w), y = r() * (H - h); g.strokeStyle = 'rgba(40,40,44,.42)'; g.lineWidth = 2.5; k.strokeStyle = '#303030'; k.lineWidth = 3;
    g.beginPath(); g.roundRect(x, y, w, h, 8); g.stroke(); k.beginPath(); k.roundRect(x, y, w, h, 8); k.stroke(); for (const [a, d] of [[8, 8], [w - 8, 8], [8, h - 8], [w - 8, h - 8]]) { g.fillStyle = 'rgba(30,30,34,.5)'; g.beginPath(); g.arc(x + a, y + d, 2.4, 0, 7); g.fill(); }
  }
  if (soot) { const y0 = H * (1 - soot), gr = g.createLinearGradient(0, y0, 0, H); gr.addColorStop(0, 'rgba(38,32,27,0)'); gr.addColorStop(1, 'rgba(38,32,27,.62)'); g.fillStyle = gr; g.fillRect(0, y0, W, H); for (let i = 0; i < 160; i++) { const h = r() * r() * (H - y0) * 1.2; g.fillStyle = `rgba(30,25,21,${r() * 0.12})`; g.fillRect(r() * W, H - h, 3 + r() * 26, h); } }
  const map = tex(c, true); if (decal) document.fonts.load('700 100px Saira', 'SPACEON').then(() => { decal(g, px, W / 2, H); map.needsUpdate = true; });
  return new THREE.MeshPhysicalMaterial({ map, bumpMap: tex(b), bumpScale: 1.4, roughnessMap: tex(q), roughness: 1, metalness: 0, clearcoat: carbon ? 0.15 : 0.35, clearcoatRoughness: 0.35 });
}
// 縦書きの SPACE ONE。文字の中心は上端から 1.01m、間隔 0.68m
const INK = '#15161a', BLUE = '#1d4f97';
const lettering = (g, px, cx) => { g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = `700 ${0.36 * px / 0.7}px Saira`; [...'SPACEONE'].forEach((ch, i) => { const y = (i < 5 ? 1.01 + 0.68 * i : 4.49 + 0.68 * (i - 5)) * px, w = g.measureText(ch).width; g.save(); g.translate(cx, y + 0.18 * px); g.scale((0.28 * px) / w, 1); g.fillStyle = i < 5 ? INK : BLUE; g.fillText(ch, 0, 0); g.restore(); }); };
const emblem = (g, px, cx) => {
  const poly = (p, c) => { g.fillStyle = c; g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](cx + x * px, y * px)); g.fill(); };
  poly([[0.23, 0.22], [-0.23, 0.68], [-0.02, 0.68], [-0.02, 0.95], [0.23, 0.70]], INK); poly([[-0.02, 0.95], [0.23, 0.70], [0.23, 0.96], [-0.02, 1.21]], BLUE);
  g.font = `700 ${0.15 * px}px Saira`; g.textBaseline = 'middle'; g.textAlign = 'left'; const a = g.measureText('SPACE ').width, b = g.measureText('ONE').width, k = (0.68 * px) / (a + b); g.save(); g.translate(cx - 0.34 * px, 1.40 * px); g.scale(k, 1); g.fillStyle = INK; g.fillText('SPACE', 0, 0); g.fillStyle = BLUE; g.fillText('ONE', a, 0); g.restore();
};
// しわのある断熱材
function foil(color, seed) {
  const [c, g] = canvas(1024, 1024, '#808080'), r = rng(seed);
  for (let i = 0; i < 1500; i++) { const x = r() * 1024, y = r() * 1024, a = r() * 7, s = 14 + r() * 60, v = Math.floor(r() * 255); g.fillStyle = `rgba(${v},${v},${v},.35)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.lineTo(x + Math.cos(a + 0.9 + r()) * s, y + Math.sin(a + 0.9 + r()) * s); g.fill(); }
  const t = tex(c); t.wrapT = THREE.RepeatWrapping; return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.32, bumpMap: t, bumpScale: 5 });
}
function cells() {
  const [c, g] = canvas(512, 256, '#0a1230'); for (let x = 0; x < 512; x += 64) for (let y = 0; y < 256; y += 64) { const v = 0.9 + ((x * 7 + y * 3) % 5) * 0.05; g.fillStyle = `rgb(${14 * v},${26 * v},${70 * v})`; g.fillRect(x + 2, y + 2, 60, 60); g.fillStyle = 'rgba(200,205,215,.55)'; g.fillRect(x + 20, y + 2, 1.5, 60); g.fillRect(x + 42, y + 2, 1.5, 60); }
  return new THREE.MeshPhysicalMaterial({ map: tex(c, true), roughness: 0.25, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
}
const metal = (color, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness });
const matte = (color, roughness = 0.8, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
const cyl = (r0, r1, y0, y1, mat, seg = 128, open = false) => mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, open), mat, 0, (y0 + y1) / 2);
const ring = (y, r = R, w = 0.05, mat = metal(0x9aa0a6)) => mesh(new THREE.CylinderGeometry(r + 0.014, r + 0.014, w, 128), mat, 0, y);
function bolts(y, n = 48, r = R + 0.018) { const g = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 8).rotateZ(Math.PI / 2), metal(0x777c82, 0.4), n), m = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI; m.makeRotationY(-a).setPosition(r * Math.cos(a), y, r * Math.sin(a)); g.setMatrixAt(i, m); } return g; }
function nozzle(r, len, y) {
  const g = new THREE.Group(), p = [], q = []; for (let i = 0; i <= 28; i++) { const s = i / 28, w = r * (0.30 + 0.70 * Math.pow(s, 0.62)); p.push(new THREE.Vector2(w, y - len * s)); q.push(new THREE.Vector2(w - 0.018, y - len * s)); }
  p.reverse(); q.reverse();
  g.add(mesh(new THREE.LatheGeometry(p, 96), matte(0x2a2826, 0.75))); const inner = mesh(new THREE.LatheGeometry(q, 96), matte(0x141210, 0.9, { side: THREE.BackSide, emissive: 0xff5a1c, emissiveIntensity: 0 })); g.add(inner);
  g.add(mesh(new THREE.TorusGeometry(r, 0.014, 12, 96).rotateX(Math.PI / 2), metal(0x5a5550, 0.5), 0, y - len)); g.inner = inner.material; g.heat = (v) => { g.inner.emissiveIntensity = v; }; return g;
}
// 機体側面の配線カバー
const raceway = (y0, y1, a = 0.6) => { const g = new THREE.Group(), m = mesh(new THREE.BoxGeometry(0.05, y1 - y0, 0.13, 1, 1, 1), matte(0xc9cbca, 0.55), R + 0.015, (y0 + y1) / 2); g.add(m); g.rotation.y = a; return g; };

const PLUME_VS = 'varying vec3 wp; void main(){ wp = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }';
const PLUME_FS = `
precision highp sampler3D; varying vec3 wp; uniform vec3 eye, sunDir; uniform sampler3D noiseTex; uniform float time, r0, spread, len, power, air;
${NOISE_GLSL}
void main(){
  vec3 rd = normalize(wp - eye); float rmax = r0 + len*spread*1.9;
  // 噴流を包む箱との交差
  vec3 lo = vec3(-rmax, -len, -rmax), hi = vec3(rmax, 0., rmax), a = (lo - eye)/rd, b = (hi - eye)/rd, mn = min(a, b), mx = max(a, b);
  float t0 = max(max(mn.x, max(mn.y, mn.z)), 0.), t1 = min(mx.x, min(mx.y, mx.z)); if (t1 <= t0) discard;
  // 噴流を包む円錐の中だけを刻む
  float B = 1.8*spread*1.6, m = 1.8*r0*.92 - B*eye.y, qa = dot(rd.xz, rd.xz) - B*B*rd.y*rd.y, qb = dot(eye.xz, rd.xz) + m*B*rd.y, qc = dot(eye.xz, eye.xz) - m*m;
  if (qa > 0.) { float D = qb*qb - qa*qc; if (D <= 0.) discard; D = sqrt(D); t0 = max(t0, (-qb - D)/qa); t1 = min(t1, (-qb + D)/qa); if (t1 <= t0) discard; }
  const int N = 26; float span = t1 - t0, j = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))) + time*7.13);
  vec3 L = vec3(0.); float T = 1.;
  for (int i = 0; i < N; i++) {
    // ノズルに近い側ほど細かく刻む
    float x = (float(i) + j)/float(N), z = rd.y < 0. ? x : 1. - x, dt = 2.*z*span/float(N); vec3 p = eye + rd*(rd.y < 0. ? t0 + span*x*x : t1 - span*z*z); float s = -p.y; if (s < 0.) continue;
    float w = r0*.92 + s*spread*(1. + .6*s/len), q = length(p.xz)/w; if (q > 1.8) continue;
    float n = n3(vec3(p.x*1.6/ (.6+w), (s - time*75.)*.42, p.z*1.6/(.6+w)) + 11.)*.6 + n3(vec3(p.x*3.6/(.6+w), (s - time*75.)*1.1, p.z*3.6/(.6+w)))*.4;
    float fade = pow(1. - s/len, 1.4), thin = r0*r0/(w*w), body = exp(-q*q*2.0)*max(n*2.6 - .55, .06), core = exp(-q*q*7.);
    float smoke = body*pow(thin, .62)*fade, hot = core*exp(-s/(r0*(7. + 12.*air)))*(.7 + .6*n), halo = body*exp(-s/(r0*16.));
    vec3 e = vec3(1., .80, .55)*hot*4.2 + vec3(1., .40, .12)*halo*.8*pow(thin, .5);
    float k = smoke*(.10 + .5*air)/ (r0*2.); vec3 lit = vec3(1., .96, .90)*sunDir.y*.75 + vec3(1.,.50,.20)*exp(-s/(r0*18.))*1.6 + vec3(.05,.07,.10);
    L += T*(e*power/ (r0*2.) + lit*k)*dt; T *= exp(-k*dt);
  }
  gl_FragColor = vec4(L*min(power, 1.), (1. - T)*min(power, 1.));
}`;
class Plume extends THREE.Mesh {
  constructor(r0, len) {
    const mat = new THREE.ShaderMaterial({ vertexShader: PLUME_VS, fragmentShader: PLUME_FS, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { eye: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3() }, noiseTex: { value: NOISE }, time: { value: 0 }, r0: { value: r0 }, spread: { value: 0.1 }, len: { value: len }, power: { value: 1 }, air: { value: 1 } } });
    super(new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), mat); this.len = len; this.r0 = r0; this.frustumCulled = false;
  }
  set(t, power, h, eye, day) {
    const u = this.material.uniforms, air = Math.exp(-h / 14), spread = 0.05 + 0.30 * (1 - Math.exp(-h / 45)), w = 2 * (this.r0 + this.len * spread * 1.9), p = this.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, Math.sign(p.getX(i)) * (w / 2), p.getY(i) > -1e-6 ? 0 : -this.len, Math.sign(p.getZ(i)) * (w / 2)); p.needsUpdate = true;
    this.updateWorldMatrix(true, false); u.eye.value.copy(eye).applyMatrix4(this.matrixWorld.clone().invert());
    u.time.value = t % 60; u.spread.value = spread; u.power.value = power; u.air.value = air; u.sunDir.value.set(0, day, 0);
  }
}

const F0 = 14.12, OGIVE = [[15.75, 0.73], [16.3, 0.69], [16.8, 0.60], [17.2, 0.475], [17.5, 0.345], [17.7, 0.235], [17.85, 0.14], [17.94, 0.075], [18, 0]]; // 高さ, 半径
function fairingHalf(side, mat) {
  const shape = new THREE.SplineCurve(OGIVE.map(([y, r]) => new THREE.Vector2(r, y))).getPoints(60).map((v) => new THREE.Vector2(Math.max(v.x, 0), v.y));
  const p = [new THREE.Vector2(0.745, F0), new THREE.Vector2(0.745, F0 + 0.05), new THREE.Vector2(0.73, F0 + 0.055), new THREE.Vector2(0.73, 15), ...shape];
  const g = new THREE.Group(), a = side > 0 ? -Math.PI / 2 : Math.PI / 2, outer = new THREE.LatheGeometry(p, 96, a, Math.PI), uv = outer.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2 + (side > 0 ? 0.25 : 0.75), (outer.attributes.position.getY(i) - F0) / 3.88);
  g.add(mesh(outer, mat)); const lining = new THREE.LatheGeometry(p.slice(2).map((q) => new THREE.Vector2(Math.max(q.x - 0.03, 0), q.y - 0.01)), 48, a, Math.PI);
  g.add(mesh(lining, matte(0x17191d, 0.7, { side: THREE.BackSide }))); return g;
}

// 分離の瞬間のガスと破片
class Burst extends THREE.Group {
  constructor(t0, y, seed, n = 90) {
    super(); this.t0 = t0; const r = rng(seed); this.bits = Array.from({ length: n }, () => { const a = r() * 6.283, v = 1 + r() * 7; return { a, v, u: (r() - 0.6) * 5, s: 0.012 + r() * r() * 0.05, w: r() * 12, y: y + (r() - 0.5) * 0.15 }; });
    this.im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 0.7), matte(0xd8d8d6, 0.6), n); this.im.frustumCulled = false; this.add(this.im);
    this.gas = new THREE.Sprite(new THREE.SpriteMaterial({ map: Burst.map(), transparent: true, depthWrite: false, opacity: 0 })); this.gas.position.y = y; this.add(this.gas);
  }
  static map() { if (!Burst.tex) { const [c, g] = canvas(256, 256, 'rgba(0,0,0,0)'); g.clearRect(0, 0, 256, 256); const q = g.createRadialGradient(128, 128, 0, 128, 128, 128); q.addColorStop(0, 'rgba(255,255,255,.9)'); q.addColorStop(0.4, 'rgba(245,245,250,.32)'); q.addColorStop(1, 'rgba(240,240,250,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); Burst.tex = new THREE.CanvasTexture(c); } return Burst.tex; }
  set(t) {
    const a = t - this.t0; this.visible = a > 0 && a < 12; if (!this.visible) return; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.bits.forEach((b, i) => { const r = R + b.v * a, k = b.s * Math.min(1, (12 - a) / 3); q.setFromEuler(e.set(b.w * a, b.w * 0.7 * a, b.a)); m.compose(new THREE.Vector3(Math.cos(b.a) * r, b.y + b.u * a, Math.sin(b.a) * r), q, new THREE.Vector3(k, k, k)); this.im.setMatrixAt(i, m); }); this.im.instanceMatrix.needsUpdate = true;
    this.gas.scale.setScalar(1.5 + a * 11); this.gas.material.opacity = 0.75 * Math.exp(-a * 2.6);
  }
}

// 地球→機体の順に同じ明るさの尺度で描く
class ScenePass extends Pass {
  constructor(draw) { super(); this.draw = draw; this.needsSwap = false; }
  render(gl, _w, read) { gl.setRenderTarget(read); gl.clear(); const c = gl.autoClear; gl.autoClear = false; this.draw(gl); gl.autoClear = c; }
}
// 写真のような階調、周辺減光、わずかな粒子
class FilmPass extends Pass {
  constructor() {
    super(); this.mat = new THREE.ShaderMaterial({ uniforms: { src: { value: null }, seed: { value: 0 }, expo: { value: 1 } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D src; uniform float seed, expo;
      float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
      vec3 aces(vec3 v){ v = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a = v*(v + .0245786) - .000090537, b = v*(.983729*v + .4329510) + .238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b), 0., 1.); }
      void main(){ vec3 c = texture2D(src, u).rgb*expo; vec2 d = u - .5; c *= 1. - dot(d, d)*.55; c = pow(aces(c), vec3(1./2.2)); c += (hash(gl_FragCoord.xy + seed*61.7) - .5)*.022; gl_FragColor = vec4(c, 1.); }` });
    this.q = new FullScreenQuad(this.mat);
  }
  render(gl, write, read) { this.mat.uniforms.src.value = read.texture; gl.setRenderTarget(this.renderToScreen ? null : write); this.q.render(gl); }
}

const ease = (s) => { s = Math.min(Math.max(s, 0), 1); return s * s * (3 - 2 * s); }, mix = (a, b, s) => a + (b - a) * s;

export class RocketView {
  constructor(gl, { width, height }) {
    this.gl = gl; this.size = { width, height }; this.earth = new Earth(width, height); this.ready = this.earth.ready;
    gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.toneMapping = THREE.NoToneMapping;
    const sc = (this.scene = new THREE.Scene()); this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 2000);
    this.sun = new THREE.DirectionalLight(0xfff3e4, 6); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02; Object.assign(this.sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 10, far: 200 });
    this.moon = new THREE.DirectionalLight(0xa9c4ff, 0); this.moon.position.set(-30, 60, 60); this.glow = new THREE.PointLight(0xff9b50, 0, 60, 1.6); sc.add(this.sun, this.sun.target, this.moon);
    sc.environment = this.surroundings(gl);
    const body = (this.body = new THREE.Group()); sc.add(body); const G = (...m) => { const g = new THREE.Group(); g.add(...m); body.add(g); return g; };
    const carbon = (l, s) => skin(l, '#1f2124', s, { carbon: true }), W = '#e6e7e6', gold = foil(0xc08a3a, 5), silver = foil(0xbfc3c8, 9), dark = matte(0x1c1e22, 0.6);
    const shell = (y0, y1, seed, o = {}) => { const m = cyl(o.radius ?? R, o.radius ?? R, y0, y1, skin(y1 - y0, W, seed, o), 160, o.open ?? false); m.rotation.y = Math.PI; if (o.open) m.material.side = THREE.DoubleSide; else m.material = [m.material, dark, dark]; return m; };
    const band = metal(0xb9b2a0, 0.42), joint = (y) => { const g = new THREE.Group(); g.add(ring(y, R - 0.002, 0.05, band), bolts(y, 60, R + 0.014)); return g; }, seamAt = (y0, y1, ...ys) => ys.map((y) => (y - y0) / (y1 - y0));
    this.nz = [nozzle(0.5, 0.42, 0.42), nozzle(0.42, 1.05, 9.42), nozzle(0.3, 0.6, 11.95), nozzle(0.09, 0.2, 13.17)];
    this.s1 = G(cyl(0.735, 0.735, 0.4, 1.06, skin(0.66, W, 13, { radius: 0.735, soot: 0.35 }), 160), cyl(0.755, 0.755, 0.36, 0.41, band, 160), cyl(0.735, R, 1.06, 1.12, matte(0xdcdddc, 0.5), 160), bolts(1.02, 72, 0.74),
      shell(1.1, 8.06, 11, { seams: seamAt(1.1, 8.06, 1.55, 7.57), soot: 0.1, decal: lettering }), joint(8.06), shell(8.06, 9.49, 12, { seams: seamAt(8.06, 9.49, 9.02), open: true }), cyl(R * 0.98, 0.35, 8.0, 8.45, dark, 96), cyl(R - 0.02, R - 0.02, 8.0, 8.05, dark), this.nz[0]);
    this.s2 = G(joint(9.49), shell(9.49, 11.2, 21, { decal: emblem }), cyl(0.44, R - 0.01, 9.3, 9.5, dark, 96), joint(11.2), shell(11.2, 12.55, 22, { seams: seamAt(11.2, 12.55, 12.1), open: true }), cyl(R * 0.98, 0.3, 11.15, 11.5, dark, 96), this.nz[1]);
    this.s3 = G(joint(12.57), shell(12.57, 13.15, 31), cyl(0.6, 0.6, 12.2, 12.57, carbon(0.4, 33), 96), cyl(0.3, 0.6, 11.95, 12.2, carbon(0.3, 34), 96), this.nz[2]);
    // 液体推進のキックステージ。上に黒い円錐の台、機器を載せた輪、衛星が付く
    const boxes = Array.from({ length: 14 }, (_, i) => { const g = new THREE.Group(), w = i % 3 ? 0.13 : 0.2; g.add(mesh(new THREE.BoxGeometry(0.05, 0.17, w), i % 4 === 1 ? silver : matte(0x5a5f66, 0.5), 0.56, 14.52, 0)); g.rotation.y = i * 0.4488; return g; });
    const ports = [0, 1, 2, 3].flatMap((i) => [-0.09, 0.09].map((d) => { const g = new THREE.Group(); g.add(mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.05, 24).rotateZ(-Math.PI / 2), matte(0x202226), R + 0.015, 13.42)); g.rotation.y = i * 1.571 + 0.35 + d; return g; }));
    this.pbs = G(joint(13.17), shell(13.17, 13.93, 41, { seams: seamAt(13.17, 13.93, 13.63) }), cyl(R, 0.725, 13.93, 14.0, matte(0xe2e3e2, 0.5), 160), cyl(0.725, 0.725, 14.0, 14.11, matte(0xe2e3e2, 0.5), 160), cyl(0.66, 0.5, 14.1, 14.36, dark, 96), cyl(0.54, 0.54, 14.36, 14.68, carbon(0.32, 42), 96), cyl(0.56, 0.56, 14.68, 14.71, metal(0xc9a24a, 0.3), 96), ...boxes, ...ports, this.nz[3]);
    this.sat = G(mesh(new THREE.BoxGeometry(0.55, 0.7, 0.55, 1, 1, 1), gold, 0, 15.35), mesh(new THREE.BoxGeometry(0.42, 0.5, 0.02), silver, 0, 15.35, 0.281), mesh(new THREE.BoxGeometry(0.42, 0.5, 0.02), matte(0x111318, 0.4), 0, 15.35, -0.281), mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 48), matte(0x18191c, 0.3), 0, 15.76), mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.01, 48), metal(0x223a66, 0.05), 0, 15.825));
    const pv = cells(); this.wings = [-1, 1].map((s) => { const w = mesh(new THREE.BoxGeometry(0.025, 0.55, 1.3), [pv, pv, metal(0xaaaaaa), metal(0xaaaaaa), metal(0xaaaaaa), metal(0xaaaaaa)], 0, 15.35, s * 0.9); this.sat.add(w); return w; });
    const fm = skin(3.88, W, 51, { radius: 0.73, seams: [0.42] }); this.halves = [1, -1].map((s) => { const h = fairingHalf(s, fm); body.add(h); return h; });
    this.plumes = [new Plume(0.5, 70), new Plume(0.44, 60), new Plume(0.33, 45)]; [0.0, 8.38, 11.36].forEach((y, i) => { this.plumes[i].position.y = y; this.plumes[i].renderOrder = 5; body.add(this.plumes[i]); }); body.add(this.glow);
    this.bursts = [new Burst(140, 9.49, 3), new Burst(158, 14.1, 4, 60), new Burst(279, 12.57, 5), new Burst(470, 13.17, 6, 50)]; body.add(...this.bursts);
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
    this.comp = new EffectComposer(gl, target); this.comp.setPixelRatio(1); this.comp.setSize(width, height);
    this.comp.addPass(new ScenePass((r) => { this.earth.render(r, this.camera, this.h); r.clearDepth(); r.render(this.scene, this.camera); }));
    this.comp.addPass(new UnrealBloomPass(new THREE.Vector2(width / 2, height / 2), 0.22, 0.6, 1.8)); this.film = new FilmPass(); this.comp.addPass(this.film);
  }

  // 機体に映り込む周囲。下は明るい地球、上は宇宙
  surroundings(gl) {
    const s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 64, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 d; void main(){ vec3 n = normalize(d); float y = n.y + .16; vec3 g = mix(vec3(.30,.46,.72), vec3(.13,.22,.36), smoothstep(0., -.7, y))*1.5; g += .25*(sin(n.x*9.)*sin(n.z*7.) > .2 ? 1. : 0.)*smoothstep(-.1,-.4,y); vec3 c = y < 0. ? g : vec3(.45,.68,1.)*exp(-y*30.)*1.4 + .004; gl_FragColor = vec4(c, 1.); }' })));
    const p = new THREE.PMREMGenerator(gl), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
  }

  // 前・上・右 の座標。機体の軸は +y を飛行方向へ倒す
  render(t) {
    const m = motion(t), drift = (t0, v, max = 60) => { const a = t - t0; return a <= 0 ? 0 : a > max ? null : v * a * Math.min(1, 0.35 + a * 0.12); }; this.h = m.h;
    const place = (g, s, spin, y) => { g.visible = s !== null; if (s === null) return; g.rotation.set(0, 0, spin); g.position.set(y * Math.sin(spin), -s + y * (1 - Math.cos(spin)), 0); };
    const d1 = drift(140, 3.2), d2 = drift(279, 3), d3 = drift(470, 2); place(this.s1, d1, (d1 ?? 0) * 0.005, 4.7); place(this.s2, d2, (d2 ?? 0) * -0.012, 11); place(this.s3, d3, (d3 ?? 0) * 0.02, 12.6);
    const f = t - 158; this.halves.forEach((h, i) => { const s = i ? -1 : 1, o = f > 0 ? Math.min(f * 0.35, 1.2) * 0.9 : 0; h.visible = f < 25; h.rotation.set(s * o, 0, 0); h.position.set(0, f > 0 ? -f * 0.9 + (1 - Math.cos(o)) * F0 : 0, f > 0 ? s * (f * 1.2 - Math.sin(o) * F0) : 0); });
    const q = t - 3233; this.sat.position.y = -0.29 + (q > 0 ? q * 0.45 : 0); this.sat.rotation.y = q > 0 ? q * 0.05 : 0; const open = ease((q - 4) / 4); this.wings.forEach((w, i) => { w.scale.z = 0.1 + 0.9 * open; w.position.z = (i ? 1 : -1) * (0.29 + 0.65 * w.scale.z); });
    this.bursts.forEach((b) => b.set(t));
    // 残っている機体の中心を画面に置く
    let c = 9, size = 22; const to = (nc, ns, s) => { c = mix(c, nc, ease(s)); size = mix(size, ns, ease(s)); };
    to(12.6, 14, (t - 146) / 9); to(13.4, 8.5, (t - 283) / 12); to(14.2, 5.2, (t - 473) / 12); if (q > 0) { c += q * 0.2; size += q * 0.22; }
    this.body.rotation.z = m.pitch - Math.PI / 2; this.body.position.set(Math.cos(m.pitch), Math.sin(m.pitch), 0).multiplyScalar(-c);
    const sun = this.earth.aim(m.d), day = ease((sun.y + 0.36) / 0.12); // 高度のぶん、地平線より下でも日が当たる
    this.sun.position.copy(sun).multiplyScalar(100); this.sun.intensity = 6 * day; this.moon.intensity = 3.5 * (1 - day); this.scene.environmentIntensity = 0.03 + 0.97 * ease((sun.y + 0.1) / 0.4);
    // 日の当たる側の斜め前から振り返る。ごくわずかに揺らす
    const cam = this.camera, a = 0.60 + 0.16 * Math.sin(t * 0.012), e = 0.24 + 0.10 * Math.min(m.h / 200, 1), dist = size / 2 / Math.tan((cam.fov * Math.PI) / 360), sh = 0.0011 * dist;
    cam.position.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(dist); cam.up.set(0.05, 1, 0); cam.lookAt(sh * Math.sin(t * 1.9), sh * Math.sin(t * 2.7 + 1), sh * Math.sin(t * 1.3 + 2));
    const { width, height } = this.size; cam.setViewOffset(width, height, 0, height * 0.03, width, height); cam.updateMatrixWorld(true); this.body.updateMatrixWorld(true);
    let light = 0; this.glow.intensity = 0;
    this.plumes.forEach((g, i) => {
      const b = BURNS[i], on = t >= b.from && t < b.to + 0.6, p = Math.min((t - b.from) * 1.6 + 0.05, 1) * Math.min((b.to + 0.6 - t) / 0.6, 1); g.visible = on; this.nz[i].heat(on ? 2.5 * p : t >= b.to ? 0.9 * Math.exp(-(t - b.to) / 9) : 0);
      if (on) { const k = p * (1 + 0.05 * Math.sin(t * 61) + 0.04 * Math.sin(t * 97)); g.set(t, k, m.h, cam.position, day); light = k; this.glow.position.set(0, g.position.y - 2.5, 0); }
    });
    this.glow.intensity = 60 * light; this.film.mat.uniforms.seed.value = (t * 30) % 97; this.film.mat.uniforms.expo.value = mix(2.2, 1, day);
    this.comp.render();
  }
}
