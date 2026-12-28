// 学校で聞こえるロケットの音を合成する（録音ではない）。何が届いているかは acoustics.js が決める。
const FADE = 0.12;

// 低い音ほど強い雑音に、毎秒数回〜十数回の不規則な強弱を付けた「ゴロゴロ」した素材。端はつないで継ぎ目を消す
export function rumble(rate, seconds, seed) {
  let s = seed; const rnd = () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2147483648 - 1; };
  const n = Math.floor(rate * seconds), m = Math.floor(rate / 2), raw = new Float32Array(n + m), k = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate);
  const kl = k(45), km = k(400), ks = k(9); let low = 0, mid = 0, slow = 0, slow2 = 0;
  for (let i = -rate; i < n + m; i++) {
    const w = rnd(); low += kl * (w - low); mid += km * (w - mid); slow += ks * (rnd() - slow); slow2 += ks * (slow - slow2);
    if (i >= 0) raw[i] = (low * 3 + mid * 0.55) * Math.max(1 + slow2 * 45, 0.15);
  }
  const out = raw.slice(0, n); let sum = 0;
  for (let i = 0; i < m; i++) { const a = (i / m) * (Math.PI / 2); out[i] = raw[i] * Math.sin(a) + raw[n + i] * Math.cos(a); }
  for (const v of out) sum += v * v; const g = 0.16 / Math.sqrt(sum / n);
  return out.map((v) => v * g);
}

export class RocketSound {
  constructor(ctx, out = ctx.destination) {
    this.ctx = ctx; this.gain = ctx.createGain(); this.gain.gain.value = 0;
    const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 24, Q: 0.5 }), limit = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 6, ratio: 12, attack: 0.003, release: 0.2 });
    this.low = [0, 1].map(() => new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 150, Q: 0.5 }));
    // 左右で違う素材を使い、広がりを出す
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.src = [[7.3, 11], [9.1, 23]].map(([sec, seed], i) => {
      const data = rumble(ctx.sampleRate, sec, seed), buffer = new AudioBuffer({ length: data.length, sampleRate: ctx.sampleRate }); buffer.copyToChannel(data, 0);
      const n = new AudioBufferSourceNode(ctx, { buffer, loop: true }); n.connect(this.low[i]); this.low[i].connect(merge, 0, i); n.start(); return n;
    });
    merge.connect(high).connect(this.gain).connect(limit).connect(out);
  }

  // h: hearing() の結果、volume: 0〜1、t: 打ち上げからの秒
  update(h, volume, t, when = this.ctx.currentTime) {
    let g = 0;
    if (h) {
      // 立ち上がり1.5秒。風や空気のむらで、ゆっくり大きさが揺れる
      const sway = Math.sin(t * 0.83) * 1.4 + Math.sin(t * 1.97 + 1) * 1 + Math.sin(t * 3.71 + 2) * 0.7;
      g = h.gain * volume * Math.min(h.te / 1.5, 1) * 10 ** (sway / 20);
      // 遠いほど高い音が空気に吸われる。遠ざかる速さで音程も下がる
      const cut = Math.min(Math.max(250 * (6 / h.D) ** (1 / 1.4), 45), 400);
      for (const f of this.low) f.frequency.setTargetAtTime(cut * 1.6, when, 0.3);
      for (const n of this.src) n.playbackRate.setTargetAtTime(Math.max(h.rate, 0.35), when, 0.3);
    }
    this.gain.gain.setTargetAtTime(g, when, FADE);
  }
}

// 配信画面用。音を使うと決めたときに初めて動かし、ブラウザに止められていたら動くまで試す
export class LiveSound {
  constructor() { this.ctx = null; this.tried = 0; for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => this.ctx?.resume()); }
  get state() { return this.ctx?.state ?? 'off'; }
  update(on, h, volume, t) {
    if (!this.ctx) { if (!on) return; this.ctx = new AudioContext(); this.sound = new RocketSound(this.ctx); }
    if (on && this.ctx.state === 'suspended' && performance.now() - this.tried > 2000) { this.tried = performance.now(); this.ctx.resume().catch(() => {}); }
    this.sound.update(on ? h : null, volume, t);
  }
}
