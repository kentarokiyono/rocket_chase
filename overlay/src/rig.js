import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 雲台の概略3D。寸法mm、x=右 y=前 z=上。設計モデルの主要寸法に合わせ、カメラは 4K USB 機に置き換えた。
const M = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const cream = M(0xe6e8ea, 0.5), orange = M(0xb9bfc6, 0.45, 0.2), dark = M(0x1b1e22, 0.45), grey = M(0x4a4f56, 0.4, 0.5), alu = M(0xb9bdc2, 0.35, 0.7),
  box = M(0x4a5058), red = M(0xd3201f, 0.4), yellow = M(0xf0b429), steel = M(0xc9ccd0, 0.25, 0.9), glass = M(0x27477a, 0.05, 0.4);
const add = (g, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
const B = (w, d, h, r = 4) => new RoundedBoxGeometry(w, d, h, 4, r);
const cx = (r, l, seg = 48, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2); // x方向
const cy = (r, l, seg = 48, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg);                       // y方向
const cz = (r, l, seg = 64, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateX(Math.PI / 2);  // z方向
const tube = (a, b, r) => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, r, 20);
// yz平面の輪郭を x 方向に押し出す
const plate = (pts, x, t) => { const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))); return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 32 }).applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); };
const arm = (w0, w1, z0, z1) => { const p = [[-w0 / 2, z0], [w0 / 2, z0]]; for (let i = 0; i <= 24; i++) { const a = (Math.PI * i) / 24; p.push([(w1 / 2) * Math.cos(a), z1 + (w1 / 2) * Math.sin(a)]); } return p; };

export class RigView {
  constructor(canvas, width, height, scale) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.gl.setPixelRatio(1); this.gl.setSize(width * scale, height * scale, false);
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap; this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    const sc = (this.scene = new THREE.Scene()), BG = 0x05080c; sc.background = new THREE.Color(BG); sc.fog = new THREE.Fog(BG, 1700, 4200);
    this.cam = new THREE.PerspectiveCamera(30, width / height, 10, 9000); this.cam.up.set(0, 0, 1);
    const key = new THREE.DirectionalLight(0xffffff, 3.2), back = new THREE.DirectionalLight(0xbfd8ff, 2.6); key.position.set(-1500, -500, 1500); back.position.set(900, 1400, 700);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; Object.assign(key.shadow.camera, { left: -600, right: 600, top: 600, bottom: -600, near: 100, far: 4000 });
    sc.add(key, back, new THREE.HemisphereLight(0xdfe9f5, 0x20262e, 0.9));
    // 方位の目盛り。10度ごとの線と、いま向いている方位の印
    const seg = [], RAD = Math.PI / 180, Z = -110;
    for (let d = 0; d < 360; d += 5) { const r0 = 250, r1 = d % 90 ? (d % 10 ? 257 : 264) : 278; seg.push(r0 * Math.sin(d * RAD), r0 * Math.cos(d * RAD), Z, r1 * Math.sin(d * RAD), r1 * Math.cos(d * RAD), Z); }
    const lm = (o) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, fog: false });
    const ticks = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); sc.add(new THREE.LineSegments(ticks, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, fog: false })));
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(249.4, 250.6, 180), lm(0.55)); ringMesh.position.z = Z; sc.add(ringMesh);

    const fix = new THREE.Group(); sc.add(fix);
    add(fix, cz(38, 8), dark, 0, 0, -62); add(fix, cz(15, 266), dark, 0, 0, -197); add(fix, cz(36, 42), dark, 0, 0, -149);
    for (let i = 0; i < 3; i++) { const g = new THREE.Group(); g.rotation.z = (i * 2 * Math.PI) / 3 + 0.5; fix.add(g); add(g, tube([36, 0, -145], [215, 0, -560], 13.5), dark); add(g, tube([200, 0, -525], [380, 0, -942], 10), grey); add(g, tube([205, 0, -537], [225, 0, -583], 17.5), dark); add(g, tube([372, 0, -924], [386, 0, -956], 15), dark); }
    const slot = new THREE.Shape(); slot.absarc(0, 0, 86, Math.PI, 0, false); slot.lineTo(42, 92); slot.absarc(0, 92, 42, 0, Math.PI, false); slot.lineTo(-86, 0);
    const baseGeo = new THREE.ExtrudeGeometry(slot, { depth: 48, bevelEnabled: true, bevelSize: 4, bevelThickness: 4, bevelSegments: 4, curveSegments: 48 });
    const base = new THREE.Group(); base.rotation.z = 2.2; fix.add(base); add(base, baseGeo, cream, 0, 0, -53); add(base, B(42, 42, 40), grey, 0, 88, -77);
    add(base, B(50, 24, 38, 6), cream, 0, -84, -29); add(base, cy(20, 5), yellow, 0, -98, -29); add(base, cy(14, 12), red, 0, -106, -29);

    const pan = (this.pan = new THREE.Group()); sc.add(pan);
    add(pan, cz(78, 13), alu, 0, 0, 6.5); for (let i = 0; i < 36; i++) { const g = new THREE.Group(); g.rotation.z = (i * Math.PI) / 18; pan.add(g); add(g, new THREE.BoxGeometry(i % 9 ? 4 : 10, 1.4, 0.6), dark, 72, 0, 13.2); }
    add(pan, new THREE.BoxGeometry(199, 80, 12), cream, 0, 0, 19); add(pan, plate(arm(90, 50, 13, 150), 90, 10), cream); add(pan, plate(arm(90, 50, 13, 150), -100, 10), cream);
    add(pan, B(40, 42, 42), grey, 70, 0, 59); add(pan, cx(8, 14), alu, 108, 0, 59); add(pan, cx(10, 2), alu, 114, 0, 59);
    // ベルト（大小のプーリーの共通接線）
    const D = 91, th = Math.acos((45 - 8) / D), belt = new THREE.Shape(), rim = (o) => { const s = o ? 1.6 : 0, q = o ? new THREE.Shape() : new THREE.Path(); q.absarc(0, 150, 45 + s, -Math.PI / 2 + th, (3 * Math.PI) / 2 - th, false); q.absarc(0, 59, 8 + s, (3 * Math.PI) / 2 - th, -Math.PI / 2 + th, false); return q; };
    const ring = rim(true); ring.holes.push(rim(false));
    add(pan, new THREE.ExtrudeGeometry(ring, { depth: 6, bevelEnabled: false, curveSegments: 48 }).applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 104.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)), dark);
    add(pan, B(24, 66, 72, 6), box, -112, 0, 78); this.led = add(pan, new THREE.SphereGeometry(3.5, 16, 12), new THREE.MeshBasicMaterial({ color: 0x888888 }), -124, -20, 104);

    const tilt = (this.tilt = new THREE.Group()); tilt.position.z = 150; pan.add(tilt);
    add(tilt, B(168, 60, 7, 3), orange, 0, 0, -41.5); add(tilt, B(100, 108, 7, 3), orange, 0, 4, -41.5);
    for (const x of [77, -84]) add(tilt, plate(arm(44, 34, -44, 0), x, 7), orange);
    add(tilt, cx(6, 33), steel, 100, 0, 0); add(tilt, cx(6, 40), steel, -97, 0, 0);
    const wheel = new THREE.Shape(); wheel.absarc(0, 0, 45, 0, 7); for (let i = 0; i < 6; i++) { const h = new THREE.Path(); h.absarc(27 * Math.cos(i * 1.0472), 27 * Math.sin(i * 1.0472), 10, 0, 7); wheel.holes.push(h); }
    add(tilt, new THREE.ExtrudeGeometry(wheel, { depth: 11, bevelEnabled: false, curveSegments: 48 }).applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 102, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)), orange);
    // 望遠: 4K USBカメラ + 5-50mm レンズ、左に広角
    add(tilt, B(46, 40, 46, 3), dark, 0, -32, -14); add(tilt, cy(16, 12), steel, 0, -6, -14); add(tilt, cy(19, 30), dark, 0, 14, -14); add(tilt, cy(21.5, 9), grey, 0, 32, -14); add(tilt, cy(20, 34), dark, 0, 53, -14); add(tilt, cy(23, 12), dark, 0, 76, -14);
    add(tilt, cy(18.5, 1.5), glass, 0, 82.2, -14); add(tilt, B(22, 50, 6, 2), alu, 0, 2, -36);
    add(tilt, B(26, 24, 28, 3), grey, -50, 32, -24); add(tilt, cy(9, 14), dark, -50, 50, -23); add(tilt, cy(6.5, 1), glass, -50, 57.4, -23);
    // 望遠の向き
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 4000, 12).translate(0, 2084, 0), new THREE.MeshBasicMaterial({ color: 0xff7a3d, fog: false })); this.beam.position.z = -14; tilt.add(this.beam);
    const mark = new THREE.Mesh(new THREE.CircleGeometry(7, 32), new THREE.MeshBasicMaterial({ color: 0xff7a3d, fog: false, side: THREE.DoubleSide })); mark.position.set(0, 250, -109); pan.add(mark);
  }

  render(az, el, state, t) {
    this.pan.rotation.z = (-az * Math.PI) / 180; this.tilt.rotation.x = (el * Math.PI) / 180;
    this.led.material.color.set({ TRACK: 0x35d06a, COAST: 0xffb020 }[state] ?? 0xd0d8e0);
    const a = -2.02 + 0.22 * Math.sin(t * 0.03), r = 1620;
    this.cam.position.set(r * Math.cos(a), r * Math.sin(a), 520); this.cam.lookAt(0, 0, -60); this.gl.render(this.scene, this.cam);
  }
}
