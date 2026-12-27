// デモ動画用。追尾の記録・雲台・配信画面を同じ時刻で描く。
import { Screen } from './screen.js';
import { RigView } from './rig.js';
import { ViewSelector } from './view.js';
import edit from '../../demo/edit.json';
import './demo.css';

const rows = window.KAIROS_LOG.rows, S = 1.5, $ = (s) => document.querySelector(s);
const screen = new Screen($('#screen'), S), rig = new RigView($('#rig canvas'), 600, 702, 1);
const sel = new ViewSelector(), views = rows.map((r) => sel.update(r.t, r.state === 'TRACK'));
const STATE = { IDLE: '停止', STANDBY: '射点で待機', TRACK: '追尾中', COAST: '見失い：予測で追従', HOLD: '停止して待機', MANUAL: '手動' };
const at = (v) => { let i = 0; while (i < edit.length - 2 && v > edit[i + 1][0]) i++; const [a, b] = [edit[i], edit[i + 1]]; return { t: a[1] + ((v - a[0]) * (b[1] - a[1])) / (b[0] - a[0]), speed: (b[1] - a[1]) / (b[0] - a[0]) }; };
export const DURATION = edit.at(-1)[0];
const ease = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
const FULL = views.findIndex((v, i) => v === 'cg' && rows[i].t > 100), fullT = rows[FULL].t + 14;
// 丸めの差で画像がないときは隣のコマを使う
const load = (k, n, d = [1, -1]) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => (d.length ? load(k, n + d[0], [d[0] === 1 ? -2 : 0].filter(Boolean)).then(ok, ng) : ng(new Error(`${k}_${n}`))); i.src = `/out/demo/${k}_${n}.jpg`; });

function chart(t) {
  const c = $('#chart'), g = c.getContext('2d'), W = c.width, H = c.height, x = (s) => 64 + ((s + 6) / 151) * (W - 80), y = (v) => H - 34 - (v / 120) * (H - 56);
  g.clearRect(0, 0, W, H); g.font = '20px "Barlow Semi Condensed", KJP'; g.lineWidth = 1.5;
  for (const v of [0, 40, 80, 120]) { g.strokeStyle = '#2b3f50'; g.beginPath(); g.moveTo(64, y(v)); g.lineTo(W - 16, y(v)); g.stroke(); g.fillStyle = '#a9bbc9'; g.textAlign = 'right'; g.fillText(`${v}°`, 54, y(v) + 7); }
  g.textAlign = 'center'; for (const s of [0, 30, 60, 90, 120]) g.fillText(s ? `${s}秒` : '打ち上げ', x(s), H - 6);
  // 見失っていた区間
  g.fillStyle = 'rgba(255,176,32,.28)'; for (const r of rows) if (r.t <= t && r.state === 'COAST') g.fillRect(x(r.t), y(120), (W - 80) / 4530 + 0.6, y(0) - y(120));
  const line = (f, col) => { g.strokeStyle = col; g.lineWidth = 4; g.beginPath(); rows.forEach((r, i) => { if (r.t > t || i % 6) return; g.lineTo(x(r.t), y(Math.max(f(r), 0))); }); g.stroke(); };
  line((r) => r.az - 48.3, '#6db7ff'); line((r) => r.el, '#ff7a3d');
}

window.renderAt = async (v) => {
  const { t, speed } = at(v), i = Math.min(Math.max(Math.round((t - rows[0].t) * 30), 0), rows.length - 1), r = rows[i], view = t > rows.at(-1).t ? 'cg' : views[i];
  // 記録が終わったあとは最後の状態を出す
  const k = ease((t - fullT) / 1.4), pt = Math.min(t, rows.at(-1).t - 0.1), n = Math.round(pt * 30);
  if (k < 1) {
    const [m, a, b] = await Promise.all(['main', 'tele', 'wide'].map((k) => load(k, n)));
    $('#feed').getContext('2d').drawImage(m, 0, 0); draw('#tele', a, r, true); draw('#wide', b, r, false);
    rig.render(r.az, r.el, r.state, pt); chart(pt);
    $('#state').textContent = STATE[r.state]; $('#state').dataset.s = r.state;
    $('#az').textContent = r.az.toFixed(1); $('#el').textContent = r.el.toFixed(1);
    $('#rate').textContent = Math.hypot(r.pan_rate, r.tilt_rate).toFixed(1); $('#err').textContent = r.burning && r.t > 3.6 ? r.error.toFixed(2) : '–';
  }
  screen.render(t, view, { cameraTag: '模擬映像' });
  const s = 0.975 + (1.5 - 0.975) * k; // 後半は配信画面を全画面に広げる
  $('#main').style.transform = `translate(${24 * (1 - k)}px, ${54 * (1 - k)}px) scale(${s})`; $('#panels').style.opacity = 1 - k;
  $('#speed').textContent = speed > 1.05 ? `${Math.round(speed)}倍速` : ''; $('#speed').hidden = speed <= 1.05;
  return t;
};

function draw(id, img, r, tele) {
  const c = $(id), g = c.getContext('2d'), W = c.width, H = c.height; g.drawImage(img, 0, 0, W, H); g.lineWidth = 3;
  const col = r.state === 'TRACK' ? '#35d06a' : r.state === 'COAST' ? '#ffb020' : '#ffffff';
  if (tele) {
    g.strokeStyle = '#ffffffb0'; g.strokeRect((r.crop[0] - 0.25) * W, (r.crop[1] - 0.25) * H, W / 2, H / 2);
    if (r.aim[0] !== null) { const [x, y] = [r.aim[0] * W, r.aim[1] * H], q = 26; g.strokeStyle = col; g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + a * q, y + b * (q - 12)); g.lineTo(x + a * q, y + b * q); g.lineTo(x + a * (q - 12), y + b * q); } g.stroke(); }
  } else { const w = (W * Math.tan((3.185 * Math.PI) / 180)) / Math.tan((20 * Math.PI) / 180), h = (w * 9) / 16; g.strokeStyle = col; g.strokeRect((W - w) / 2, (H - h) / 2, w, h); }
}
window.ready = document.fonts.ready.then(() => Promise.all(['500 20px "Barlow Semi Condensed"', '600 20px "Barlow Semi Condensed"', '400 20px KJP', '700 20px KJP'].map((f) => document.fonts.load(f, 'あ1')))).then(() => DURATION);
