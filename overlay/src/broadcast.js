// OBS のブラウザソースで開く配信画面。いまは記録 (log.js) を再生する。
// キー: C=CG  V=カメラ  スペース=自動  A=飛行中断（もう一度で解除）
import { Screen } from './screen.js';
import { ViewSelector } from './view.js';

const q = new URLSearchParams(location.search), log = window.KAIROS_LOG?.rows ?? [], start = Number(q.get('t') ?? -10);
const root = document.getElementById('screen'), scale = Math.min(innerWidth / 1280, innerHeight / 720);
root.style.transform = `scale(${scale})`;
// res=720 で CG を粗くして負荷を下げる
const screen = new Screen(root, q.has('res') ? Number(q.get('res')) / 720 : scale * devicePixelRatio, { numbers: q.get('numbers') === '1' }), view = new ViewSelector();
let i = 0; const t0 = performance.now(), now = () => start + (performance.now() - t0) / 1000;
addEventListener('keydown', (e) => view.key(e.key.toLowerCase(), now()));
screen.ready.then(function loop() {
  const t = now();
  while (i < log.length - 1 && log[i + 1].t <= t) i++;
  const tracking = log.length > 0 && t <= log.at(-1).t + 1 && log[i].state === 'TRACK', v = view.update(t, tracking);
  screen.render(t, v, { aborted: view.abortedAt, level: view.level });
  requestAnimationFrame(loop);
});
