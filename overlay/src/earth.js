import * as THREE from 'three';
import { feature } from 'topojson-client';
import land10 from 'world-atlas/land-10m.json';
import { PAD, groundPoint } from './flight.js';
import worldUrl from '../assets/world.jpg';
import nightUrl from '../assets/night.jpg';
import cloudUrl from '../assets/clouds.jpg';
import japanUrl from '../assets/japan.jpg';

const RE = 6371, rad = Math.PI / 180;
export const LOCAL = { lon0: 124, lat0: 20, lon1: 150, lat1: 46 };

function landTexture(topo, w, h, box) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff';
  const X = (l) => ((l - box.lon0) / (box.lon1 - box.lon0)) * w, Y = (l) => ((box.lat1 - l) / (box.lat1 - box.lat0)) * h;
  const f = feature(topo, topo.objects.land), polys = [];
  for (const x of f.features ?? [f]) polys.push(...(x.geometry.type === 'Polygon' ? [x.geometry.coordinates] : x.geometry.coordinates));
  for (const rings of polys) {
    let a = 999, b = -999, s = 999, n = -999;
    for (const [lo, la] of rings[0]) { a = Math.min(a, lo); b = Math.max(b, lo); s = Math.min(s, la); n = Math.max(n, la); }
    if (b < box.lon0 || a > box.lon1 || n < box.lat0 || s > box.lat1) continue;
    g.beginPath();
    for (const r of rings) { r.forEach(([lo, la], i) => (i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la)))); g.closePath(); }
    g.fill('evenodd');
  }
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping;
  return t;
}

const ecef = ([lon, lat]) => new THREE.Vector3(Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad));

// 飛行位置での 前・上・右 の向き（地球固定座標）
export function localFrame(d) {
  const up = ecef(groundPoint(d));
  const a = ecef(groundPoint(d - 5)), b = ecef(groundPoint(d + 5));
  const f = b.sub(a); f.addScaledVector(up, -f.dot(up)).normalize();
  const r = new THREE.Vector3().crossVectors(f, up);
  return new THREE.Matrix3().set(f.x, up.x, r.x, f.y, up.y, r.y, f.z, up.z, r.z);
}

// 打ち上げ時の太陽（射点から見て方位226°・仰角21°）
export const SUN = (() => {
  const u = ecef([PAD.lon, PAD.lat]), e = new THREE.Vector3(-Math.sin(PAD.lon * rad), Math.cos(PAD.lon * rad), 0);
  const n = new THREE.Vector3().crossVectors(u, e), az = 226 * rad, el = 21 * rad;
  return new THREE.Vector3().addScaledVector(e, Math.sin(az) * Math.cos(el)).addScaledVector(n, Math.cos(az) * Math.cos(el)).addScaledVector(u, Math.sin(el)).normalize();
})();

const photo = (url, wrap = true) => new Promise((ok, ng) => new THREE.TextureLoader().load(url, (t) => {
  t.colorSpace = THREE.NoColorSpace; t.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.anisotropy = 8; ok(t);
}, undefined, ng));

// 繰り返せる立体の乱数。雲と噴煙の細部に使う
export const NOISE = (() => {
  const n = 64, d = new Uint8Array(n ** 3); let s = 12345;
  for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s >>> 24; }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
})();
export const NOISE_GLSL = `
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return texture(noiseTex, (i + f + .5) / 64.0).r; }
`;

const frag = `
precision highp float; precision highp sampler2D; precision highp sampler3D;
uniform sampler2D world, night, clouds, japan, localLand; uniform sampler3D noiseTex;
uniform mat3 toEcef, camRot; uniform mat4 invProj; uniform float h; uniform vec3 sun; uniform vec4 box; in vec2 ndc; out vec4 outColor;
const float R = 6371.0, PI = 3.14159265, TOP = 100.0;
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3); const float BM = 3.0e-3, HR = 8.0, HM = 1.3;
${NOISE_GLSL}
float fbm(vec3 p, int o){ float a = .5, s = 0.; for (int i = 0; i < o; i++) { s += a*n3(p); p = p*2.03 + 7.1; a *= .5; } return s; }
// 高さと、カメラから t 進んだ点の高さ（桁落ちを避けた式）
float alt(float t, float mu){ float q = h*(2.0*R + h) + 2.0*(R+h)*t*mu + t*t; return q / (sqrt(R*R + q) + R); }
// 太陽までの空気の量（チャップマン関数の近似）
float chap(float H, float r, float c){ float X = r/H, k = sqrt(1.5708*X);
  if (c >= 0.0) return k / ((k-1.0)*c + 1.0);
  float s = sqrt(max(1.0-c*c, 0.0)); return 2.0*sqrt(1.5708*X*s)*exp(min(X*(1.0-s), 40.0)) - k / (1.0 - (k-1.0)*c); }
vec3 sunlight(vec3 n, float a){ float c = dot(n, sun), r = R + max(a, 0.0);
  float od = exp(-max(a,0.)/HR)*HR*chap(HR, r, c), om = exp(-max(a,0.)/HM)*HM*chap(HM, r, c);
  float graze = r*sqrt(max(1.0-c*c, 0.0)) - R, lit = c > 0.0 ? 1.0 : smoothstep(-6.0, 6.0, graze);
  return exp(-(BR*od + BM*1.1*om)) * lit; }
vec2 ll(vec3 n){ return vec2(atan(n.y, n.x), asin(clamp(n.z, -1., 1.))) * 180.0/PI; }
float cloudAt(vec3 n, float px, int o){
  vec2 g = ll(n), uv = vec2((g.x + 180.0 + 9.0)/360.0, (g.y + 90.0)/180.0);
  vec3 wn = n + .0035*(vec3(n3(n*190.0), n3(n*190.0+31.), n3(n*190.0+57.)) - .5);
  vec2 g2 = ll(wn); uv = vec2((g2.x + 189.0)/360.0, (g2.y + 90.0)/180.0);
  float c = textureLod(clouds, uv, max(log2(px/9.8), 0.0)).r;
  float d = fbm(n*620.0, o), cell = fbm(n*140.0 + 9.0, 3);
  return clamp(smoothstep(.02, 1.12, c*1.35 + (d-.5)*1.25*smoothstep(.0,.35,c) + (cell-.55)*.35*smoothstep(.0,.12,c)), 0.0, 1.0);
}
void main(){
  vec4 q = invProj * vec4(ndc, 1.0, 1.0);
  vec3 rl = normalize(camRot * normalize(q.xyz / q.w));
  float mu = rl.y, b = (R + h)*mu, c0 = h*(2.0*R + h), disc = b*b - c0;
  vec3 rd = toEcef*rl, up = toEcef*vec3(0,1,0), col = vec3(0), org = up*(R + h);
  bool hit = disc > 0.0 && b < 0.0; float tg = hit ? c0 / (-b + sqrt(disc)) : 1e9;
  if (hit) {
    vec3 n = normalize(org + rd*tg); vec2 g = ll(n); float px = tg/1100.0;
    vec2 guv = vec2((g.x + 180.0)/360.0, (g.y + 90.0)/180.0), luv = (g - box.xy)/(box.zw - box.xy), e = smoothstep(vec2(0.), vec2(.05), luv)*smoothstep(vec2(0.), vec2(.05), 1.0 - luv);
    float loc = e.x*e.y, lodG = max(log2(px/9.8), 0.0), lodL = max(log2(px/.65), 0.0);
    vec3 w = pow(textureLod(world, guv, lodG).rgb, vec3(2.2)), j = pow(textureLod(japan, luv, lodL).rgb, vec3(2.2));
    float seaW = smoothstep(.02, .10, w.b - max(w.r, w.g)*.82) , landL = textureLod(localLand, luv, lodL).r, land = mix(1.0 - seaW, landL, loc);
    float ns = max(dot(n, sun), 0.0), tex = fbm(n*2600.0, 4);
    vec3 ground = mix(w*1.2, j*1.75, loc) * (.80 + .4*tex), T = sunlight(n, 0.0), v = -rd, hv = normalize(v + sun);
    float fres = .02 + .98*pow(1.0 - max(dot(n, v), 0.0), 5.0), a2 = .035, nh = max(dot(n, hv), 0.0), dd = nh*nh*(a2 - 1.0) + 1.0;
    vec3 sky = vec3(.10,.22,.45)*(.03 + ns), sea = vec3(.0035,.012,.030)*(ns*T + sky*.8) + sky*fres*.55 + T*a2/(PI*dd*dd)*(.02 + .98*pow(1.0 - max(dot(v, hv), 0.), 5.0))*.25*ns;
    col = mix(sea, ground*(ns*T + sky*.55), land);
    float city = dot(textureLod(night, guv, lodG).rgb, vec3(.5,.35,.15)); vec3 lights = pow(max(city - .10, 0.0), 2.2)*vec3(1.0,.66,.34)*3.0; float nt = smoothstep(.02, -.10, dot(n, sun)); col += (lights + mix(vec3(.0004,.0007,.0014), ground*.012 + vec3(.0003,.0005,.0009), land))*nt;
    // 雲は高さ7kmの球面に置き、地面に影を落とす
    float hc = 7.0, cc = (h - hc)*(2.0*R + h + hc), dc = b*b - cc;
    if (h > hc + 1.0 && dc > 0.0) {
      vec3 so = normalize(n + sun*(hc/R)/max(dot(n, sun), .22)); int oct = px > 1.0 ? 4 : 6;
      col *= 1.0 - .72*cloudAt(so, px*2.0, 3)*smoothstep(.0, .15, ns);
      float tc = cc/(-b + sqrt(dc)); vec3 nc = normalize(org + rd*tc);
      float cl = cloudAt(nc, px, oct);
      if (cl > .003) {
        vec3 side = normalize(sun - nc*dot(sun, nc)); float ahead = cloudAt(normalize(nc + side*.00085), px, oct - 1), far = cloudAt(normalize(nc + side*.0030), px*2.0, 3);
        float rel = clamp(.62 + (cl - ahead)*.9 - far*.28, .12, 1.25), cs = max(dot(nc, sun), 0.0);
        vec3 lit = vec3(.80)*(sunlight(nc, hc)*(cs*.75 + .12*smoothstep(-.05,.2,cs))*rel*1.35 + vec3(.20,.28,.42)*(cs*.6 + .02))*(.72 + .56*fbm(nc*2100.0, 3)) + vec3(.0035,.0045,.0065)*rel*(1.0 - smoothstep(-.1,.1,dot(nc,sun)));
        float see = 1.0 - pow(1.0 - cl, 1.0 + 1.2*(1.0 - max(dot(nc, v), 0.0)));
        col = mix(col, lit, see*.97*smoothstep(8.0, 40.0, h));
      }
    }
  } else {
    float day = smoothstep(-.35, .0, dot(up, sun)); vec3 w = rd*300.0, gg = floor(w), f = fract(w) - .5; float st = fract(sin(dot(gg, vec3(12.9898,78.233,37.719)))*43758.5453);
    col += mix(vec3(1.,.85,.7), vec3(.75,.85,1.), fract(st*77.0)) * smoothstep(.985, 1.0, st)*smoothstep(.22, .03, length(f))*.22*(1.0 - .93*day);
    float sd = dot(rd, sun); col += vec3(1.0,.95,.88)*(smoothstep(.99996, .99999, sd)*60.0)*sunlight(up, h);
  }
  // 大気の散乱を視線に沿って積分する
  float t0 = 0.0, t1 = tg, ca = h*(2.0*R + h) - TOP*(2.0*R + TOP), da = b*b - ca;
  if (da > 0.0) {
    float s = sqrt(da); t0 = max(-b - s, 0.0); t1 = min(tg, -b + s);
    if (t1 > t0) {
      const int N = 18; float jit = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))); 
      float cs = dot(rd, sun), pr = .0596831*(1.0 + cs*cs), g = .78, pm = .0795775*(1.0-g*g)/pow(1.0+g*g-2.0*g*cs, 1.5), mid = clamp(-b, t0, t1);
      vec3 od = vec3(0), sr = vec3(0); float prev = t0;
      for (int i = 0; i < N; i++) {
        // 地表に最も近い点の周りを細かく取る
        float u = (float(i) + 1.0)/float(N), um = (float(i) + .25 + .5*jit)/float(N), sp = (mid - t0)/max(t1 - t0, 1e-3);
        float ta = u < sp ? mid - (mid - t0)*pow(1.0 - u/sp, 1.8) : mid + (t1 - mid)*pow((u - sp)/max(1.0 - sp, 1e-4), 1.8);
        float tm = um < sp ? mid - (mid - t0)*pow(1.0 - um/sp, 1.8) : mid + (t1 - mid)*pow((um - sp)/max(1.0 - sp, 1e-4), 1.8);
        float dt = ta - prev; prev = ta; float a = max(alt(tm, mu), 0.0), dr = exp(-a/HR), dm = exp(-a/HM);
        vec3 k = BR*dr + BM*1.1*dm; vec3 L = sunlight(normalize(org + rd*tm), a);
        vec3 stp = k*dt, tr = exp(-od - stp*.5); sr += tr*L*(BR*dr*pr + BM*dm*pm + BR*dr*.012)*dt; od += stp;
      }
      col = col*exp(-od) + sr*1.65;
    }
  }
  float tang = b < 0.0 ? alt(-b, mu) : 1e4; if (!hit) col += vec3(.18,.42,.20)*.012*exp(-pow((tang - 92.0)/7.0, 2.0))*smoothstep(.05, -.12, dot(normalize(org - rd*b), sun));
  outColor = vec4(col*2.5, 1.0);
}`;

// 地球は細かい模様が少ないので粗く描いて拡大する
const DETAIL = 0.62;
export class Earth {
  constructor(width, height) {
    this.low = new THREE.WebGLRenderTarget(Math.round(width * DETAIL), Math.round(height * DETAIL), { type: THREE.HalfFloatType, depthBuffer: false });
    this.copy = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { map: { value: this.low.texture } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy,1.,1.); }', fragmentShader: 'varying vec2 v; uniform sampler2D map; void main(){ gl_FragColor = texture2D(map, v); }' })); q.frustumCulled = false; this.copy.add(q);
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); const u = (v) => ({ value: v });
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      vertexShader: 'in vec3 position; out vec2 ndc; void main(){ ndc = position.xy; gl_Position = vec4(position.xy,1.,1.); }',
      fragmentShader: frag,
      uniforms: {
        world: u(null), night: u(null), clouds: u(null), japan: u(null), noiseTex: u(NOISE), localLand: u(landTexture(land10, 4096, 4096, LOCAL)),
        toEcef: u(new THREE.Matrix3()), invProj: u(new THREE.Matrix4()), camRot: u(new THREE.Matrix3()), h: u(0), sun: u(SUN), box: u(new THREE.Vector4(LOCAL.lon0, LOCAL.lat0, LOCAL.lon1, LOCAL.lat1)),
      },
    });
    this.ready = Promise.all([photo(worldUrl), photo(nightUrl), photo(cloudUrl), photo(japanUrl, false)]).then((t) => ['world', 'night', 'clouds', 'japan'].forEach((k, i) => { this.mat.uniforms[k].value = t[i]; }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m);
  }

  // 前・上・右 で見た太陽の向き
  aim(d) { const f = localFrame(d); this.mat.uniforms.toEcef.value.copy(f); return SUN.clone().applyMatrix3(f.clone().transpose()); }

  render(renderer, camera, h) {
    const u = this.mat.uniforms; u.h.value = Math.max(h, 0.05);
    u.invProj.value.copy(camera.projectionMatrixInverse); u.camRot.value.setFromMatrix4(camera.matrixWorld);
    const to = renderer.getRenderTarget(); renderer.setRenderTarget(this.low); renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(to); renderer.render(this.copy, this.cam);
  }
}
