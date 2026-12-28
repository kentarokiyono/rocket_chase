"""学校から射場の方向に見える山並みと海を、標高データと航空写真から描く → out/ridge.npz, out/ridge_wide.npz

国土地理院の標高タイル（5m・10mメッシュ）と全国最新写真を out/dem に保存して使う。
建物と電柱はデータにないため描かない。木の高さは仮定。
"""
import math
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DEM = ROOT / "out/dem"
BASE = "https://cyberjapandata.gsi.go.jp/xyz"
SCHOOL, EYE = (33.46288, 135.77889), 16.0  # 射点から config.Site の距離と方位で逆算した位置、カメラの標高m
EL0, EL1 = -1.3, 1.1
SUN_AZ, SUN_EL = 227.0, 19.0  # 1月22日15時すぎ
NEAR_KM = 4.0  # これより手前の岩場や防波堤は、標高データが粗く形が崩れるので海として描く
CELL = 0.75  # 樹冠の模様の1画素 m


def lonlat(az, d):
    b = np.radians(az)
    return SCHOOL[1] + d * np.sin(b) / (111.32 * math.cos(math.radians(33.5))), SCHOOL[0] + d * np.cos(b) / 110.9


def pixel(az, d, z):
    """方位・距離km を、ズーム z の世界画素座標へ。"""
    lo, la = lonlat(az, d)
    n = 256 * 2**z
    return (lo + 180) / 360 * n - 0.5, (1 - np.arcsinh(np.tan(np.radians(la))) / np.pi) / 2 * n - 0.5


def fetch(kind, ext, z, a0, a1, dmax):
    az, d = np.meshgrid(np.linspace(a0, a1, 160), np.arange(0.0, dmax, 0.1))
    x, y = pixel(az, d, z)
    tiles = sorted(set(zip((x // 256).astype(int).ravel().tolist(), (y // 256).astype(int).ravel().tolist())))

    def get(t):
        f = DEM / f"{kind}_{z}_{t[0]}_{t[1]}.{ext}"
        if not f.exists():
            try:
                f.write_bytes(urllib.request.urlopen(f"{BASE}/{kind}/{z}/{t[0]}/{t[1]}.{ext}", timeout=30).read())
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                f.write_bytes(b"")
        return cv2.imread(str(f)) if f.stat().st_size else None

    with ThreadPoolExecutor(6) as pool:
        imgs = list(pool.map(get, tiles))
    x0, y0 = min(t[0] for t in tiles), min(t[1] for t in tiles)
    out = np.zeros(((max(t[1] for t in tiles) - y0 + 1) * 256, (max(t[0] for t in tiles) - x0 + 1) * 256, 3), np.uint8)
    have = np.zeros(out.shape[:2], bool)
    for (tx, ty), im in zip(tiles, imgs):
        if im is not None:
            s = np.s_[(ty - y0) * 256 : (ty - y0 + 1) * 256, (tx - x0) * 256 : (tx - x0 + 1) * 256]
            out[s], have[s] = im, True
    return out, have, x0 * 256, y0 * 256


def height(img, have):
    b = img.astype(np.int64)
    v = b[..., 2] * 65536 + b[..., 1] * 256 + b[..., 0]
    ok = have & (v != 2**23)
    return np.where(ok, np.where(v < 2**23, v, v - 2**24) * 0.01, 0).astype(np.float32), ok.astype(np.float32)


def noise(n, sigma, seed):
    a = cv2.GaussianBlur(np.random.default_rng(seed).normal(size=(n, n)).astype(np.float32), (0, 0), sigma, borderType=cv2.BORDER_REFLECT_101)
    return (a - a.mean()) / a.std()


def crowns():
    """丸い樹冠を敷き詰めた高さ（0〜1）と、木ごとの明るさ。"""
    n, r = 2048, np.random.default_rng(1)
    m = np.full((n, n), 255, np.uint8)
    p = r.integers(0, n, (int((n * CELL) ** 2 / 60), 2))
    m[p[:, 0], p[:, 1]] = 0
    d, lab = cv2.distanceTransformWithLabels(m, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    tall = r.uniform(0.55, 1.0, lab.max() + 1).astype(np.float32)[lab]
    tone = r.normal(0, 1, lab.max() + 1).astype(np.float32)[lab]
    dome = tall * np.sqrt(np.clip(1 - (d * CELL / 6.5) ** 2, 0, 1))
    return cv2.GaussianBlur(dome, (0, 0), 0.8), tone


def main(name, AZ0, AZ1, RES):
    DEM.mkdir(parents=True, exist_ok=True)
    A0, A1 = AZ0 - 1, AZ1 + 1
    a, ha, ax, ay = fetch("dem5a_png", "png", 15, A0, A1, 19)
    b, hb, bx, by = fetch("dem_png", "png", 14, A0, A1, 19)
    p, hp, px, py = fetch("seamlessphoto", "jpg", 16, A0, A1, 17)
    (a, oka), (b, okb) = height(a, ha), height(b, hb)
    photo = (cv2.GaussianBlur(p, (0, 0), 0.8).astype(np.float32) / 255) ** 2.2
    crown, tone = crowns()
    wave = 0.6 * noise(2048, 1.2, 2) + 0.6 * noise(2048, 4, 3)
    look = lambda m, x, y: cv2.remap(m, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)  # noqa: E731

    dist = np.concatenate([np.arange(0.1, 2, 0.002), np.arange(2, 18, 0.004)])
    els = np.arange(EL1, EL0, -RES)
    azs = np.arange(AZ0, AZ1, RES)
    drop = (dist * 1000) ** 2 / (2 * 6_371_000 * 1.15)
    s = np.array([math.sin(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)), math.cos(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)), math.sin(math.radians(SUN_EL))])
    rgb = np.zeros((len(els), len(azs), 3), np.float32)
    far = np.full((len(els), len(azs)), np.inf, np.float32)

    def ground(az, d):
        x, y = pixel(az, d, 15)
        w = np.clip(look(oka, x - ax, y - ay) * 4 - 3, 0, 1)
        h5 = look(a, x - ax, y - ay)
        x, y = pixel(az, d, 14)
        return w * h5 + (1 - w) * look(b, x - bx, y - by)

    for i0 in range(0, len(azs), 250):
        az, d = np.meshgrid(azs[i0 : i0 + 250], dist, indexing="ij")
        h = ground(az, d)
        e = d * 1000 * np.sin(np.radians(az))
        n = d * 1000 * np.cos(np.radians(az))
        x, y = pixel(az, d, 16)
        col = np.dstack([look(photo[..., c], x - px, y - py) for c in (2, 1, 0)])
        sea = (d < NEAR_KM) | ((h < 0.3) & (col[..., 0] < col[..., 2] * 1.05))
        h = np.where(d < NEAR_KM, 0, h)
        wood = np.clip((h - 3) / 6, 0, 1) * np.clip((0.16 - col.mean(-1)) / 0.08, 0, 1)
        at = lambda m, ox=0, oy=0: look(m, (e + ox) / CELL % 2047, (n + oy) / CELL % 2047)  # noqa: E731
        t, hue = at(crown), at(tone)
        top = h + wood * (5 + 6 * t)
        ang = np.degrees(np.arctan((top - EYE - drop) / (d * 1000)))
        peak = np.maximum.accumulate(ang, axis=1)
        # 地面の傾き（木の凹凸を含む）
        q = 6.0
        de = lambda ox, oy: ground_at(ground, e + ox, n + oy)  # noqa: E731
        gx, gy = (de(q, 0) - de(-q, 0)) / (2 * q), (de(0, q) - de(0, -q)) / (2 * q)
        tx, ty = at(crown, 1) - at(crown, -1), at(crown, 0, 1) - at(crown, 0, -1)
        tx, ty = 2.2 * tx, 2.2 * ty
        gx, gy = gx + wood * tx, gy + wood * ty
        lit = np.clip((-gx * s[0] - gy * s[1] + s[2]) / np.sqrt(1 + gx**2 + gy**2), 0, 1)
        gap = 1 - wood * (1 - np.clip(0.18 + 1.0 * t, 0, 1))  # 木の間は暗い
        shade = 0.34 * gap[..., None] * np.array([0.75, 0.95, 1.25]) + 2.3 * (lit * gap)[..., None] * np.array([1.0, 0.93, 0.80])
        leaf = np.array([0.050, 0.074, 0.026]) * (1 + 0.22 * hue[..., None] * np.array([1.2, 0.9, 0.8]))
        w = 0.6 * wood[..., None]
        c = (col * (1 - w) + leaf * w) * shade
        ripple = look(wave, (e - n) / 5 % 2047, (e + n) / 9 % 2047)
        c = np.where(sea[..., None], np.array([0.045, 0.110, 0.190]) * (1 + 0.16 * ripple[..., None]), c)
        for k in range(az.shape[0]):
            j = np.searchsorted(peak[k], els)
            hit = j < len(dist)
            rgb[hit, i0 + k] = c[k, j[hit]]
            far[hit, i0 + k] = dist[j[hit]]
    np.savez_compressed(ROOT / f"out/{name}.npz", rgb=rgb.astype(np.float16), far=far.astype(np.float16), az0=AZ0, el1=EL1, res=RES)
    line = els[np.argmax(np.isfinite(far), axis=0)]
    print("稜線の仰角", {float(z): round(float(line[int((z - AZ0) / RES)]), 2) for z in (45, 47, 48.3, 50, 52, 54)})


def ground_at(ground, e, n):
    return ground(np.degrees(np.arctan2(e, n)), np.hypot(e, n) / 1000)


if __name__ == "__main__":
    main("ridge", 41.0, 56.0, 0.002)
    main("ridge_wide", 22.0, 76.0, 0.015)  # 広角カメラ用
