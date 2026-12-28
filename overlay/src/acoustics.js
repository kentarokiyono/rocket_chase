// 学校で聞こえる音の計算。いま届いている音が、いつ・どこで出たかを飛行経路から求める。
// 経路と天候は想定（無風、15℃の標準大気）。音の屈折、風、地形、超音速の衝撃波は扱わない。
import { BURNS, HEADING, altitude, downrange } from './flight.js';
import { toReference } from './mission.js';

const rad = Math.PI / 180, DIST = 13.69, BEARING = 48.3; // 学校から見た射点。kairos_tracker/config.py の Site と同じ
const px = DIST * Math.sin(BEARING * rad), py = DIST * Math.cos(BEARING * rad);

// 標準大気: 高度km, 気温K, 次の層までの勾配K/km
const LAYERS = [[0, 288.15, -6.5], [11, 216.65, 0], [20, 216.65, 1], [32, 228.65, 2.8], [47, 270.65, 0], [51, 270.65, -2.8], [71, 214.65, -2]];
const kelvin = (h) => { const l = LAYERS.findLast((x) => h >= x[0]); return Math.max(l[1] + l[2] * (h - l[0]), 186.9); };
const STEP = 0.1, AIR = [{ slow: 0, rho: 1 }]; // slow: 地上からの縦の伝わる時間、rho: 地上を1とした空気の濃さ
for (let i = 1, p = 1; i <= 1200; i++) {
  const T = kelvin((i - 0.5) * STEP); p *= Math.exp((-34.163 * STEP) / T);
  AIR.push({ slow: AIR[i - 1].slow + STEP / (0.0200468 * Math.sqrt(T)), rho: (p * 288.15) / kelvin(i * STEP) });
}
const air = (h, k) => { const x = Math.min(Math.max(h / STEP, 0), 1199.999), i = Math.floor(x); return AIR[i][k] + (AIR[i + 1][k] - AIR[i][k]) * (x - i); };

// 射点からの飛行時刻 t（計画の時刻）に出た音の、学校までの距離km・届くまでの秒・地上を1とした強さ
export function path(t) {
  const h = altitude(t), d = downrange(t), x = px + d * Math.sin(HEADING * rad), y = py + d * Math.cos(HEADING * rad), D = Math.hypot(x, y, h);
  const delay = h < STEP ? D * (AIR[1].slow / STEP) : (D / h) * air(h, 'slow');
  return { D, delay, gain: (DIST / D) * Math.sqrt(air(h, 'rho')) };
}
export const FIRST_DELAY = path(0).delay;

// 入力された予定に合わせて表を作る。第1段が燃えている間だけ（第2段の高度では空気が薄く、地上に届かない）
export function hearing(events) {
  const end = BURNS[0].to, rows = [], S = 0.25;
  for (let te = 0; toReference(events, te) <= end; te += S) { const p = path(toReference(events, te)); rows.push({ te, at: te + p.delay, ...p }); }
  // t に届く音。音源が速く近づくと複数の時刻の音が重なるので、足し合わせる
  return (t) => {
    let power = 0, best = null;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i]; if ((a.at <= t) === (b.at <= t)) continue;
      const k = (t - a.at) / (b.at - a.at), mix = (n) => a[n] + (b[n] - a[n]) * k, gain = mix('gain'); power += gain * gain;
      if (!best || gain > best.gain) best = { te: mix('te'), D: mix('D'), gain, rate: S / Math.abs(b.at - a.at) };
    }
    return best && { ...best, gain: Math.sqrt(power) };
  };
}
