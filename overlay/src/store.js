// 操作画面と配信画面で共有する状態。同じ OBS（または同じブラウザ）の中で伝わる。
import { blank, freshLive } from './mission.js';

const KEY = 'kairos-overlay';
export class Store {
  constructor(onBeat = () => {}) {
    this.state = { rev: 0, cfg: blank(), live: freshLive(Date.now()) };
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.cfg && s.live) this.state = { ...s, cfg: { ...blank(), ...s.cfg, show: { ...blank().show, ...s.cfg.show } } }; } catch { /* 保存なしで続ける */ }
    this.ch = new BroadcastChannel(KEY); this.listeners = [];
    const receive = (data) => {
      if (data.hello) { if (this.state.rev) this.post({ state: this.state }); }
      else if (data.beat) onBeat(data.beat);
      else if (data.state && data.state.rev > this.state.rev) this.adopt(data.state);
    };
    this.ch.onmessage = (e) => receive(e.data);
    // 試用版: 操作画面の中に配信画面を埋め込んだときは、親子の間で直接送る
    const frame = document.querySelector('iframe[data-ksls]'); this.peer = () => frame?.contentWindow ?? (window.parent !== window ? window.parent : null);
    addEventListener('message', (e) => { if (e.source && e.source === this.peer() && e.data?.ksls) receive(e.data.ksls); });
    this.post({ hello: true });
  }
  post(m) { this.ch.postMessage(m); this.peer()?.postMessage({ ksls: m }, '*'); }
  onChange(f) { this.listeners.push(f); f(this.state); }
  adopt(s) { this.state = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 保存なしで続ける */ } this.listeners.forEach((f) => f(s)); }
  set(patch) { this.adopt({ ...this.state, ...patch, rev: Math.max(Date.now(), this.state.rev + 1) }); this.post({ state: this.state }); }
  live(patch) { this.set({ live: { ...this.state.live, ...patch } }); }
  beat(b) { this.post({ beat: b }); }
}
