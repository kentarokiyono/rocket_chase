// 操作画面と配信画面で共有する状態。同じ OBS（または同じブラウザ）の中で伝わる。
import { blank, freshLive } from './mission.js';

const KEY = 'kairos-overlay';
export class Store {
  constructor(onBeat = () => {}) {
    this.state = { rev: 0, cfg: blank(), live: freshLive(Date.now()) };
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.cfg && s.live) this.state = { ...s, cfg: { ...blank(), ...s.cfg, show: { ...blank().show, ...s.cfg.show } } }; } catch { /* 保存なしで続ける */ }
    this.ch = new BroadcastChannel(KEY); this.listeners = [];
    this.ch.onmessage = ({ data }) => {
      if (data.hello) { if (this.state.rev) this.ch.postMessage({ state: this.state }); }
      else if (data.beat) onBeat(data.beat);
      else if (data.state && data.state.rev > this.state.rev) this.adopt(data.state);
    };
    this.ch.postMessage({ hello: true });
  }
  onChange(f) { this.listeners.push(f); f(this.state); }
  adopt(s) { this.state = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 保存なしで続ける */ } this.listeners.forEach((f) => f(s)); }
  set(patch) { this.adopt({ ...this.state, ...patch, rev: Math.max(Date.now(), this.state.rev + 1) }); this.ch.postMessage({ state: this.state }); }
  live(patch) { this.set({ live: { ...this.state.live, ...patch } }); }
  beat(b) { this.ch.postMessage({ beat: b }); }
}
