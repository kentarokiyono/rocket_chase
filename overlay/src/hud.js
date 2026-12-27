import { geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import land110 from 'world-atlas/land-110m.json';
import { EVENTS, clock, downrange, groundPoint, lastEvent, motion, nextEvent } from './flight.js';

const LAND = feature(land110, land110.objects.land), W = 1184, N = EVENTS.length - 1;
// 横軸は出来事ごとに等間隔
const xAt = (t) => { if (t <= 0) return 0; const i = EVENTS.findIndex((e) => e.t > t); return i < 0 ? W : (W / N) * (i - 1 + (t - EVENTS[i - 1].t) / (EVENTS[i].t - EVENTS[i - 1].t)); };
const SHOW = 8; // 出来事の名前を大きく出す秒数

export class Hud {
  constructor(root, { numbers = false } = {}) {
    this.root = root; this.numbers = numbers;
    root.innerHTML = `
      <div class="mission">カイロス4号機</div><div class="tag"></div>
      <canvas class="globe" width="600" height="600"></canvas>
      <div class="clock"><time></time><span class="num"></span></div>
      <div class="next"><span></span><b></b></div>
      <div class="event"><b></b><span></span></div>
      <div class="line"><i class="done"></i><i class="now"></i>
        ${EVENTS.map((e, i) => `<div class="${i === 0 ? 'first' : i === N ? 'last' : ''}" style="left:${xAt(e.t)}px"><span>${e.name.replace(' ', '')}</span></div>`).join('')}</div>`;
    this.$ = (s) => root.querySelector(s); this.ticks = [...root.querySelectorAll('.line>div')];
  }

  update(t, view, { cameraTag = '', aborted = null, level = view === 'cg' ? 1 : 0 } = {}) {
    const now = aborted ?? t, $ = this.$, n = nextEvent(now), l = lastEvent(now), age = l ? now - l.t : 99, fresh = aborted === null && age < SHOW;
    this.root.dataset.view = view;
    $('.tag').textContent = view === 'cg' ? '予定の再現CG。実際の飛行データではありません' : cameraTag;
    $('time').textContent = clock(now);
    $('.done').style.width = $('.now').style.left = `${xAt(now)}px`;
    this.ticks.forEach((e, i) => e.classList.toggle('on', EVENTS[i].t <= now));
    const left = n ? Math.ceil(n.t - now) : 0;
    $('.next span').textContent = aborted !== null ? '' : n ? `${n.name.replace(' ', '')}まで` : '';
    $('.next b').textContent = aborted !== null ? '飛行中断' : !n ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    $('.next').style.opacity = fresh ? 0 : Math.min(l ? (age - SHOW) / 0.5 : 1, 1);
    $('.event').style.opacity = fresh ? Math.min(age / 0.6, 1, (SHOW - age) / 0.5) : 0;
    if (l) { $('.event b').textContent = l.name.replace(' ', ''); $('.event span').textContent = l.note; }
    if (this.numbers) { const m = motion(now); $('.num').textContent = `想定 ${m.h < 10 ? m.h.toFixed(1) : m.h < 100 ? Math.round(m.h) : Math.round(m.h / 10) * 10} km　${m.speed.toFixed(1)} km/s`; }
    $('.globe').style.opacity = level; if (level > 0) this.globe(now);
  }

  globe(t) {
    const g = $ctx(this.$('.globe')), S = 600, d = downrange(t), here = groundPoint(d);
    const p = geoOrthographic().scale(270).translate([S / 2, S / 2]).clipAngle(90).rotate([-here[0] - 18, -here[1] - Math.max(14 - d / 300, 0)]), path = geoPath(p, g);
    const draw = (o, s, w) => { g.beginPath(); path(o); g.strokeStyle = s; g.lineWidth = w; g.stroke(); };
    const line = (a, b) => ({ type: 'LineString', coordinates: Array.from({ length: 90 }, (_, i) => groundPoint(a + ((b - a) * i) / 89)) });
    g.clearRect(0, 0, S, S); g.beginPath(); path({ type: 'Sphere' }); g.fillStyle = 'rgba(3,7,12,.45)'; g.fill();
    draw(LAND, 'rgba(255,255,255,.55)', 1.8); draw({ type: 'Sphere' }, 'rgba(255,255,255,.75)', 1.8);
    draw(line(0, Math.max(d, 1)), '#ff7a3d', 5);
    const q = p(here); g.beginPath(); g.arc(q[0], q[1], 9, 0, 7); g.fillStyle = '#ff7a3d'; g.fill();
  }
}
const $ctx = (c) => c.getContext('2d');
