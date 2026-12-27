import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 雲台の概略3D。寸法mm、x=右 y=前 z=上。設計モデルの主要寸法に合わせ、カメラは 4K USB 機に置き換えた。
const M = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const cream = M(0xe9e6df), orange = M(0xe4642b, 0.5), dark = M(0x26282b, 0.5), grey = M(0x54575c, 0.45, 0.5), alu = M(0xb9bdc2, 0.35, 0.7),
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
    const sc = (this.scene = new THREE.Scene()); sc.background = new THREE.Color(0x9fc0da); sc.fog = new THREE.Fog(0xb9d2e4, 9000, 60000);
    this.cam = new THREE.PerspectiveCamera(30, width / height, 10, 90000); this.cam.up.set(0, 0, 1);
    const sun = new THREE.DirectionalLight(0xffe7c8, 3.6); // 打ち上げ時の太陽: 方位226° 仰角21°
    sun.position.set(-1343, -1297, 1100); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4;
    Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 100, far: 5000 }); sc.add(sun, new THREE.HemisphereLight(0xcfe3f5, 0x8a8578, 1.7));
    // 屋上
    const floorZ = -956; add(sc, new THREE.BoxGeometry(9000, 9000, 60), M(0xa9a59b, 0.95), 0, 0, floorZ - 30);
    for (let i = -4; i <= 4; i++) { add(sc, new THREE.BoxGeometry(9000, 9, 3), M(0x8f8b82, 1), 0, i * 1000, floorZ); add(sc, new THREE.BoxGeometry(9, 9000, 3), M(0x8f8b82, 1), i * 1000, 0, floorZ); }
    add(sc, new THREE.BoxGeometry(9000, 180, 420), M(0xc4c0b6, 0.9), 0, 4500, floorZ + 210); add(sc, new THREE.BoxGeometry(180, 9000, 420), M(0xc4c0b6, 0.9), 4500, 0, floorZ + 210);
    const hill = new THREE.Shape(); hill.moveTo(-60000, -9000);
    for (let i = 0; i <= 160; i++) { const x = -60000 + 750 * i; hill.lineTo(x, 250 * Math.sin(i * 0.31) + 330 * Math.sin(i * 0.13 + 1) + 150 * Math.sin(i * 0.77)); }
    hill.lineTo(60000, -9000);
    for (const [r, c, s] of [[52000, 0x7f9aa6, 1.5], [38000, 0x5f7d6c, 1]]) { const m = new THREE.Mesh(new THREE.ShapeGeometry(hill), new THREE.MeshBasicMaterial({ color: c, fog: false })); m.rotation.set(Math.PI / 2, 0, 0); const h = new THREE.Group(); m.position.y = r; m.scale.y = s; h.rotation.z = -0.84; h.add(m); sc.add(h); }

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
    // 望遠の視野
    const L = 5200, w = L * Math.tan((3.2 * Math.PI) / 180), beam = new THREE.CylinderGeometry(w * 1.15, 14, L, 4, 1, true).rotateY(Math.PI / 4); beam.translate(0, L / 2 + 84, 0);
    this.beam = new THREE.Mesh(beam, new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false })); this.beam.position.z = -14; tilt.add(this.beam);
  }

  render(az, el, state, t) {
    this.pan.rotation.z = (-az * Math.PI) / 180; this.tilt.rotation.x = (el * Math.PI) / 180;
    this.led.material.color.set({ TRACK: 0x35d06a, COAST: 0xffb020 }[state] ?? 0xd0d8e0);
    const a = -2.02 + 0.22 * Math.sin(t * 0.03), r = 1480;
    this.cam.position.set(r * Math.cos(a), r * Math.sin(a), 330); this.cam.lookAt(20, 20, 30); this.gl.render(this.scene, this.cam);
  }
}
