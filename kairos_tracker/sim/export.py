"""配信画面とデモ動画に渡す記録を書き出す。

例: python -m kairos_tracker.sim.export --scenario clouds --out out/demo --frames demo/edit.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from ..config import Camera, Config
from ..geometry import project, unit, unproject
from ..gimbal import pan_to_az
from .run import simulate
from .scenarios import SCENARIOS
from .scene import Scene

# 模擬映像（白黒）を見やすい色に置き換える
_TONE = np.array([[0, 10, 12, 14], [52, 36, 48, 40], [88, 52, 92, 148], [118, 118, 160, 200],
                  [178, 204, 212, 220], [205, 236, 238, 240], [255, 255, 250, 232]], float)
_LUT = np.stack([np.interp(np.arange(256), _TONE[:, 0], _TONE[:, c]) for c in (3, 2, 1)], -1).astype(np.uint8)


def _color(gray: np.ndarray) -> np.ndarray:
    return _LUT[gray]


def needed_times(edit: list) -> list[float]:
    """編集表 [[動画の秒, 打ち上げからの秒], ...] から、動画の各コマが使う時刻を求める。"""
    v, t = np.array(edit, float).T
    return np.interp(np.arange(0, v[-1], 1 / 30), v, t).tolist()


def export(name: str, out: Path, edit: list | None) -> None:
    cfg, sc = Config(), SCENARIOS[name]
    out.mkdir(parents=True, exist_ok=True)
    # 配信映像は 4K から切り出した画に相当する細かさで描き直す
    view = Camera(float(2 * np.degrees(np.arctan(np.tan(np.radians(cfg.tele.hfov / 2)) * cfg.crop_fraction))), 1280, 720)
    look = Scene(sc, cfg.site)
    look.smooth = True
    keep = {round(t * 30) for t in needed_times(edit)} if edit else set()
    rows: list[dict] = []

    def on_frame(frame, tracker, row, flight_t):
        cx, cy = tracker.crop_center(frame.t, frame.pan, frame.tilt)
        az, el = unproject(cfg.tele, row["cam_az"], row["cam_el"], (cx * cfg.tele.width, cy * cfg.tele.height))
        aim = [None, None]
        if tracker.est.ready and row["state"] in ("TRACK", "COAST"):
            a, e = tracker.est.at(frame.t)[:2]
            p = project(cfg.tele, pan_to_az(frame.pan, cfg.pan_zero_az), frame.tilt, unit(a, e))
            if np.isfinite(p).all():
                aim = (p / (cfg.tele.width, cfg.tele.height)).round(4).tolist()
        n = round(flight_t * 30)
        rows.append(dict(
            t=round(flight_t, 3), state=row["state"], source=row["source"], burning=bool(row["burning"]),
            visible=bool(row["visible"]), az=round(row["cam_az"], 3), el=round(row["cam_el"], 3),
            error=round(row["error"], 3), pan_rate=round(row["pan_rate"], 2), tilt_rate=round(row["tilt_rate"], 2),
            crop=[round(cx, 4), round(cy, 4)], aim=aim,
        ))
        if n in keep:
            img = look.render(view, float(az), float(el), row["t"])
            opt = [cv2.IMWRITE_JPEG_QUALITY, 90]
            cv2.imwrite(str(out / f"main_{n}.jpg"), _color(img), opt)
            cv2.imwrite(str(out / f"tele_{n}.jpg"), cv2.resize(frame.tele, (640, 360), interpolation=cv2.INTER_AREA), opt)
            cv2.imwrite(str(out / f"wide_{n}.jpg"), cv2.resize(frame.wide, (640, 360), interpolation=cv2.INTER_AREA), opt)

    res = simulate(sc, cfg, on_frame=on_frame)
    data = dict(scenario=name, note=sc.note, rows=rows)
    (out / "log.js").write_text("window.KAIROS_LOG=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(f"{len(rows)} 行, 画像 {len(keep)} 時刻, 望遠に写った割合 {res.in_tele:.1%}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--scenario", choices=SCENARIOS, default="clouds")
    ap.add_argument("--out", type=Path, default=Path("out/demo"))
    ap.add_argument("--frames", type=Path, help="編集表 (.json)。指定すると、動画に使う画像も書き出す")
    a = ap.parse_args()
    export(a.scenario, a.out, json.loads(a.frames.read_text()) if a.frames else None)


if __name__ == "__main__":
    main()
