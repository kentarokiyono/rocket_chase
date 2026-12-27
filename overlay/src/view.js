// カメラとCGのどちらを出すかを決める。
export const LOST_DELAY = 6, BACK_DELAY = 1.5;

export class ViewSelector {
  constructor() { this.view = 'camera'; this.manual = null; this.abortedAt = null; this.since = null; }

  // t: 打ち上げからの秒、tracking: 追尾プログラムがロケットを捉えているか
  update(t, tracking) {
    const want = t > 5 && !tracking ? 'cg' : 'camera';
    if (want === this.view) this.since = null;
    else {
      this.since ??= t;
      if (t - this.since >= (want === 'cg' ? LOST_DELAY : BACK_DELAY)) { this.view = want; this.since = null; }
    }
    return this.current;
  }

  // 飛行中断なら予定のCGは出さない
  get current() { return this.abortedAt !== null ? 'camera' : (this.manual ?? this.view); }

  key(k, t) {
    if (k === 'c') this.manual = 'cg';
    else if (k === 'v') this.manual = 'camera';
    else if (k === ' ') this.manual = null;
    else if (k === 'a') this.abortedAt = this.abortedAt === null ? t : null;
  }
}
