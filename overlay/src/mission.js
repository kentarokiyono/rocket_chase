// 操作画面で入力する公開情報と、時計の計算。空欄は flight.js の値（3号機の計画など）で代用する。
import { EVENTS } from './flight.js';

export const SHOW = { logo: '校章', name: '機体名', tag: '中継の説明（カメラのとき）', clock: '時計', next: '次の出来事まで', event: '出来事の名前と説明', line: '飛行の進み（CGのとき）', globe: '地球儀（CGのとき）', numbers: '高度と速度（想定値、CGのとき）' };
export const blank = () => ({
  mode: 'rehearsal', name: '', launch: '2027-01-22T15:00:00', notice: '', place: '', logo: '', sound: false, volume: 70,
  events: EVENTS.slice(1).map(() => ({ time: '', name: '', note: '', on: true })),
  info: [['射場', 'スペースポート紀伊'], ['搭載衛星', ''], ['軌道', ''], ['', '']].map(([label, value]) => ({ label, value, on: false })),
  show: Object.fromEntries(Object.keys(SHOW).map((k) => [k, k !== 'numbers'])),
});
export const freshLive = (now, t = -10) => ({ start: now - (t + 10) * 1000, liftoff: null, manual: null, abortedAt: null });

// 「2:20」「1:02:03」「140」を秒にする。読めなければ null
export function parseTime(s) {
  const v = s.normalize('NFKC').trim(); if (!/^\d+(:[0-5]?\d){0,2}$/.test(v)) return null;
  return v.split(':').reduce((a, x) => a * 60 + Number(x), 0);
}
export function formatTime(t) { const p = (x) => String(x).padStart(2, '0'), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return (h ? `${h}:${p(m)}` : `${m}`) + `:${p(t % 60)}`; }
export const cameraTag = (plan) => (plan.mode === 'live' ? plan.place : 'リハーサル');
// 合成した音を流してよいか。本番のカメラ映像では、本物の音と間違えられるので流さない
export const soundAllowed = (plan, view) => plan.sound && (plan.mode !== 'live' || view === 'cg');
const pick = (s, d) => s.trim() || d;

export function resolve(cfg) {
  const errors = {}, launch = Date.parse(`${cfg.launch}+09:00`); if (Number.isNaN(launch)) errors.launch = '日時を入れる';
  const events = [{ ...EVENTS[0], on: true }];
  cfg.events.forEach((e, i) => {
    const d = EVENTS[i + 1], t = e.time.trim() ? parseTime(e.time) : d.t;
    if (t === null) errors[`event${i}`] = '「2:20」の形で入れる';
    else if (t <= events[i].t) errors[`event${i}`] = `「${events[i].name}」（${formatTime(events[i].t)}）より後にする`;
    events.push({ t: t ?? d.t, name: pick(e.name, d.name.replace(' ', '')), note: pick(e.note, d.note), on: e.on });
  });
  return { mode: cfg.mode, name: pick(cfg.name, 'カイロス4号機'), launch, events, notice: cfg.notice.trim(), place: pick(cfg.place, '串本町から中継'), logo: cfg.logo, sound: cfg.sound, volume: cfg.volume / 100, info: cfg.info.filter((r) => r.on && r.value.trim()), show: cfg.show, errors };
}

// 入力した時刻を、CG を作ったときの時刻に読み替える
export function toReference(events, t) {
  if (t <= 0) return t;
  const i = events.findIndex((e) => e.t > t), n = EVENTS.length - 1; if (i < 0) return EVENTS[n].t + (t - events[n].t);
  const a = events[i - 1].t, b = events[i].t, c = EVENTS[i - 1].t; return c + ((t - a) * (EVENTS[i].t - c)) / (b - a);
}

// 打ち上げからの秒。本番は「打ち上げ確認」まで T−00:00 で待つ
export function missionTime(plan, live, now) {
  if (plan.mode !== 'live') return { t: (now - live.start) / 1000 - 10, waiting: false };
  if (live.liftoff !== null) return { t: (now - live.liftoff) / 1000, waiting: false };
  const t = (now - plan.launch) / 1000; return t < 0 ? { t, waiting: false } : { t: -0.001, waiting: true };
}
// 予定時刻から20秒以内に押したら、押した時刻ではなく予定時刻を使う
export const liftoffAt = (plan, now) => (now >= plan.launch && now - plan.launch <= 20000 ? plan.launch : now);

const jst = (ms, o) => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', ...o }).format(ms);
export function launchLabel(ms, now) { const day = { month: 'long', day: 'numeric' }, time = jst(ms, { hour: '2-digit', minute: '2-digit' }); return jst(ms, day) === jst(now, day) ? time : `${jst(ms, day)} ${time}`; }
