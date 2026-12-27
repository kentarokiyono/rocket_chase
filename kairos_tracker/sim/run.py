"""閉ループのシミュレーション。

例: python -m kairos_tracker.sim.run --scenario clouds --video out/clouds.mp4
    python -m kairos_tracker.sim.run --all
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import deque
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

from ..config import Config
from ..geometry import project, separation
from ..gimbal import az_to_pan, pan_to_az
from ..tracker import Frame, State, Tracker
from .gimbal import SimGimbal
from .scenarios import SCENARIOS, Scenario, random_scenario
from .scene import Scene

FPS = 30
CONTROL_HZ = 120


@dataclass
class Result:
    scenario: str
    note: str
    acquired_after: float | None  # 稜線から見えてから追尾開始まで（秒）
    in_tele: float  # 追尾開始後、見えている時間のうち望遠に写った割合
    in_crop: float  # 同、配信用の切り出しに写った割合
    in_tele_all: float  # 雲に隠れた時間も含めた割合
    rms_error: float  # 画面中央からのずれ（度）
    p95_error: float
    max_error: float
    longest_out: float  # 望遠から連続して外れた最長時間（秒）
    max_rate: float
    final_state: str
    false_start: bool
    events: list = field(default_factory=list)


def _summarise(sc: Scenario, rows: list[dict], events) -> Result:
    vis = [r for r in rows if r["visible"]]
    first_visible = vis[0]["t"] if vis else None
    tracks = [t for t, s in events if s == State.TRACK.value]
    start = tracks[0] if tracks else None
    after = [r for r in rows if start is not None and r["t"] >= start and r["burning"]]
    seen = [r for r in after if r["visible"]]

    def share(rs, key):
        return round(float(np.mean([r[key] for r in rs])), 4) if rs else 0.0

    err = np.array([r["error"] for r in seen]) if seen else np.array([np.nan])
    run = best = 0
    for r in after:
        run = 0 if r["in_tele"] else run + 1
        best = max(best, run)
    return Result(
        scenario=sc.name,
        note=sc.note,
        acquired_after=None if start is None or first_visible is None else round(start - first_visible, 2),
        in_tele=share(seen, "in_tele"),
        in_crop=share(seen, "in_crop"),
        in_tele_all=share(after, "in_tele"),
        rms_error=round(float(np.sqrt(np.mean(err**2))), 3),
        p95_error=round(float(np.percentile(err, 95)), 3),
        max_error=round(float(err.max()), 3),
        longest_out=round(best / FPS, 2),
        max_rate=round(max(max(abs(r["pan_rate"]), abs(r["tilt_rate"])) for r in rows), 2),
        final_state=events[-1][1] if events else State.IDLE.value,
        false_start=start is not None and (first_visible is None or start < first_visible),
        events=[(round(t, 2), s) for t, s in events],
    )


def simulate(sc: Scenario, cfg: Config = Config(), video: str | None = None, csv_path: str | None = None,
             duration: float | None = None, on_step=None, on_frame=None) -> Result:
    rng = np.random.default_rng(sc.seed + 100)
    scene = Scene(sc, cfg.site)
    tracker = Tracker(cfg)
    gimbal = SimGimbal(cfg.limits, pan=az_to_pan(cfg.site.pad_az, cfg.pan_zero_az) - 3.0, tilt=0.0,
                       offset=sc.offset, vibration=sc.vibration, rng=rng)
    tracker.arm()
    end = duration or sc.liftoff + sc.end + 4.0
    queue: deque = deque()
    rows: list[dict] = []
    writer = Overlay(video, cfg) if video else None
    dt, per_frame = 1 / CONTROL_HZ, CONTROL_HZ // FPS
    for k in range(int(end * CONTROL_HZ)):
        t = k * dt
        if k % per_frame == 0:
            pan, tilt = gimbal.position()
            tp, tt = gimbal.true_position()
            cam_az = pan_to_az(tp, cfg.pan_zero_az)
            tele = scene.render(cfg.tele, cam_az, tt, t)
            wide = scene.render(cfg.wide, cam_az + sc.wide_misalign[0], tt + sc.wide_misalign[1], t)
            # 時刻の記録には実機と同じ程度のばらつきがある
            stamp = max(t + rng.normal(0, 0.004), 0.0)
            queue.append((t + sc.latency, Frame(stamp, pan, tilt, tele, wide), (t, cam_az, tt)))
        while queue and queue[0][0] <= t + 1e-9:
            _, frame, (t_exp, cam_az, cam_el) = queue.popleft()
            tracker.on_frame(frame)
            row = _measure(cfg, scene, tracker, frame, t_exp, cam_az, cam_el, gimbal)
            rows.append(row)
            if writer:
                writer.add(frame, tracker, row, scene.flight_time(t_exp))
            if on_frame:
                on_frame(frame, tracker, row, scene.flight_time(t_exp))
        if on_step:
            on_step(t, tracker, gimbal)
        gimbal.set_rate(*tracker.command(t, *gimbal.position()))
        gimbal.advance(dt)
    if writer:
        writer.close()
    if csv_path:
        Path(csv_path).parent.mkdir(parents=True, exist_ok=True)
        with open(csv_path, "w", newline="") as f:
            w = csv.DictWriter(f, rows[0].keys())
            w.writeheader()
            w.writerows(rows)
    return _summarise(sc, rows, tracker.events)


def _measure(cfg, scene, tracker, frame, t, cam_az, cam_el, gimbal) -> dict:
    pos = scene.rocket(t)
    az, el = scene.traj.azel(max(scene.flight_time(t), 0.0))
    cam = cfg.tele
    p = project(cam, cam_az, cam_el, pos)
    inside = bool(np.isfinite(p).all() and 0 <= p[0] < cam.width and 0 <= p[1] < cam.height)
    c = np.array(tracker.crop_center(frame.t, frame.pan, frame.tilt)) * (cam.width, cam.height)
    half = np.array([cam.width, cam.height]) * cfg.crop_fraction / 2
    return dict(
        t=round(t, 4), state=tracker.state.value, source=tracker.source,
        burning=scene.burning(t), visible=scene.visible(t),
        true_az=float(az), true_el=float(el), cam_az=cam_az, cam_el=cam_el,
        error=separation(cam_az, cam_el, az, el),
        in_tele=inside, in_crop=bool(inside and np.all(np.abs(p - c) <= half)),
        pan_rate=float(gimbal.rate[0]), tilt_rate=float(gimbal.rate[1]),
    )


class Overlay:
    """確認用の動画。左: 配信用の切り出し、右上: 望遠の全体、右下: 広角。"""

    SIZE = (1280, 540)

    def __init__(self, path: str, cfg: Config):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.cfg = cfg
        self.out = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), FPS, self.SIZE)
        if not self.out.isOpened():
            raise RuntimeError(f"動画を書き出せません: {path}")

    def add(self, f: Frame, tr: Tracker, row: dict, flight_t: float) -> None:
        cam = self.cfg.tele
        cx, cy = tr.crop_center(f.t, f.pan, f.tilt)
        w, h = int(cam.width * self.cfg.crop_fraction), int(cam.height * self.cfg.crop_fraction)
        x = int(np.clip(cx * cam.width - w / 2, 0, cam.width - w))
        y = int(np.clip(cy * cam.height - h / 2, 0, cam.height - h))
        canvas = np.zeros((self.SIZE[1], self.SIZE[0], 3), np.uint8)
        crop = cv2.resize(f.tele[y : y + h, x : x + w], (960, 540), interpolation=cv2.INTER_CUBIC)
        canvas[:, :960] = cv2.cvtColor(crop, cv2.COLOR_GRAY2BGR)
        tele = cv2.cvtColor(cv2.resize(f.tele, (320, 180), interpolation=cv2.INTER_AREA), cv2.COLOR_GRAY2BGR)
        s = 320 / cam.width
        cv2.rectangle(tele, (int(x * s), int(y * s)), (int((x + w) * s), int((y + h) * s)), (80, 220, 80), 1)
        canvas[:180, 960:] = tele
        wide = cv2.cvtColor(cv2.resize(f.wide, (320, 180), interpolation=cv2.INTER_AREA), cv2.COLOR_GRAY2BGR)
        r = 320 * cam.hfov / self.cfg.wide.hfov
        cv2.rectangle(wide, (int(160 - r / 2), int(90 - r * 9 / 32)), (int(160 + r / 2), int(90 + r * 9 / 32)), (80, 220, 80), 1)
        canvas[185:365, 960:] = wide
        color = {"TRACK": (80, 220, 80), "COAST": (0, 190, 255), "HOLD": (60, 60, 255)}.get(tr.state.value, (220, 220, 220))
        src = {"予測": "predict"}.get(tr.source, tr.source)
        lines = [(f"T{flight_t:+07.1f} s", (255, 255, 255)), (f"{tr.state.value} {src}", color),
                 (f"AZ {row['cam_az']:6.1f}  EL {row['cam_el']:5.1f}", (255, 255, 255)),
                 (f"error {row['error']:.2f} deg" if row["burning"] else "", (200, 200, 200))]
        for i, (s_, c_) in enumerate(lines):
            cv2.putText(canvas, s_, (972, 402 + 36 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.7, c_, 2, cv2.LINE_AA)
        self.out.write(canvas)

    def close(self) -> None:
        self.out.release()


def _job(args) -> Result:
    sc, video, csv_path = args
    cv2.setNumThreads(1)
    return simulate(sc, video=video, csv_path=csv_path)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--scenario", choices=SCENARIOS, default="clear")
    ap.add_argument("--all", action="store_true", help="全条件を並列で実行")
    ap.add_argument("--random", type=int, metavar="N", help="ランダム条件をN通り並列で実行")
    ap.add_argument("--seed", type=int, default=0, help="ランダム条件の最初の番号")
    ap.add_argument("--video", help="確認用動画 (.mp4)")
    ap.add_argument("--csv", help="時系列データ (.csv)")
    ap.add_argument("--json", help="結果 (.json)")
    a = ap.parse_args()
    if a.all or a.random:
        if a.video or a.csv:
            ap.error("--video と --csv は --scenario と組み合わせてください")
        todo = list(SCENARIOS.values()) if a.all else []
        todo += [random_scenario(a.seed + i) for i in range(a.random or 0)]
        with ProcessPoolExecutor() as ex:
            res = list(ex.map(_job, [(sc, None, None) for sc in todo]))
    else:
        res = [_job((SCENARIOS[a.scenario], a.video, a.csv))]
    print(f"{'scenario':<12}{'発見(s)':>8}{'望遠':>8}{'配信':>8}{'RMS°':>8}{'最大°':>8}{'最長外れ(s)':>10}{'°/s':>7}  最終")
    for r in res:
        acq = "-" if r.acquired_after is None else f"{r.acquired_after:.2f}"
        print(f"{r.scenario:<12}{acq:>10}{r.in_tele:>10.1%}{r.in_crop:>10.1%}{r.rms_error:>8.3f}{r.max_error:>10.3f}"
              f"{r.longest_out:>12.2f}{r.max_rate:>8.2f}  {r.final_state}{'  誤発見' if r.false_start else ''}")
    if a.json:
        Path(a.json).parent.mkdir(parents=True, exist_ok=True)
        Path(a.json).write_text(json.dumps([asdict(r) for r in res], ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
