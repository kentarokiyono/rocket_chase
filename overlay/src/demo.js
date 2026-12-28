// 仕組みの動画用。全体の図 → 追尾の記録・雲台・配信画面を同じ時刻で描く → まとめ。
import { Screen } from './screen.js';
import { RigView } from './rig.js';
import { ViewSelector } from './view.js';
import { blank, resolve } from './mission.js';
import edit from '../../demo/edit.json';
import './demo.css';

const rows = window.KAIROS_LOG.rows, S = 1.5, $ = (s) => document.querySelector(s);
const screen = new Screen($('#screen'), S), rig = new RigView($('#rig canvas'), 520, 720, 1);
screen.hud.setPlan(resolve({ ...blank(), sound: true }));
const sel = new ViewSelector(), views = [], levels = []; for (const r of rows) { views.push(sel.update(r.t, r.state === 'TRACK')); levels.push(sel.level); }
const at = (v) => { let i = 0; while (i < edit.length - 2 && v > edit[i + 1][0]) i++; const [a, b] = [edit[i], edit[i + 1]]; return { t: a[1] + ((v - a[0]) * (b[1] - a[1])) / (b[0] - a[0]), speed: (b[1] - a[1]) / (b[0] - a[0]) }; };
const INTRO = 13, OUTRO = 10, PLAY = edit.at(-1)[0]; export const DURATION = INTRO + PLAY + OUTRO;
// 各時刻（打ち上げからの秒）から出す説明
const SAY = [
  [-9, '1. 山の上を見張る', '射場の方向にカメラを向けて待つ。\nロケットは約5秒後に山の上へ出てくる。'],
  [4.6, '2. ロケットを見つける', '山の上からまっすぐ昇る光を探す。\n鳥や船と間違えないよう、動き方で見分ける。'],
  [8, '3. 自動で追いかける', '炎の位置を測り、次の位置を予測して雲台を動かす。\n配信には、機体のまわりだけを切り出して使う。'],
  [25.3, '4. 雲に隠れたら、予測で動かす', '点線の枠が予測の位置。\n雲から出てきたら、また見つけて追う。'],
  [29.2, '3. 自動で追いかける', '炎の位置を測り、次の位置を予測して雲台を動かす。\n配信には、機体のまわりだけを切り出して使う。'],
  [39.2, '学校には、音が約40秒遅れて届く', '射場まで約14km。\n遠ざかるほど、音は小さく低くなる。'],
  [48.4, '4. 雲に隠れたら、予測で動かす', '点線の枠が予測の位置。\n雲から出てきたら、また見つけて追う。'],
  [54.5, '3. 自動で追いかける', '見えている間は、この動きを繰り返す。'],
  [127.4, '5. 見えなくなったら、CGに切り替える', '6秒見つからなければ、予定の飛行を再現したCGを出す。\n本番は、人が確かめてからボタンで切り替える。'],
];
const ease = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
const FULL = views.findIndex((v, i) => v === 'cg' && rows[i].t > 100), fullT = rows[FULL].t + 11;
// 丸めの差で画像がないときは隣のコマを使う
const load = (k, n, d = [1, -1]) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => (d.length ? load(k, n + d[0], [d[0] === 1 ? -2 : 0].filter(Boolean)).then(ok, ng) : ng(new Error(`${k}_${n}`))); i.src = `/out/demo/${k}_${n}.jpg`; });

const lerp = (a, b, k) => a + (b - a) * k, fade = (x, d = 0.6) => ease(x / d);
const WIRES = [[3.6, [[540, 440], [720, 440]]], [4.9, [[720, 490], [540, 490]], true], [6.6, [[1196, 440], [1284, 440]]], [9, [[960, 728], [960, 600]]]];
function intro(v) {
  document.querySelectorAll('#intro [data-at]').forEach((e) => { e.style.opacity = fade(v - e.dataset.at); });
  $('#wires').innerHTML = WIRES.map(([a, [p, q], back]) => { const k = ease((v - a) / 0.7), x = lerp(p[0], q[0], k), y = lerp(p[1], q[1], k), c = back ? '#ff7a3d' : '#ffffff', L = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], f = ((v * 0.55) % 1) * L; return k <= 0 ? '' : `<path d="M${p}L${x} ${y}" stroke="${c}" stroke-width="3"/><path d="M${x - u[0] * 14 - u[1] * 9} ${y - u[1] * 14 + u[0] * 9}L${x} ${y}L${x - u[0] * 14 + u[1] * 9} ${y - u[1] * 14 - u[0] * 9}" stroke="${c}" stroke-width="3" fill="none"/>` + (k >= 1 ? `<circle cx="${p[0] + u[0] * f}" cy="${p[1] + u[1] * f}" r="7" fill="${c}"/>` : ''); }).join('');
}

window.timeAt = (V) => at(Math.min(Math.max(V - INTRO, 0), PLAY)).t;
window.renderAt = async (V) => {
  // 図のあいだは、飛行中の様子を小さく見せておく
  const show = V < INTRO - 1.2, m0 = ease((V - (INTRO - 1.2)) / 1.2), v = Math.min(Math.max(V - INTRO, 0), PLAY), { t, speed } = show ? { t: 11 + V, speed: 1 } : at(v), i = Math.min(Math.max(Math.round((t - rows[0].t) * 30), 0), rows.length - 1), r = rows[i], past = t > rows.at(-1).t, view = past ? 'cg' : views[i], level = past ? 1 : levels[i];
  // 記録が終わったあとは最後の状態を出す
  const k = ease((t - fullT) / 1.4), pt = Math.min(t, rows.at(-1).t - 0.1), n = Math.round(pt * 30);
  if (k < 1) {
    const [m, a, b] = await Promise.all(['main', 'tele', 'wide'].map((k) => load(k, n)));
    $('#feed').getContext('2d').drawImage(m, 0, 0); draw('#tele', a, r, true); draw('#wide', b, r, false);
    rig.render(r.az, r.el, r.state, pt);
    $('#az').textContent = r.az.toFixed(1); $('#el').textContent = r.el.toFixed(1);
    const w = SAY.findLast((x) => t >= x[0]), u = SAY[SAY.indexOf(w) + 1]; $('#say b').textContent = w[1]; $('#say p').textContent = w[2]; $('#say').style.opacity = Math.min(fade((t - w[0]) / speed, 0.35), u ? fade((u[0] - t) / speed, 0.25) : 1);
  }
  screen.render(t, view, { cameraTag: '模擬映像', level, onAir: false });
  // 図の中の小さな画面 → 説明つきの画面 → 配信画面だけ
  const box = [lerp(1300, 40, m0), lerp(320, 40, m0), lerp(500 / 1280, 1, m0)], z = [lerp(box[0], 0, k), lerp(box[1], 0, k), lerp(box[2], 1.5, k)];
  $('#main').style.transform = `translate(${z[0]}px, ${z[1]}px) scale(${z[2]})`;
  const g = lerp(0.8, 1, m0); $('#rig').style.transform = `translate(${lerp(120 - 1360, 0, m0)}px, ${lerp(246 - 40, 0, m0)}px) scale(${g})`; $('#rig .read').style.opacity = m0;
  $('#low').style.opacity = ease((m0 - 0.6) / 0.4); $('#panels').style.opacity = (1 - k) * Math.min(fade(V - 1), 1); $('#main').style.opacity = show ? Math.min(fade(V - 6.6), fade(INTRO - 1.2 - V, 0.3)) : fade(V - INTRO + 1.2, 0.4);
  intro(V); $('#intro').style.opacity = 1 - ease(m0 / 0.25); $('#intro').hidden = m0 >= 1;
  const e = ease((V - INTRO - PLAY) / 0.8); $('#outro').style.opacity = e; $('#outro').hidden = e <= 0;
  $('#speed').textContent = speed > 1.4 ? `${Math.round(speed)}×` : ''; $('#speed').hidden = speed <= 1.4;
  return t;
};

function draw(id, img, r, tele) {
  const c = $(id), g = c.getContext('2d'), W = c.width, H = c.height; g.drawImage(img, 0, 0, W, H); g.lineWidth = 2.5;
  const col = r.state === 'TRACK' ? '#ff7a3d' : '#ffffff'; g.setLineDash(r.state === 'COAST' ? [5, 6] : []);
  if (tele) {
    if (r.aim[0] !== null) { const [x, y] = [r.aim[0] * W, r.aim[1] * H], q = 24; g.strokeStyle = col; g.strokeRect(x - q, y - q, 2 * q, 2 * q); }
  } else { const w = (W * Math.tan((3.185 * Math.PI) / 180)) / Math.tan((20 * Math.PI) / 180), h = (w * 9) / 16; g.strokeStyle = col; g.strokeRect((W - w) / 2, (H - h) / 2, w, h); }
}
window.ready = Promise.all([document.fonts.ready, screen.ready]).then(() => Promise.all(['200 20px Saira', '300 20px Saira', '400 20px Saira', '300 20px KJP', '400 20px KJP'].map((f) => document.fonts.load(f, 'あ1')))).then(() => DURATION);
