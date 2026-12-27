// 公開ページの映像。CG だけを描く。
import { RocketView } from '../overlay/src/rocket.js';
import * as THREE from '../overlay/node_modules/three/build/three.module.js';
import { CLIPS } from './clips.js';

const size = { width: 1280, height: 720 }, canvas = document.querySelector('canvas'), gl = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
gl.setPixelRatio(1); gl.setSize(size.width, size.height, false); const view = new RocketView(gl, size);
window.ready = view.ready;
window.renderAt = (v) => { let a = 0; for (const c of CLIPS) { if (v < a + c.sec) return view.render(c.from + v - a); a += c.sec; } };
