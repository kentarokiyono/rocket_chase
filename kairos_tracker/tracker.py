"""追尾の状態遷移と雲台への速度指令。

IDLE → STANDBY（射点で待機）→ TRACK ⇄ COAST（見失い中は予測で継続）→ HOLD（停止して再探索）
MANUAL と STOP は操作者がいつでも割り込める。
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from enum import Enum

import numpy as np

from .config import Config
from .detector import LaunchDetector, SpotDetector
from .estimator import TargetEstimator
from .geometry import project, separation, unit, unproject, wrap180
from .gimbal import az_to_pan, pan_to_az, safe_rate
from .tracklets import Tracklet, TrackletPool
from .trajectory import Trajectory


class State(str, Enum):
    IDLE = "IDLE"
    STANDBY = "STANDBY"
    TRACK = "TRACK"
    COAST = "COAST"
    HOLD = "HOLD"
    MANUAL = "MANUAL"
    STOP = "STOP"


@dataclass(frozen=True)
class Frame:
    """t は露光時刻、pan/tilt は露光時の雲台の報告値。"""

    t: float
    pan: float
    tilt: float
    tele: np.ndarray
    wide: np.ndarray


class Tracker:
    def __init__(self, cfg: Config = Config()):
        self.cfg = cfg
        tc = cfg.tracker
        self.nominal = Trajectory(cfg.site, launch_az=tc.nominal_launch_az)
        self.est = TargetEstimator(self.nominal)
        self.launch = LaunchDetector()
        self.spot = SpotDetector()
        self.wide_spot = SpotDetector(min_contrast=10.0)
        self.state = State.IDLE
        self.events: list[tuple[float, str]] = []
        self.source = ""
        self.last_seen = -np.inf
        self._last_tele = -np.inf
        self._launch_pool = TrackletPool(radius=0.12)
        self._pools = {"tele": TrackletPool(radius=0.12), "wide": TrackletPool(radius=0.25)}
        self._manual = (0.0, 0.0)
        self._strength: dict[str, float] = {}
        self._history: deque[TargetEstimator] = deque(maxlen=60)  # 確かな検出の直後の推定
        self._innov: deque = deque(maxlen=8)
        self._since = -np.inf
        self._ref: tuple[float, np.ndarray] | None = None  # 確かだった頃の (時刻, 想定との角速度の差)
        self._wide_offset = np.zeros(2)
        self._calib_count = 0
        self._t = 0.0

    # --- 操作者の命令 ---
    def arm(self) -> None:
        if self.state is not State.STOP:
            self.launch.reset()
            self._launch_pool.clear()
            self._set(State.STANDBY)

    def manual(self, pan_rate: float, tilt_rate: float) -> None:
        if self.state is not State.STOP:
            self._manual = (pan_rate, tilt_rate)
            self._set(State.MANUAL)

    def resume(self) -> None:
        """手動から自動へ戻す。画面の近くの光点を探し直す。"""
        if self.state is State.MANUAL:
            self._clear_pools()
            self._set(State.HOLD if self.est.ready else State.IDLE)

    def stop(self) -> None:
        self._set(State.STOP)

    def reset_stop(self) -> None:
        if self.state is State.STOP:
            self._set(State.IDLE)

    def _set(self, s: State) -> None:
        if s is not self.state:
            self.state = s
            self.events.append((self._t, s.value))

    # --- 画像の処理 ---
    def _pose(self, f: Frame) -> tuple[float, float]:
        return pan_to_az(f.pan, self.cfg.pan_zero_az), f.tilt

    def on_frame(self, f: Frame) -> None:
        self._t = max(self._t, f.t)
        if self.state is State.STANDBY:
            self._find_launch(f)
        elif self.state in (State.TRACK, State.COAST):
            self._follow(f)
        elif self.state is State.HOLD:
            self._search(f)

    def _find_launch(self, f: Frame) -> None:
        tc, az_cam = self.cfg.tracker, self._pose(f)
        home = (self.cfg.site.pad_az, tc.standby_el)
        if separation(*az_cam, *home) > 0.1:
            self.launch.reset()
            self._launch_pool.clear()
            return
        hits = []
        for d in self.launch.detect(f.tele):
            az, el = unproject(self.cfg.tele, *az_cam, (d.x, d.y))
            hits.append((float(az), float(el), d.strength))
        for k in self._launch_pool.step(f.t, hits):
            if len(k.points) < tc.confirm_hits:
                continue
            az_rate, el_rate, resid = k.fit()
            _, az0, el0, _ = k.start
            # 射点の方位で稜線のすぐ上から現れ、まっすぐ昇る点だけを採用。鳥・船・車は除外
            from_pad = separation(az0, el0, az0, self.cfg.site.ridge_el) < tc.launch_box \
                and separation(az0, 0.0, self.cfg.site.pad_az, 0.0) < tc.launch_box
            if (from_pad and k.last[2] - el0 > tc.min_climb and resid < 0.04
                    and tc.min_climb_rate <= el_rate <= tc.max_climb_rate and abs(az_rate) < 0.25 * el_rate):
                self.est.start(f.t, k.last[1], k.last[2], az_rate, el_rate)
                self._ref = None
                self._restart_history()
                self._strength.clear()
                self._clear_pools()
                self.last_seen = self._last_tele = f.t
                self.source = "tele"
                self._set(State.TRACK)
                return

    def _clear_pools(self) -> None:
        for p in self._pools.values():
            p.clear()

    def _look(self, src: str, f: Frame, pose, az, el, gate_deg, limit=1) -> list[tuple[float, float, float]]:
        """候補の (方位, 仰角, 強さ)。広角は望遠とのずれを補正する。"""
        cam, img, det = (
            (self.cfg.tele, f.tele, self.spot) if src == "tele" else (self.cfg.wide, f.wide, self.wide_spot)
        )
        off = self._wide_offset if src == "wide" else np.zeros(2)
        center = project(cam, *pose, unit(az, el)) - off
        out = []
        for d in det.candidates(img, center, gate_deg / cam.deg_per_px, limit):
            a, e = unproject(cam, *pose, np.array([d.x, d.y]) + off)
            out.append((float(a), float(e), d.strength))
        return out

    def _bright_enough(self, src: str, strength: float, lost_for: float) -> bool:
        """炎が雲に隠れると急に暗くなる。代わりに見えた雲の縁や噴煙を追わない。"""
        ref = self._strength.get(src)
        return ref is None or strength >= 0.4 * ref * np.exp(-max(lost_for, 0.0) / 10.0)

    def _follow(self, f: Frame) -> None:
        if f.t <= self.est.t:
            return
        tc, pose = self.cfg.tracker, self._pose(f)
        self.est.advance(f.t)
        s = float(np.hypot(self.est.sigma(), 0.025))
        lost_for = f.t - self.last_seen
        # 予測の誤差は見失った時間に応じて増えるとみなす
        widest = tc.gate_min + tc.gate_growth * max(f.t - self._last_tele, 0.0)
        gate = float(np.clip(5 * s, tc.gate_min, min(widest, tc.gate_max)))
        if f.t - self._last_tele <= tc.direct_window and self._direct(f, pose, gate, lost_for):
            return
        if lost_for <= tc.coast_after:
            return
        if self.source == "tele":
            self._rollback(f.t)
        self.source = "予測"
        k = self._match("tele", f, pose, gate, f.t - self._last_tele)
        if k is not None:
            self._recapture(f.t, "tele", k)
            return
        k = self._match("wide", f, pose, float(np.clip(widest, tc.wide_gate_min, tc.wide_gate_max)),
                        f.t - self._last_tele)
        if k is not None:
            self._recapture(f.t, "wide", k)
            return
        self._set(State.HOLD if lost_for > tc.hold_after else State.COAST)
        if self.state is State.HOLD:
            self._clear_pools()

    def _direct(self, f: Frame, pose, gate: float, lost_for: float) -> bool:
        """追尾中の通常処理。予測のすぐ近くの光点で推定を更新する。"""
        az, el = self.est.az.x[0], self.est.el.x[0]
        hits = self._look("tele", f, pose, az, el, gate)
        if not hits or not self._bright_enough("tele", hits[0][2], lost_for):
            return False
        a, e, strength = hits[0]
        self._innov.append((float(wrap180(a - az)) * np.cos(np.radians(el)), e - el))
        # 本物なら予測とのずれは平均0付近。同じ向きに続くなら別の物を追っている
        drifting = len(self._innov) == self._innov.maxlen and np.hypot(*np.mean(self._innov, axis=0)) > 0.05
        self.est.update(a, e, 0.02)
        jumped = self._rate_jump()
        if drifting or jumped or not self._plausible():
            self._rollback(f.t, 1.5 if jumped else 0.5)
            self._last_tele = min(self._last_tele, f.t - self.cfg.tracker.direct_window - 1e-3)
            self.last_seen = min(self.last_seen, f.t - self.cfg.tracker.coast_after - 1e-3)
            self.source = "予測"
            return False
        self._seen(f.t, "tele", strength)
        self._calibrate_wide(f, pose, hits[0])
        return True

    def _in_tele(self, pose, az: float, el: float) -> bool:
        cam = self.cfg.tele
        p = project(cam, *pose, unit(az, el))
        m = 0.05 * cam.width
        return bool(np.isfinite(p).all() and m < p[0] < cam.width - m and m < p[1] < cam.height - m)

    def _match(self, src: str, f: Frame, pose, gate: float, lost_for: float) -> Tracklet | None:
        """予測と同じ速さで動いている候補のうち、最も明るいもの。"""
        tc = self.cfg.tracker
        hits = self._look(src, f, pose, self.est.az.x[0], self.est.el.x[0], gate, limit=8)
        naz, nel = self.est.az.x[1], self.est.el.x[1]
        # 止まって見える雲や噴煙を除くため、許容差は見かけの速さより小さくする
        speed = np.hypot(naz * np.cos(np.radians(self.est.el.x[0])), nel)
        tol = min(tc.match_rate + 0.02 * max(lost_for, 0.0), max(0.6 * speed, 0.3), 0.8)
        best = None
        for k in self._pools[src].step(f.t, hits):
            if len(k.points) < (tc.reacquire_hits if src == "tele" else tc.reacquire_hits_wide):
                continue
            # 望遠の視野内なら、本物は望遠に写るはず
            if src == "wide" and self._in_tele(pose, k.last[1], k.last[2]):
                continue
            strength = float(np.median([p[3] for p in k.points]))
            if not self._bright_enough(src, strength, lost_for):
                continue
            ra, re, resid = k.fit()
            c = np.cos(np.radians(k.last[2]))
            if np.hypot((ra - naz) * c, re - nel) < tol and resid < (0.05 if src == "tele" else 0.08):
                if best is None or strength > best[0]:
                    best = strength, k
        return best and best[1]

    def _recapture(self, t: float, src: str, k: Tracklet) -> None:
        """見失った後の再開。望遠なら速度も実測に合わせ、広角なら位置だけを直す。"""
        _, az, el, strength = k.last
        rates = k.fit()[:2] if src == "tele" else (self.est.az.x[1], self.est.el.x[1])
        t0 = self.est.t0
        self.est.start(t, az, el, *rates)
        self.est.t0 = t0
        self._restart_history()
        if src == "tele":
            self._ref = t, self._rate_excess(self.est)
        self._seen(t, src, strength)

    def _seen(self, t: float, src: str, strength: float) -> None:
        ref = self._strength.get(src, strength)
        self._strength[src] = ref + 0.05 * (strength - ref)
        self.last_seen, self.source = t, src
        if src == "tele":
            self._last_tele = t
            self._clear_pools()
            if strength >= 0.6 * ref:
                self._history.append(self.est.copy())
        self._set(State.TRACK)

    def _restart_history(self) -> None:
        self._history.clear()
        self._history.append(self.est.copy())
        self._since = self.est.t
        self._innov.clear()

    def _rollback(self, t: float, seconds: float = 0.5) -> None:
        """直前の疑わしい検出を捨て、それ以前の推定から予測し直す。"""
        self._innov.clear()
        if not self._history:
            return
        cut = self._history[-1].t - seconds
        while len(self._history) > 1 and self._history[-1].t > cut:
            self._history.pop()
        self.est = self._history[-1].copy()
        self._restore_rate()
        self.est.advance(t)

    def _rate_excess(self, est: TargetEstimator) -> np.ndarray:
        naz, nel = est.nominal_rate(est.t)
        return np.array([(est.az.x[1] - naz) * np.cos(np.radians(est.el.x[0])), est.el.x[1] - nel])

    def _rate_jump(self) -> bool:
        """角速度が確かだった頃から急変したら、別の物に乗り移ったとみなす。"""
        h = self._history
        # 2秒続けて追えたら、その始まりの速度を基準として更新する
        if len(h) == h.maxlen and h[0].t - self._since > 1.5:
            self._ref = h[0].t, self._rate_excess(h[0])
        if self._ref is None:
            return False
        t, excess = self._ref
        allowed = min(0.3 + 0.01 * (self.est.t - t), 0.5)
        return bool(np.hypot(*(self._rate_excess(self.est) - excess)) > allowed)

    def _restore_rate(self) -> None:
        """予測に使う速度が基準から外れていたら、基準の速度に戻す。"""
        if self._ref is None:
            return
        diff = self._rate_excess(self.est) - self._ref[1]
        if np.hypot(*diff) > 0.15:
            self.est.az.x[1] -= diff[0] / max(np.cos(np.radians(self.est.el.x[0])), 0.05)
            self.est.el.x[1] -= diff[1]

    def _plausible(self) -> bool:
        """想定軌道の角速度から大きく外れたら、別の物を追っているとみなす。"""
        az, el = np.abs(self._rate_excess(self.est))
        return bool(el < 1.2 and az < 1.5)

    def _calibrate_wide(self, f: Frame, pose, hit) -> None:
        """望遠で追えている間に、広角の向きのずれと炎の明るさを覚える。"""
        self._calib_count += 1
        if self._calib_count % 5:
            return
        cam = self.cfg.wide
        want = project(cam, *pose, unit(hit[0], hit[1]))
        d = self.wide_spot.detect(f.wide, want - self._wide_offset, 0.5 / cam.deg_per_px)
        if d is None:
            return
        self._wide_offset = self._wide_offset + 0.1 * (want - (d.x, d.y) - self._wide_offset)
        ref = self._strength.get("wide", d.strength)
        self._strength["wide"] = ref + 0.2 * (d.strength - ref)

    def _search(self, f: Frame) -> None:
        """HOLD 中は広角の全域から、想定に近い速さで動く光点を探す。"""
        if not self.est.ready:
            return
        pose = self._pose(f)
        hits = self._look("wide", f, pose, *pose, self.cfg.wide.hfov * 0.45, limit=8)
        for k in self._pools["wide"].step(f.t, hits):
            if len(k.points) < k.points.maxlen or not self._bright_enough("wide", k.last[3], f.t - self._last_tele):
                continue
            ra, re, resid = k.fit()
            speed = np.hypot(ra * np.cos(np.radians(k.last[2])), re)
            if not 0.3 < speed < 4.0 or resid > 0.08:
                continue
            old, t0 = self.est.copy(), self.est.t0
            self.est.start(f.t, k.last[1], k.last[2], ra, re)
            self.est.t0 = t0
            if self._plausible():
                self._ref = None
                self._restart_history()
                self._seen(f.t, "wide", k.last[3])
                return
            self.est = old

    # --- 雲台への指令 ---
    def command(self, t: float, pan: float, tilt: float) -> tuple[float, float]:
        """現在時刻と雲台の報告値から (pan, tilt) の角速度を返す。"""
        self._t = max(self._t, t)
        tc, lim = self.cfg.tracker, self.cfg.limits
        rates = (0.0, 0.0)
        if self.state is State.STANDBY:
            goal = az_to_pan(self.cfg.site.pad_az, self.cfg.pan_zero_az), tc.standby_el
            err = goal[0] - pan, goal[1] - tilt
            rates = tuple(0.0 if abs(x) < 0.02 else tc.kp * x for x in err)
        elif self.state in (State.TRACK, State.COAST):
            az, el, az_rate, el_rate = self.est.at(max(t + tc.actuator_lead, self.est.t))
            goal = az_to_pan(az, self.cfg.pan_zero_az), el
            rates = az_rate + tc.kp * (goal[0] - pan), el_rate + tc.kp * (goal[1] - tilt)
        elif self.state is State.MANUAL:
            rates = self._manual
        return (
            safe_rate(pan, rates[0], lim.pan_min, lim.pan_max, lim),
            safe_rate(tilt, rates[1], lim.tilt_min, lim.tilt_max, lim),
        )

    # --- 配信用の切り出し ---
    def crop_center(self, t: float, pan: float, tilt: float) -> tuple[float, float]:
        """望遠画像に対する切り出し中心（0〜1）。露光時刻 t の画像に使う。"""
        half = self.cfg.crop_fraction / 2
        if self.state in (State.TRACK, State.COAST) and self.est.ready and t >= self.est.t - 0.5:
            az, el = self.est.at(t)[:2]
            cam = self.cfg.tele
            p = project(cam, pan_to_az(pan, self.cfg.pan_zero_az), tilt, unit(az, el))
            if np.all(np.isfinite(p)):
                x = np.clip(p / (cam.width, cam.height), half, 1 - half)
                return float(x[0]), float(x[1])
        return 0.5, 0.5
