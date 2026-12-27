import * as THREE from 'three';
import { feature } from 'topojson-client';
import land50 from 'world-atlas/land-50m.json';
import land10 from 'world-atlas/land-10m.json';
import { PAD, HEADING, groundPoint } from './flight.js';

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

const frag = `
precision highp float; precision highp sampler2D;
uniform sampler2D worldLand, localLand; uniform mat3 toEcef; uniform mat4 invProj; uniform mat3 camRot;
uniform float h; uniform vec3 sun; uniform vec4 box; in vec2 ndc; out vec4 outColor;
const float R = 6371.0, PI = 3.14159265;
float hash(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*noise(p); p=p*2.07+vec3(1.7); a*=.5; } return s; }
void main(){
  vec4 q = invProj * vec4(ndc, 1.0, 1.0);
  vec3 rl = normalize(camRot * normalize(q.xyz / q.w));      // 前・上・右
  float b = (R + h) * rl.y, c = h * (2.0*R + h), disc = b*b - c;
  vec3 rd = toEcef * rl, up = toEcef * vec3(0,1,0);
  float air = 1.0 - exp(-h/9.0);
  vec3 col = mix(vec3(.23,.42,.66), vec3(.0008,.0016,.004), air);
  // 地表をかすめる高さで大気の光を決める
  float tm = max(-b, 0.0);
  float tang = sqrt(max((R+h)*(R+h) - tm*tm, 0.0)); if (b > 0.0) tang = R + h;
  float day = smoothstep(-.18, .35, dot(normalize(up*(R+h) + rd*tm), sun));
  if (disc > 0.0 && b < 0.0) {
    float t = c / (-b + sqrt(disc));
    vec3 n = normalize(up*(R+h) + rd*t);
    vec2 ll = vec2(atan(n.y, n.x), asin(clamp(n.z,-1.,1.))) * 180.0/PI;
    vec2 guv = vec2((ll.x+180.0)/360.0, (ll.y+90.0)/180.0);
    vec2 luv = (ll - box.xy)/(box.zw - box.xy);
    float px = t / 900.0;                                     // 画素の大きさ(km)の目安
    float lw = textureLod(worldLand, guv, max(log2(px/4.9), 0.0)).r;
    float ll2 = textureLod(localLand, luv, max(log2(px/0.6), 0.0)).r;
    vec2 e = smoothstep(vec2(0.), vec2(.04), luv) * smoothstep(vec2(0.), vec2(.04), 1.0-luv);
    float land = mix(lw, ll2, e.x*e.y);
    float relief = fbm(n*260.0);
    vec3 sea = vec3(.004,.020,.045), ground = mix(vec3(.035,.055,.06), vec3(.10,.11,.11), relief);
    vec3 s = mix(sea, ground, smoothstep(.3,.7,land));
    float sd = max(dot(n, sun), 0.0);
    vec3 v = -rd, hv = normalize(v + sun);
    s += (1.0-land) * vec3(.9,.75,.55) * pow(max(dot(n,hv),0.0), 60.0) * .5;
    float cl = smoothstep(.52,.74, fbm(n*vec3(22.,22.,34.)) * .72 + fbm(n*150.0) * .30);
    s = mix(s, vec3(.62,.68,.74), cl*.5*smoothstep(4.0,30.0,h));
    float lit = smoothstep(-.10,.5,dot(n,sun));
    s *= .10 + 1.25*lit;
    float haze = 1.0 - exp(-t/(500.0 + h*4.0) );
    vec3 hz = vec3(.13,.27,.46) * (.05 + lit);
    col = mix(s, hz, clamp(haze*.45 + pow(1.0-max(dot(n,v),0.0), 5.0)*.4, 0.0, 1.0));
  } else {
    float a = tang - R;
    vec3 glow = vec3(.30,.58,.98)*exp(-a/11.0) + vec3(.08,.20,.55)*exp(-a/34.0);
    col += glow * (.04 + day) * air;
    vec3 w = rd*260.0, g = floor(w); float st = hash(g + 3.1); st *= smoothstep(.30,.10,length(fract(w)-.5)) ;
    col += vec3(.8,.85,1.) * smoothstep(.975,1.0,st) * smoothstep(60.0,160.0,a) * .7 * air;
  }
  col = pow(clamp(col,0.,1.), vec3(1./2.2)); outColor = vec4(col, 1.0);
}`;

export class Earth {
  constructor() {
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      vertexShader: 'in vec3 position; out vec2 ndc; void main(){ ndc = position.xy; gl_Position = vec4(position.xy,1.,1.); }',
      fragmentShader: frag,
      uniforms: {
        worldLand: { value: landTexture(land50, 8192, 4096, { lon0: -180, lon1: 180, lat0: -90, lat1: 90 }) },
        localLand: { value: landTexture(land10, 4096, 4096, LOCAL) },
        toEcef: { value: new THREE.Matrix3() }, invProj: { value: new THREE.Matrix4() }, camRot: { value: new THREE.Matrix3() },
        h: { value: 0 }, sun: { value: SUN }, box: { value: new THREE.Vector4(LOCAL.lon0, LOCAL.lat0, LOCAL.lon1, LOCAL.lat1) },
      },
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m);
  }

  render(renderer, camera, d, h) {
    const u = this.mat.uniforms, frame = localFrame(d);
    u.toEcef.value.copy(frame); u.h.value = Math.max(h, 0.05);
    u.invProj.value.copy(camera.projectionMatrixInverse); u.camRot.value.setFromMatrix4(camera.matrixWorld);
    renderer.render(this.scene, this.cam);
    return SUN.clone().applyMatrix3(frame.clone().transpose()); // 前・上・右 で見た太陽の向き
  }
}
