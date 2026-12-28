// 操作画面。OBS のカスタムブラウザドックで開く。入力は「配信に反映」を押すまで配信に出ない。
import { Hud } from './hud.js';
import { Store } from './store.js';
import { FIRST_DELAY } from './acoustics.js';
import { EVENTS, clock } from './flight.js';
import { SHOW, cameraTag, formatTime, freshLive, launchLabel, liftoffAt, missionTime, resolve } from './mission.js';
import './control.css';

const $ = (s) => document.querySelector(s), form = $('#form');
let logo = '', seen = 0, audio = 'off', onAir = 'camera', draft, plan, shown, dirty = false;
const store = new Store((b) => { seen = Date.now(); onAir = b.view; audio = b.sound; });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const field = (name, o = {}) => el('input', { name, ...o });

EVENTS.slice(1).forEach((e, i) => {
  const n = e.name.replace(' ', '');
  const on = field(`e${i}.on`, { type: 'checkbox' }), time = field(`e${i}.time`, { placeholder: formatTime(e.t), maxLength: 8 }), name = field(`e${i}.name`, { placeholder: n, maxLength: 12 }), note = field(`e${i}.note`, { placeholder: e.note, maxLength: 28 });
  on.ariaLabel = `${n}を表示`; time.ariaLabel = `${n}の時間`; name.ariaLabel = `${n}の名前`; note.ariaLabel = `${n}の説明`; time.className = 'time';
  const err = el('em'); err.dataset.err = `event${i}`; $('#events').append(el('div', { className: 'item' }, on, time, name, note, err));
});
for (let i = 0; i < 4; i++) {
  const on = field(`i${i}.on`, { type: 'checkbox' }), label = field(`i${i}.label`, { placeholder: '項目', maxLength: 10 }), value = field(`i${i}.value`, { placeholder: '内容', maxLength: 28 });
  on.ariaLabel = `公開情報${i + 1}を表示`; label.ariaLabel = `公開情報${i + 1}の項目`; value.ariaLabel = `公開情報${i + 1}の内容`; $('#info').append(el('div', { className: 'item info-row' }, on, label, value));
}
for (const [k, n] of Object.entries(SHOW)) $('#show').append(el('label', {}, field(`s.${k}`, { type: 'checkbox' }), ` ${n}`));
$('#when').append(new Option('いま', 'now'), new Option('打ち上げ前', '-600'), ...EVENTS.map((e, i) => new Option(e.name.replace(' ', ''), `e${i}`)));

const F = form.elements;
function fill(c) {
  logo = c.logo; $('#logo').value = '';
  F.mode.value = c.mode; for (const k of ['name', 'launch', 'notice', 'place']) F[k].value = c[k]; F.sound.checked = c.sound; F.volume.value = c.volume;
  c.events.forEach((e, i) => { for (const k of ['time', 'name', 'note']) F[`e${i}.${k}`].value = e[k]; F[`e${i}.on`].checked = e.on; });
  c.info.forEach((r, i) => { F[`i${i}.label`].value = r.label; F[`i${i}.value`].value = r.value; F[`i${i}.on`].checked = r.on; });
  for (const k of Object.keys(SHOW)) F[`s.${k}`].checked = c.show[k];
}
const read = () => ({
  mode: F.mode.value, name: F.name.value, launch: F.launch.value, notice: F.notice.value, place: F.place.value, logo, sound: F.sound.checked, volume: Number(F.volume.value),
  events: EVENTS.slice(1).map((_, i) => ({ time: F[`e${i}.time`].value, name: F[`e${i}.name`].value, note: F[`e${i}.note`].value, on: F[`e${i}.on`].checked })),
  info: [0, 1, 2, 3].map((i) => ({ label: F[`i${i}.label`].value, value: F[`i${i}.value`].value, on: F[`i${i}.on`].checked })),
  show: Object.fromEntries(Object.keys(SHOW).map((k) => [k, F[`s.${k}`].checked])),
});

const hud = new Hud($('#preview .hud'));
function check() {
  draft = read(); shown = resolve(draft); const bad = Object.keys(shown.errors).length > 0;
  dirty = JSON.stringify(draft) !== JSON.stringify(store.state.cfg);
  for (const e of document.querySelectorAll('[data-err]')) e.textContent = shown.errors[e.dataset.err] ?? '';
  $('#apply').disabled = bad || !dirty; $('#revert').disabled = !dirty; $('#nologo').disabled = !logo; $('#dirty').textContent = bad ? '入力に誤りがある' : dirty ? '未反映の変更がある' : '反映済み';
  if (!bad) hud.setPlan(shown);
}
form.addEventListener('input', check);
// 縦横224px以内に縮めて設定と一緒に保存する
$('#logo').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return; const url = URL.createObjectURL(f), im = new Image(); $('#logoerr').textContent = '';
  try {
    im.src = url; await im.decode(); const w = im.naturalWidth || 224, h = im.naturalHeight || 224, k = 224 / Math.max(w, h), c = el('canvas', { width: Math.max(Math.round(w * k), 1), height: Math.max(Math.round(h * k), 1) });
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); logo = c.toDataURL('image/png');
  } catch { $('#logoerr').textContent = 'この画像は読み込めない'; e.target.value = ''; }
  URL.revokeObjectURL(url); check();
};
$('#nologo').onclick = () => { logo = ''; $('#logo').value = ''; $('#logoerr').textContent = ''; check(); };
$('#revert').onclick = () => { fill(store.state.cfg); check(); };
form.onsubmit = (e) => e.preventDefault();
$('#apply').onclick = () => {
  check(); if ($('#apply').disabled) return;
  // リハーサルと本番を切り替えたら時計などを初期化する
  store.set(draft.mode === store.state.cfg.mode ? { cfg: draft } : { cfg: draft, live: freshLive(Date.now()) });
};

// 押し間違えると困るものは2回押す
function twice(b, act, need = () => true) { let timer = null; b.onclick = () => { if (timer || !need()) { clearTimeout(timer); timer = null; b.classList.remove('armed'); act(); } else { b.classList.add('armed'); timer = setTimeout(() => { timer = null; b.classList.remove('armed'); tick(); }, 3000); } tick(); }; }
const live = () => store.state.live, time = () => missionTime(plan, live(), Date.now());
document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => store.live({ manual: b.dataset.view || null })));
twice($('#liftoff'), () => store.live(live().liftoff === null ? { liftoff: liftoffAt(plan, Date.now()) } : { liftoff: null, manual: null }), () => live().liftoff !== null || Date.now() < plan.launch - 5000);
$('#plus').onclick = () => store.live({ liftoff: live().liftoff - 1000 }); $('#minus').onclick = () => store.live({ liftoff: live().liftoff + 1000 });
$('#listen').onclick = () => store.live(freshLive(Date.now(), FIRST_DELAY - 3));
$('#restart').onclick = () => store.live(freshLive(Date.now()));
twice($('#abort'), () => store.live({ abortedAt: live().abortedAt === null ? time().t : null }), () => live().abortedAt !== null);

function tick() {
  const { t, waiting } = time(), s = live(), real = plan.mode === 'live', up = s.liftoff !== null, ok = Date.now() - seen < 2500, set = (b, text) => { b.textContent = b.classList.contains('armed') ? 'もう一度押すと実行' : text; };
  $('#conn').textContent = ok ? `配信中の画面: ${onAir === 'cg' ? 'CG' : 'カメラ'}` : '配信画面が見つからない'; $('#conn').classList.toggle('bad', !ok);
  $('#mode').textContent = `${real ? '本番' : 'リハーサル'}　${waiting ? 'T−00:00' : clock(s.abortedAt ?? t)}`;
  $('#count').hidden = !real; $('#replay').hidden = real; $('#plus').hidden = $('#minus').hidden = !up; $('#views [data-view=""]').hidden = real;
  set($('#liftoff'), up ? '打ち上げ取消' : '打ち上げを確認した'); $('#liftoff').classList.toggle('main', waiting);
  set($('#abort'), s.abortedAt === null ? '飛行中断' : '飛行中断を解除'); $('#abort').classList.toggle('on', s.abortedAt !== null);
  document.querySelectorAll('#views button').forEach((b) => { b.classList.toggle('on', s.abortedAt === null && (s.manual ?? (real ? 'camera' : '')) === b.dataset.view); b.disabled = s.abortedAt !== null || (real && t < 0); });
  $('#listen').hidden = !plan.sound; $('#soundhint').textContent = ok && plan.sound && audio === 'suspended' ? '音がブラウザに止められている。配信画面を1回クリックする。' : '';
  $('#hint').textContent = !real ? '' : s.abortedAt !== null ? '時計を止め、CGを出していない。' : waiting ? '打ち上がったら「打ち上げを確認した」を押す。押すまで時計は進まない。' : up ? '' : 'CGは打ち上げを確認したあとに選べる。';
  if (Object.keys(shown.errors).length) return;
  const w = $('#when').value, label = launchLabel(shown.launch, Date.now()), L = shown.mode === 'live' ? label : '', air = { cameraTag: cameraTag(shown), onAir: shown.mode === 'live' };
  if (w === 'now') { const m = missionTime(shown, s, Date.now()); hud.update(m.t, ok ? onAir : 'camera', { aborted: s.abortedAt, waiting: m.waiting, launch: L, ...air }); }
  else { const e = w[0] === 'e' ? Number(w.slice(1)) : -1, v = e > 0 ? 'cg' : 'camera'; hud.update(e < 0 ? Number(w) : shown.events[e].t + 2, v, { launch: L, ...air }); }
}
store.onChange((s) => { plan = resolve(s.cfg); if (!dirty || JSON.stringify(draft) === JSON.stringify(s.cfg)) fill(s.cfg); check(); tick(); });
setInterval(tick, 200);
new ResizeObserver(([e]) => { $('#preview').style.transform = `scale(${e.contentRect.width / 1280})`; }).observe($('.stage'));
