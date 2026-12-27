// デモ動画用。追尾の記録・雲台・配信画面を同じ時刻で描く。
import { Screen } from './screen.js';
import { RigView } from './rig.js';
import { ViewSelector } from './view.js';
import edit from '../../demo/edit.json';
import './demo.css';

const rows = window.KAIROS_LOG.rows, S = 1.5, $ = (s) => document.querySelector(s);
const screen = new Screen($('#screen'), S), rig = new RigView($('#rig canvas'), 520, 720, 1);
const sel = new ViewSelector(), views = [], levels = []; for (const r of rows) { views.push(sel.update(r.t, r.state === 'TRACK')); levels.push(sel.level); }
const STATE = { IDLE: '停止', STANDBY: '待機', TRACK: '追尾中', COAST: '予測で追従', HOLD: '停止して待機', MANUAL: '手動' };
const at = (v) => { let i = 0; while (i < edit.length - 2 && v > edit[i + 1][0]) i++; const [a, b] = [edit[i], edit[i + 1]]; return { t: a[1] + ((v - a[0]) * (b[1] - a[1])) / (b[0] - a[0]), speed: (b[1] - a[1]) / (b[0] - a[0]) }; };
export const DURATION = edit.at(-1)[0];
const ease = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
const FULL = views.findIndex((v, i) => v === 'cg' && rows[i].t > 100), fullT = rows[FULL].t + 14;
// 丸めの差で画像がないときは隣のコマを使う
const load = (k, n, d = [1, -1]) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => (d.length ? load(k, n + d[0], [d[0] === 1 ? -2 : 0].filter(Boolean)).then(ok, ng) : ng(new Error(`${k}_${n}`))); i.src = `/out/demo/${k}_${n}.jpg`; });

function chart(t) {
  const c = $('#chart'), g = c.getContext('2d'), W = c.width, H = c.height, x = (s) => ((s + 3) / 148) * (W - 14), y = (v) => H - 6 - (v / 120) * (H - 16);
  const cut = rows.filter((r) => r.t <= t), end = cut.at(-1);
  g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, H - 6, W, 1.5);
  // 見失っていた区間は破線
  const line = (f, col) => { let on = null; const end1 = () => on !== null && g.stroke(); g.strokeStyle = col; g.lineWidth = 3; cut.forEach((r, i) => { if (r.t < -3 || i % 4) return; const s = r.state === 'COAST', px = x(r.t), py = y(Math.max(f(r), 0)); if (s !== on) { if (on !== null) g.lineTo(px, py); end1(); g.beginPath(); g.setLineDash(s ? [3, 7] : []); g.moveTo(px, py); on = s; } else g.lineTo(px, py); }); end1(); g.setLineDash([]); g.beginPath(); g.arc(x(end.t), y(Math.max(f(end), 0)), 6, 0, 7); g.fillStyle = col; g.fill(); };
  line((r) => r.az - 48.3, '#ffffff'); line((r) => r.el, '#ff7a3d');
}

window.renderAt = async (v) => {
  const { t, speed } = at(v), i = Math.min(Math.max(Math.round((t - rows[0].t) * 30), 0), rows.length - 1), r = rows[i], past = t > rows.at(-1).t, view = past ? 'cg' : views[i], level = past ? 1 : levels[i];
  // 記録が終わったあとは最後の状態を出す
  const k = ease((t - fullT) / 1.4), pt = Math.min(t, rows.at(-1).t - 0.1), n = Math.round(pt * 30);
  if (k < 1) {
    const [m, a, b] = await Promise.all(['main', 'tele', 'wide'].map((k) => load(k, n)));
    $('#feed').getContext('2d').drawImage(m, 0, 0); draw('#tele', a, r, true); draw('#wide', b, r, false);
    rig.render(r.az, r.el, r.state, pt); chart(pt);
    $('#state').textContent = STATE[r.state]; $('#state').dataset.s = r.state;
    $('#az').textContent = r.az.toFixed(1); $('#el').textContent = r.el.toFixed(1);
    $('#err').textContent = r.burning && r.t > 3.6 ? `${r.error.toFixed(2)}°` : '';
  }
  $('#errcap').hidden = !$('#err').textContent;
  screen.render(t, view, { cameraTag: '模擬映像', level });
  const s = 1 + 0.5 * k; // 後半は配信画面を全画面に広げる
  $('#main').style.transform = `translate(${40 * (1 - k)}px, ${40 * (1 - k)}px) scale(${s})`; $('#panels').style.opacity = 1 - k;
  $('#speed').textContent = speed > 1.05 ? `${Math.round(speed)}×` : ''; $('#speed').hidden = speed <= 1.05;
  return t;
};

function draw(id, img, r, tele) {
  const c = $(id), g = c.getContext('2d'), W = c.width, H = c.height; g.drawImage(img, 0, 0, W, H); g.lineWidth = 2.5;
  const col = r.state === 'TRACK' ? '#ff7a3d' : '#ffffff'; g.setLineDash(r.state === 'COAST' ? [5, 6] : []);
  if (tele) {
    if (r.aim[0] !== null) { const [x, y] = [r.aim[0] * W, r.aim[1] * H], q = 24; g.strokeStyle = col; g.strokeRect(x - q, y - q, 2 * q, 2 * q); }
  } else { const w = (W * Math.tan((3.185 * Math.PI) / 180)) / Math.tan((20 * Math.PI) / 180), h = (w * 9) / 16; g.strokeStyle = col; g.strokeRect((W - w) / 2, (H - h) / 2, w, h); }
}
window.ready = Promise.all([document.fonts.ready, screen.ready]).then(() => Promise.all(['200 20px Saira', '300 20px Saira', '400 20px Saira', '700 20px Saira', '300 20px KJP', '400 20px KJP'].map((f) => document.fonts.load(f, 'あ1')))).then(() => DURATION);
