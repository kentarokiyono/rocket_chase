"""リハーサル用の模擬カメラ映像を、記録 overlay/log.js と同じ向き・同じ時刻で書き出す。

先に python demo/ridge.py で山並みを作る。
例: python demo/camera.py   → out/camera.mp4（先頭のコマが記録の最初の時刻）
"""
import json
import subprocess
import sys
from multiprocessing import get_context
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from kairos_tracker.config import Camera, Config  # noqa: E402
from kairos_tracker.geometry import unproject  # noqa: E402
from kairos_tracker.sim.scenarios import SCENARIOS  # noqa: E402
sys.path.insert(0, str(ROOT / "demo"))
from look import Look  # noqa: E402

FPS, W, H = 15, 1280, 720
text = (ROOT / "overlay/log.js").read_text()
LOG = json.loads(text[text.index("{") : text.rindex("}") + 1])
ROWS = LOG["rows"][:: 30 // FPS]
cfg, sc = Config(), SCENARIOS[LOG["scenario"]]
view = Camera(float(2 * np.degrees(np.arctan(np.tan(np.radians(cfg.tele.hfov / 2)) * cfg.crop_fraction))), W, H)
cv2.setNumThreads(1)
look = Look(sc, view, cfg.site)


def draw(r):
    az, el = unproject(cfg.tele, r["az"], r["el"], (r["crop"][0] * cfg.tele.width, r["crop"][1] * cfg.tele.height))
    return look.render(float(az), float(el), r["t"] + sc.liftoff).tobytes()


if __name__ == "__main__":
    out = ROOT / "out/camera.mp4"
    ff = subprocess.Popen(
        ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-vf", "hqdn3d=1.5:1.5:3:3", "-c:v", "libx264", "-crf", "23", "-g", str(FPS), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)],
        stdin=subprocess.PIPE,
    )
    with get_context("spawn").Pool(4) as pool:
        for img in pool.imap(draw, ROWS, chunksize=8):
            ff.stdin.write(img)
    ff.stdin.close()
    if ff.wait():
        sys.exit("ffmpeg が失敗した")
    print(f"{out} {len(ROWS)}コマ 先頭 T{ROWS[0]['t']:+.1f}秒 {out.stat().st_size / 1e6:.1f}MB")
