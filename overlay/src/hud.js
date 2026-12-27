import { geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';
import { feature } from 'topojson-client';
import land110 from 'world-atlas/land-110m.json';
import { EVENTS, altitude, clock, downrange, groundPoint, lastEvent, motion, nextEvent } from './flight.js';

const LAND = feature(land110, land110.objects.land);
const W = 870, H = 92, X0 = 26;
const step = (W - 2 * X0) / (EVENTS.length - 1);
// 横軸は出来事ごとに等間隔、縦は高度（平方根で圧縮）
const xAt = (t) => { if (t <= 0) return X0; const i = EVENTS.findIndex((e) => e.t > t); if (i < 0) return W - X0; const a = EVENTS[i - 1].t; return X0 + step * (i - 1 + (t - a) / (EVENTS[i].t - a)); };
const yAt = (t) => H - 14 - Math.sqrt(altitude(t) / 500) * (H - 30);
const curve = (to) => { let d = ''; for (let i = 0; i < EVENTS.length - 1; i++) for (let k = 0; k <= 30; k++) { const t = EVENTS[i].t + ((EVENTS[i + 1].t - EVENTS[i].t) * k) / 30; if (t > to) return d + `L${xAt(to).toFixed(1)} ${yAt(to).toFixed(1)}`; d += `${d ? 'L' : 'M'}${xAt(t).toFixed(1)} ${yAt(t).toFixed(1)}`; } return d; };

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="top"><div class="mission"><b>カイロスロケット4号機</b><span class="sub"></span></div><div class="tag"></div></div>
      <div class="event"><b></b><span></span></div>
      <div class="pip"><span>CG（想定）</span></div>
      <div class="globe"><canvas width="560" height="560"></canvas><span>想定の飛行経路</span></div>
      <div class="bar">
        <div class="clock"><time></time><div class="next"></div></div>
        <div class="profile"><svg viewBox="0 0 ${W} ${H}"><path class="all" d="${curve(9e9)}"/><path class="done"/>
          ${EVENTS.map((e) => `<circle class="node" cx="${xAt(e.t)}" cy="${yAt(e.t)}" r="4.5"/>`).join('')}<circle class="now" r="8"/></svg>
          <div class="labels">${EVENTS.map((e) => `<div style="left:${xAt(e.t)}px"><b>${e.name}</b><i>${e.t ? clock(e.t).slice(2) : '00:00'}</i></div>`).join('')}</div></div>
        <div class="nums"><div><b class="alt"></b><i>高度 km</i></div><div><b class="spd"></b><i>速度 km/s</i></div><p>高度・速度は想定</p></div>
      </div>`;
    this.$ = (s) => root.querySelector(s); this.nodes = [...root.querySelectorAll('.node')]; this.labels = [...root.querySelectorAll('.labels>div')];
    this.cv = this.$('canvas');
  }

  update(t, view, { cameraTag = '', aborted = null } = {}) {
    const shown = aborted ?? t, r = this.root, $ = this.$, m = motion(shown);
    r.dataset.view = view; r.classList.toggle('aborted', aborted !== null);
    $('.sub').textContent = view === 'cg' ? '予定の飛行をCGで再現' : '串本古座高校から撮影';
    $('.tag').textContent = view === 'cg' ? 'CG：実際の飛行データではありません' : cameraTag;
    $('.tag').hidden = view !== 'cg' && !cameraTag;
    $('time').textContent = clock(shown);
    const n = nextEvent(shown), l = lastEvent(shown);
    $('.next').textContent = aborted !== null ? '飛行を中断' : t < 0 ? 'まもなく打ち上げ' : n ? `次：${n.name}` : '';
    $('.done').setAttribute('d', shown > 0 ? curve(shown) : '');
    $('.now').setAttribute('cx', xAt(shown)); $('.now').setAttribute('cy', yAt(Math.max(shown, 0)));
    EVENTS.forEach((e, i) => { const on = e.t <= shown; this.nodes[i].classList.toggle('on', on); this.labels[i].classList.toggle('on', on); });
    const h = m.h; $('.alt').textContent = h < 10 ? h.toFixed(1) : h < 100 ? Math.round(h) : Math.round(h / 10) * 10;
    $('.spd').textContent = m.speed.toFixed(1);
    const age = l ? shown - l.t : 99, show = aborted === null && l && age < 9;
    $('.event').style.opacity = show ? Math.min(age / 0.4, 1, (9 - age) / 0.6) : 0;
    if (l) { $('.event b').textContent = l.name; $('.event span').textContent = l.note; }
    if (view === 'cg') this.globe(shown);
  }

  globe(t) {
    const g = this.cv.getContext('2d'), S = 560, d = downrange(t), here = groundPoint(d);
    const p = geoOrthographic().scale(238).translate([S / 2, S / 2]).clipAngle(90).rotate([-here[0] - 18, -here[1] - Math.max(14 - d / 300, 0)]), path = geoPath(p, g);
    const draw = (o, f, s, w) => { g.beginPath(); path(o); if (f) { g.fillStyle = f; g.fill(); } if (s) { g.strokeStyle = s; g.lineWidth = w; g.stroke(); } };
    const line = (a, b) => ({ type: 'LineString', coordinates: Array.from({ length: 90 }, (_, i) => groundPoint(a + ((b - a) * i) / 89)) });
    g.clearRect(0, 0, S, S);
    draw({ type: 'Sphere' }, '#0b2138'); draw(geoGraticule10(), null, 'rgba(160,190,220,.14)', 1.2); draw(LAND, '#5d7488');
    draw(line(0, 23760), null, 'rgba(255,255,255,.35)', 3); draw(line(0, Math.max(d, 1)), null, '#ff7a3d', 6);
    draw({ type: 'Sphere' }, null, 'rgba(170,205,240,.55)', 2.5);
    const q = p(here); g.beginPath(); g.arc(q[0], q[1], 10, 0, 7); g.fillStyle = '#fff'; g.fill();
  }
}
