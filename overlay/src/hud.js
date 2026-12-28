import { geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import land110 from 'world-atlas/land-110m.json';
import { clock, downrange, groundPoint, motion } from './flight.js';
import { FIRST_DELAY } from './acoustics.js';
import { blank, resolve, soundAllowed, toReference } from './mission.js';

const LAND = feature(land110, land110.objects.land), W = 1184;
const HOLD = 8; // 出来事の名前を大きく出す秒数

export class Hud {
  constructor(root, { numbers = false } = {}) {
    this.root = root; this.numbers = numbers; this.$ = (s) => root.querySelector(s);
    root.innerHTML = `
      <div class="id"><img class="logo" alt=""><div><div class="mission"></div><dl class="info"></dl></div></div><div class="tag"></div><div class="notice"></div>
      <canvas class="globe" width="600" height="600"></canvas>
      <div class="clock"><time></time><span class="num"></span></div>
      <div class="next"><span></span><b></b></div>
      <div class="delay"></div>
      <div class="event"><b></b><span></span></div>
      <div class="line"><i class="done"></i><i class="now"></i></div>`;
    this.setPlan(resolve(blank()));
  }

  // 入力された文字は textContent で入れる
  setPlan(plan) {
    const $ = this.$, el = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; }, s = plan.show;
    this.plan = plan; this.events = plan.events.filter((e) => e.on);
    const logo = Boolean(plan.logo && s.logo); if (logo) $('.logo').src = plan.logo;
    $('.mission').textContent = plan.name; $('.notice').textContent = plan.notice;
    $('.info').replaceChildren(...plan.info.flatMap((r) => [el('dt', r.label), el('dd', r.value)]));
    this.ticks.forEach((e) => e.remove());
    this.events.forEach((e, i) => { const d = document.createElement('div'); d.className = i === 0 ? 'first' : i === this.events.length - 1 ? 'last' : ''; d.style.left = `${this.x(e.t)}px`; d.append(el('span', e.name)); $('.line').append(d); });
    for (const [q, on] of [['.id', logo || s.name || plan.info.length], ['.logo', logo], ['.mission', s.name], ['.info', plan.info.length], ['.clock time', s.clock], ['.event', s.event], ['.line', s.line], ['.globe', s.globe], ['.num', s.numbers || this.numbers]]) $(q).classList.toggle('off', !on);
  }
  get ticks() { return [...this.root.querySelectorAll('.line>div')]; }

  // 横軸は出来事ごとに等間隔
  x(t) { const v = this.events, i = v.findIndex((e) => e.t > t); if (t <= 0) return 0; return i < 0 ? W : (W / (v.length - 1)) * (i - 1 + (t - v[i - 1].t) / (v[i].t - v[i - 1].t)); }

  update(t, view, { cameraTag = '', aborted = null, waiting = false, launch = '', onAir = false, level = view === 'cg' ? 1 : 0 } = {}) {
    const now = aborted ?? t, $ = this.$, n = this.events.find((e) => e.t > now), l = this.events.filter((e) => e.t <= now).pop(), age = l ? now - l.t : 99, fresh = aborted === null && age < HOLD, ref = toReference(this.plan.events, now);
    this.root.dataset.view = view; this.root.parentElement.style.setProperty('--cg', level); this.root.classList.toggle('on-air', view !== 'cg' && onAir);
    $('.tag').textContent = [view === 'cg' ? '予定の再現CG。実際の飛行データではありません' : this.plan.show.tag ? cameraTag : '', soundAllowed(this.plan, view) ? '音は合成' : ''].filter(Boolean).join('　');
    // 無音の理由が分かるように、最初の音が学校に届くまでの秒数を出す
    $('.delay').textContent = this.plan.sound && aborted === null && !waiting && t >= 0 && t < FIRST_DELAY ? `打ち上げの音が届くまで 約${Math.ceil(FIRST_DELAY - t)}秒` : '';
    $('time').textContent = waiting ? 'T−00:00' : clock(now);
    $('.done').style.width = $('.now').style.left = `${this.x(now)}px`;
    this.ticks.forEach((e, i) => e.classList.toggle('on', this.events[i].t <= now));
    const left = n ? Math.ceil(n.t - now) : 0;
    const [cap, big] = aborted !== null ? ['', '飛行中断'] : waiting ? ['', '打ち上げ確認中'] : now < 0 && launch ? ['打ち上げ予定', launch] : n ? [`${n.name}まで`, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`] : ['', ''];
    $('.next span').textContent = cap; $('.next b').textContent = big; $('.next').classList.toggle('off', !big || (!this.plan.show.next && aborted === null && !waiting));
    const quiet = fresh && this.plan.show.event; $('.next').style.opacity = quiet ? 0 : Math.min(l && this.plan.show.event ? (age - HOLD) / 0.5 : 1, 1);
    $('.event').style.opacity = fresh ? Math.min(age / 0.6, 1, (HOLD - age) / 0.5) : 0;
    if (l) { $('.event b').textContent = l.name; $('.event span').textContent = l.note; }
    if (this.numbers || this.plan.show.numbers) { const m = motion(ref); $('.num').textContent = `想定 ${m.h < 10 ? m.h.toFixed(1) : m.h < 100 ? Math.round(m.h) : Math.round(m.h / 10) * 10} km　${m.speed.toFixed(1)} km/s`; }
    $('.globe').style.opacity = level; if (level > 0 && this.plan.show.globe) this.globe(ref);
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
