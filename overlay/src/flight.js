// 飛行計画。4号機の時刻は未発表のため、3号機の計画値と2号機の実績値で代用する。
// 高度・速度・水平距離は推定。187秒までは追尾側の trajectory.py と同じ点を使う。
export const EVENTS = [
  { t: 0, name: '打ち上げ', note: 'スペースポート紀伊から上昇' },
  { t: 140, name: '第1段 分離', note: '燃え終わった第1段を切り離す' },
  { t: 158, name: 'フェアリング分離', note: '衛星を守るカバーを外す' },
  { t: 279, name: '第2段 分離', note: '第2段を切り離し、第3段へ' },
  { t: 470, name: '第3段 分離', note: '小型の液体エンジンで軌道を整える' },
  { t: 3233, name: '衛星 分離', note: '最初の衛星を軌道に放つ' },
];
export const BURNS = [
  { stage: 1, from: 0, to: 138 },
  { stage: 2, from: 142, to: 274 },
  { stage: 3, from: 283, to: 465 },
];

// 秒, 高度km, 水平距離km
const K = [
  [0, 0, 0], [10, 0.6, 0.005], [25, 3.7, 0.35], [45, 12.3, 3.2], [68.8, 29, 12.5], [100, 54, 38],
  [141, 82, 95], [187, 110.7, 185], [279, 190, 470], [380, 310, 940], [470, 400, 1500], [600, 460, 2425],
  [900, 500, 4560], [3600, 500, 23760],
];

function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = 0; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) { m[i] = 0; continue; }
    const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1];
    m[i] = (a + b) / (a / d[i - 1] + b / d[i]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const s = (x - xs[i]) / h[i], u = 1 - s;
    return ys[i] * (1 + 2 * s) * u * u + h[i] * m[i] * s * u * u + ys[i + 1] * s * s * (3 - 2 * s) - h[i] * m[i + 1] * s * s * u;
  };
}
export const altitude = pchip(K.map((k) => k[0]), K.map((k) => k[1]));
export const downrange = pchip(K.map((k) => k[0]), K.map((k) => k[2]));

const RE = 6371;
export function motion(t) {
  const e = 1.5, a = Math.max(t - e, 0), b = Math.max(t, 0) + e;
  const vUp = (altitude(b) - altitude(a)) / (b - a);
  const vAlong = ((downrange(b) - downrange(a)) / (b - a)) * (1 + altitude(t) / RE);
  return { h: altitude(t), d: downrange(t), speed: t <= 0 ? 0 : Math.hypot(vUp, vAlong), pitch: t < 3 ? Math.PI / 2 : Math.atan2(vUp, vAlong) };
}

// 射点と飛行方位（追尾側の想定と同じ真南）
export const PAD = { lat: 33.545, lon: 135.889 }, HEADING = 180;
const rad = Math.PI / 180;
export function groundPoint(dKm, heading = HEADING) {
  const c = dKm / RE, p = PAD.lat * rad, a = heading * rad;
  const lat = Math.asin(Math.sin(p) * Math.cos(c) + Math.cos(p) * Math.sin(c) * Math.cos(a));
  const lon = PAD.lon * rad + Math.atan2(Math.sin(a) * Math.sin(c) * Math.cos(p), Math.cos(c) - Math.sin(p) * Math.sin(lat));
  return [((lon / rad + 540) % 360) - 180, lat / rad];
}

export const nextEvent = (t) => EVENTS.find((e) => e.t > t);
export const lastEvent = (t) => EVENTS.filter((e) => e.t <= t).pop();
export function clock(t) {
  const s = Math.floor(Math.abs(t < 0 ? -Math.ceil(-t) : t)), p = (x) => String(x).padStart(2, '0');
  const m = Math.floor(s / 60);
  return (t < 0 ? 'T−' : 'T+') + (m >= 60 ? p(Math.floor(m / 60)) + ':' + p(m % 60) : p(m)) + ':' + p(s % 60);
}
