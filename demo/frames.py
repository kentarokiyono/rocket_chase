"""仕組みの動画に使う3つのカメラ画像を、記録 out/demo/log.js と同じ向きで描き直す → out/demo/{main,tele,wide}_*.jpg

先に python -m kairos_tracker.sim.export --scenario clouds --out out/demo と python demo/ridge.py を実行する。
追尾の計算は簡略な模擬画像で行ったもので、ここで変えるのは見た目だけ。
"""
import json
import sys
from multiprocessing import get_context
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "demo")]
from look import Look  # noqa: E402

from kairos_tracker.config import Camera, Config  # noqa: E402
from kairos_tracker.geometry import unproject  # noqa: E402
from kairos_tracker.sim.export import needed_times  # noqa: E402
from kairos_tracker.sim.scenarios import SCENARIOS  # noqa: E402

OUT = ROOT / "out/demo"
text = (OUT / "log.js").read_text()
LOG = json.loads(text[text.index("{") : text.rindex("}") + 1])
KEEP = {round(t * 30) for t in needed_times(json.loads((ROOT / "demo/edit.json").read_text()))}
ROWS = [r for r in LOG["rows"] if round(r["t"] * 30) in KEEP]
cfg, sc = Config(), SCENARIOS[LOG["scenario"]]
cv2.setNumThreads(1)
_look = {}


def look(name):
    if name not in _look:
        half = np.degrees(np.arctan(np.tan(np.radians(cfg.tele.hfov / 2)) * cfg.crop_fraction))
        cam = {"main": Camera(float(2 * half), 1280, 720), "tele": Camera(cfg.tele.hfov, 854, 480), "wide": Camera(cfg.wide.hfov, 854, 480)}[name]
        _look[name] = Look(sc, cam, cfg.site, "ridge_wide" if name == "wide" else "ridge")
    return _look[name]


def draw(r):
    n, t = round(r["t"] * 30), r["t"] + sc.liftoff
    az, el = unproject(cfg.tele, r["az"], r["el"], (r["crop"][0] * cfg.tele.width, r["crop"][1] * cfg.tele.height))
    for name, a, e in (("main", az, el), ("tele", r["az"], r["el"]), ("wide", r["az"], r["el"])):
        img = look(name).render(float(a), float(e), t)
        if name != "main":  # 追尾に使う画像は白黒
            img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        cv2.imwrite(str(OUT / f"{name}_{n}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 92])


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("*_*.jpg"):
        f.unlink()
    with get_context("spawn").Pool(4) as pool:
        for _ in pool.imap_unordered(draw, ROWS, chunksize=8):
            pass
    print(len(ROWS), "時刻")
