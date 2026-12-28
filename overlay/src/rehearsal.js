// リハーサル用の模擬カメラ映像 <video id="camera" data-start> を、配信画面の時計に合わせて流す。
// 映像は window.KSLS_CAMERA（base64）で渡す。制限の強い枠の中でも読み込め、頭出しもできる。
export class RehearsalCamera {
  constructor(v) {
    this.v = v; if (!v) return; this.start = Number(v.dataset.start);
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(window.KSLS_CAMERA), (c) => c.charCodeAt(0))], { type: 'video/mp4' })); window.KSLS_CAMERA = null;
  }
  update(t, frozen) {
    const v = this.v; if (!v || !(v.duration > 0)) return;
    const want = Math.min(Math.max(t - this.start, 0), v.duration - 0.1), run = !frozen && t > this.start && want < v.duration - 0.2;
    if (!v.seeking && Math.abs(v.currentTime - want) > (run ? 0.4 : 0.05)) v.currentTime = want;
    if (run && v.paused) v.play().catch(() => {}); else if (!run && !v.paused) v.pause();
  }
}
