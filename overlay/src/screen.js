import * as THREE from 'three';
import { Hud } from './hud.js';
import { toReference } from './mission.js';
import { RocketView } from './rocket.js';
import './style.css';

// 1280x720 を基準にした配信画面。scale は実際に描く細かさ。
export class Screen {
  constructor(root, scale = 1, opts = {}) {
    root.classList.add('screen');
    root.innerHTML = '<canvas class="gl"></canvas><div class="shade"></div><div class="hud"></div>';
    this.size = { width: Math.round(1280 * scale), height: Math.round(720 * scale) };
    this.canvas = root.querySelector('.gl');
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, preserveDrawingBuffer: true });
    this.gl.setPixelRatio(1); this.gl.setSize(this.size.width, this.size.height, false); this.gl.setClearColor(0, 0);
    this.rocket = new RocketView(this.gl, this.size); this.ready = this.rocket.ready; this.hud = new Hud(root.querySelector('.hud'), opts);
  }

  render(t, view, opts = {}) {
    const level = opts.level ?? (view === 'cg' ? 1 : 0);
    this.hud.update(t, view, { ...opts, level });
    this.canvas.style.opacity = level;
    if (level > 0) this.rocket.render(toReference(this.hud.plan.events, t));
  }
}
