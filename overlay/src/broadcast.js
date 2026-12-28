// OBS のブラウザソースで開く配信画面。操作画面 (control.html) の入力に従う。
// リハーサルでは記録 (log.js) を再生し、本番では打ち上げ時刻に時計を合わせる。
// キー: C=CG  V=カメラ  スペース=自動  A=飛行中断（もう一度で解除）
import { Screen } from './screen.js';
import { ViewSelector } from './view.js';
import { Store } from './store.js';
import { hearing } from './acoustics.js';
import { RehearsalCamera } from './rehearsal.js';
import { LiveSound } from './sound.js';
import { cameraTag, freshLive, launchLabel, missionTime, resolve, soundAllowed } from './mission.js';

const q = new URLSearchParams(location.search), log = window.KAIROS_LOG?.rows ?? [];
const root = document.getElementById('screen'), fit = () => { const k = Math.min(innerWidth / 1280, innerHeight / 720); root.style.transform = `scale(${k})`; return k; }, scale = fit();
addEventListener('resize', fit);
// res=720 で CG を粗くして負荷を下げる
const screen = new Screen(root, q.has('res') ? Number(q.get('res')) / 720 : scale * devicePixelRatio, { numbers: q.get('numbers') === '1' });
const store = new Store(); const sound = new LiveSound(), camera = new RehearsalCamera(document.getElementById('camera')); let hear, view = new ViewSelector(), plan, i = 0, last = -Infinity, beat = 0;
if (store.state.cfg.mode !== 'live') store.set({ live: freshLive(Date.now(), Number(q.get('t') ?? -10)) });
store.onChange((s) => { plan = resolve(s.cfg); hear = hearing(plan.events); screen.hud.setPlan(plan); });
const time = () => missionTime(plan, store.state.live, Date.now());
addEventListener('keydown', (e) => { view.key(e.key.toLowerCase(), time().t); store.live({ manual: view.manual, abortedAt: view.abortedAt }); });
screen.ready.then(function loop() {
  const { t, waiting } = time(), live = plan.mode === 'live', s = store.state.live;
  if (t < last - 1) { view = new ViewSelector(); i = 0; } last = t;
  while (i < log.length - 1 && log[i + 1].t <= t) i++;
  // 本番は追尾プログラムとつながっていないので、自動ではカメラのまま。打ち上げ前は CG を出さない
  const tracking = live || (log.length > 0 && t <= log.at(-1).t + 1 && log[i].state === 'TRACK');
  view.manual = live && t < 0 ? null : s.manual; view.abortedAt = s.abortedAt;
  const v = view.update(t, tracking);
  screen.render(t, v, { aborted: s.abortedAt, level: view.level, waiting, cameraTag: cameraTag(plan), onAir: live, launch: live ? launchLabel(plan.launch, Date.now()) : '' });
  camera.update(s.abortedAt ?? t, s.abortedAt !== null);
  sound.update(soundAllowed(plan, v) && s.abortedAt === null, hear(t), plan.volume * (live ? view.level : 1), t);
  if (performance.now() - beat > 400) { beat = performance.now(); store.beat({ view: v, sound: sound.state }); }
  requestAnimationFrame(loop);
});
