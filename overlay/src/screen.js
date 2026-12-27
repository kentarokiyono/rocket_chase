import * as THREE from 'three';
import { Hud } from './hud.js';
import { RocketView } from './rocket.js';
import './style.css';

// 1280x720 を基準にした配信画面。scale は実際に描く細かさ。
export class Screen {
  constructor(root, scale = 1) {
    root.classList.add('screen');
    root.innerHTML = '<canvas class="gl"></canvas><div class="hud"></div>';
    this.scale = scale;
    this.gl = new THREE.WebGLRenderer({ canvas: root.querySelector('.gl'), antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.gl.setPixelRatio(1); this.gl.setSize(1280 * scale, 720 * scale, false); this.gl.setClearColor(0, 0);
    this.rocket = new RocketView(); this.hud = new Hud(root.querySelector('.hud'));
  }

  render(t, view, opts = {}) {
    const s = this.scale, gl = this.gl;
    this.hud.update(t, view, opts);
    gl.setScissorTest(false); gl.setViewport(0, 0, 1280 * s, 720 * s); gl.clear();
    if (view === 'cg') this.rocket.render(gl, t, { width: 1280 * s, height: 720 * s });
    else if (opts.aborted == null && t > -30) this.rocket.render(gl, t, { width: 208 * s, height: 244 * s, x: 1040 * s, y: (720 - 72 - 244) * s, inset: true });
  }
}
