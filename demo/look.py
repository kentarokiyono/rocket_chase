"""リハーサル用のカメラ映像を写実寄りに描く。軌道と雲の位置は kairos_tracker.sim の想定のまま使う。

光は線形で計算し、最後に見た目の明るさへ直す。噴煙の太さ、色、揺れは想定。
"""
from pathlib import Path

import cv2
import numpy as np

from kairos_tracker.config import Site
from kairos_tracker.geometry import project, unproject
from kairos_tracker.sim.scene import Scene

ROOT = Path(__file__).resolve().parent.parent
HAZE_KM, BODY_LEN, BODY_DIA = 34.0, 18.0, 1.35
HORIZON, ZENITH = np.array([0.50, 0.68, 0.86], np.float32), np.array([0.050, 0.135, 0.36], np.float32)
WHITE, SHADOW = np.array([1.02, 0.98, 0.92], np.float32), np.array([0.40, 0.49, 0.64], np.float32)


def fbm(h, w, base, seed, octaves=6, gain=0.55):
    """なめらかな雑音を重ねた模様。平均0、標準偏差1。"""
    r, out, amp = np.random.default_rng(seed), np.zeros((h, w), np.float32), 1.0
    for k in range(octaves):
        s = base / 2**k
        if s < 1:
            break
        g = r.normal(size=(int(h / s) + 4, int(w / s) + 4)).astype(np.float32)
        out += amp * cv2.resize(g, (int(g.shape[1] * s), int(g.shape[0] * s)), interpolation=cv2.INTER_CUBIC)[:h, :w]
        amp *= gain
    return (out - out.mean()) / out.std()


def sky(el):
    k = np.clip(np.asarray(el, np.float32) / 90, 0, 1)[..., None] ** 0.42
    return HORIZON * (1 - k) + ZENITH * k


def make_puffs(count=20, n=192):
    """煙のかたまり1個ずつの (濃さ, 日の当たり方)。太陽は撮影者の後ろ上にある。"""
    y, x = np.mgrid[-1 : 1 : n * 1j, -1 : 1 : n * 1j].astype(np.float32)
    r, out = np.hypot(x, y), []
    for i in range(count):
        a, b = fbm(n, n, 56, 10 + i, 5, 0.6), fbm(n, n, 30, 90 + i, 5, 0.62)
        body = np.clip(0.80 + 0.13 * a - r, 0, 1)
        alpha = np.clip(body * 3.2, 0, 1) * np.clip((0.99 - r) * 9, 0, 1)
        bump = cv2.GaussianBlur(body * 2.2 + 0.16 * b, (0, 0), 1.5)
        gy, gx = np.gradient(bump * n / 14)
        lit = np.clip(0.70 + 0.8 * (gy * 0.9 + gx * 0.35), 0.0, 1.25)
        out.append((cv2.GaussianBlur(alpha, (0, 0), 1.2), lit.astype(np.float32)))
    return out


class Look:
    def __init__(self, sc, cam, site=Site(), ridge="ridge"):
        self.sim, self.sc, self.cam, self.site = Scene(sc, site), sc, cam, site
        z = np.load(ROOT / f"out/{ridge}.npz")
        rgb, far = z["rgb"].astype(np.float32), z["far"].astype(np.float32)
        self.az0, self.el1, self.res = float(z["az0"]), float(z["el1"]), float(z["res"])
        land = np.isfinite(far)
        t = np.exp(-np.where(land, far, 0) / HAZE_KM)[..., None]
        # 透明度をかけた色で持ち、縁のにじみを防ぐ
        self.land = np.dstack([(rgb * t + HORIZON * 0.92 * (1 - t)) * land[..., None], land.astype(np.float32)])
        self.land[-1] = self.land[-1].mean(0)  # 範囲より下はなだらかな海にする
        self.puffs = make_puffs()
        self.clouds = [self._cloud(c, i) for i, c in enumerate(sc.clouds)]
        self.cirrus = np.clip(fbm(900, 1800, 260, 77, 8, 0.6) * 0.5 + 0.1, 0, 2)
        self.grid = np.stack(np.meshgrid(np.arange(cam.width, dtype=np.float32), np.arange(cam.height, dtype=np.float32)), -1)
        r = np.random.default_rng(5)
        self.grain = r.normal(0, 0.9, (cam.height + 64, cam.width + 64, 1)).astype(np.float32)
        self.shift = r.normal(size=(2, 400))
        lin = np.linspace(0, 1, 4096)
        self.curve = (np.where(lin < 0.0031308, 12.92 * lin, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - 0.055) * 255).astype(np.float32)

    def _cloud(self, c, i):
        """記録と同じ位置・大きさの雲。縁と濃淡だけを細かくする。"""
        res, pad = 0.008, 1.5
        hw, hh = c.width / 2 * pad / np.cos(np.radians(c.el)), c.height / 2 * pad
        w, h = int(2 * hw / res), int(2 * hh / res)
        v, u = np.mgrid[pad : -pad : h * 1j, -pad : pad : w * 1j].astype(np.float32)
        r = np.hypot(u, v) + 0.12 * np.sin(7 * u + 3 * v) + 0.08 * np.sin(13 * v - 5 * u)
        a, b = fbm(h, w, 220, 31 + i, 8, 0.6), fbm(h, w, 110, 41 + i, 7, 0.62)
        d = np.clip((1.12 - r + 0.13 * a) / 0.42, 0, 1)
        d *= np.clip((pad - np.maximum(np.abs(u), np.abs(v))) * 6, 0, 1)
        thick = cv2.GaussianBlur(d + 0.16 * b, (0, 0), 5)
        slope = sum((thick - np.roll(thick, (k, k // 3), (0, 1))) / k for k in (6, 14, 32))
        soft = cv2.GaussianBlur(d, (0, 0), 60)
        light = 0.62 + 0.30 * np.tanh(16 * slope) + 0.05 * b - 0.22 * (soft - 0.5)
        alpha, light = (1 - np.exp(-5.5 * c.density * d**1.4)).astype(np.float32), np.clip(light, 0.2, 1.0).astype(np.float32)
        k = max(int(self.cam.deg_per_px / res), 1)  # 画角の広いカメラでは、先に粗くしてちらつきを防ぐ
        alpha, light = (cv2.resize(m, (w // k, h // k), interpolation=cv2.INTER_AREA) for m in (alpha, light))
        return c.az - hw, c.el + hh, res * k, alpha, light

    @staticmethod
    def _pick(m, x, y, mode=cv2.BORDER_CONSTANT):
        return cv2.remap(m, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=mode, borderValue=0)

    def render(self, az, el, t):
        cam = self.cam
        h, w = cam.height, cam.width
        gaz, gel = (g.astype(np.float32) for g in unproject(cam, az, el, self.grid))
        img = sky(gel)
        ci = self._pick(self.cirrus, (gaz * 9) % 1799, np.clip((90 - gel) * 9.9, 0, 898), cv2.BORDER_REFLECT_101)
        img += (0.055 * ci * np.clip(gel / 12, 0, 1))[..., None] * (WHITE - img)
        ft = self.sim.flight_time(t)
        if ft > 0:
            self._plume(img, az, el, ft)
            self._rocket(img, az, el, ft, t)
        for a0, e1, res, alpha, light in self.clouds:
            x, y = (gaz - a0) / res, (e1 - gel) / res
            if x.max() < 0 or y.max() < 0 or x.min() > alpha.shape[1] or y.min() > alpha.shape[0]:
                continue
            a, l = self._pick(alpha, x, y)[..., None], self._pick(light, x, y)[..., None]
            img += a * (SHADOW * (1 - l) + WHITE * 0.96 * l - img)
        if el - cam.hfov < self.el1:
            # 地表近くのかげろう
            x, y = (gaz - self.az0) / self.res, (self.el1 - gel) / self.res
            x = x + (0.5 * np.sin(y * 0.11 + t * 9) + 0.4 * np.sin(y * 0.23 - t * 13)).astype(np.float32)
            y = y + (0.45 * np.sin(x * 0.07 + t * 8)).astype(np.float32)
            m = self._pick(self.land, x, np.minimum(y, self.land.shape[0] - 1.01))
            img = img * (1 - m[..., 3:]) + m[..., :3]
        img = cv2.GaussianBlur(img, (0, 0), 0.75)
        out = self.curve[(np.clip(self._tone(img), 0, 1) * 4095).astype(np.int32)]
        gy, gx = np.random.default_rng(int(t * 1000)).integers(0, 64, 2)
        out = out + self.grain[gy : gy + h, gx : gx + w]
        return np.clip(out[..., ::-1], 0, 255).astype(np.uint8)

    @staticmethod
    def _tone(x):
        """明るいところだけなだらかに抑える。"""
        k = 0.78
        return np.where(x < k, x, k + (1 - k) * (1 - np.exp(-(x - k) / (1 - k) / 1.25)))

    def _wobble(self, s, k):
        x = np.asarray(s) % 398
        i = x.astype(int)
        f = x - i
        f = f * f * (3 - 2 * f)
        return self.shift[k][i] * (1 - f) + self.shift[k][i + 1] * f

    def _plume(self, img, az, el, ft):
        cam, traj = self.cam, self.sim.traj
        stop = min(ft, self.sc.end)
        # 画面に入る時間帯を粗く探し、太さに合わせた間隔で煙を並べる
        STEP = 0.004
        num = np.arange(int(0.3 / STEP), int(stop / STEP) + 1)
        num = num[(num % 8 == 0) | (num * STEP > stop - 4)]
        born = num * STEP
        if not len(born):
            return
        pos, wid, op = self._smoke(born, ft)
        px = project(cam, az, el, pos)
        dist = np.linalg.norm(pos, axis=1)
        wpx = np.degrees(wid / dist) / cam.deg_per_px
        ok = np.isfinite(px).all(1)
        ok &= (px[:, 0] > -wpx) & (px[:, 0] < cam.width + wpx) & (px[:, 1] > -wpx) & (px[:, 1] < cam.height + wpx)
        if not ok.any():
            return
        idx = np.flatnonzero(ok)
        # 太さに合う間隔だけ残す。間引く番号は固定なので、コマごとにちらつかない
        gap = np.hypot(*np.gradient(px[idx], axis=0).T) / np.gradient(num[idx]) if len(idx) > 1 else np.ones(1)
        stride = 2 ** np.clip(np.floor(np.log2(np.maximum(np.maximum(wpx[idx] * 0.16, 0.5) / np.maximum(gap, 1e-6), 1))), 0, 9).astype(int)
        idx = idx[num[idx] % stride == 0]
        px, wpx, op, born, dist, num = px[idx], wpx[idx], op[idx], born[idx], dist[idx], num[idx]
        hue = sky(np.array([max(el, 1.0)]))[0]
        for k in range(len(idx)):
            size = float(wpx[k] * 1.75)
            n = int(num[k]) * 2654435761 % 2**32 >> 8
            alpha, lit = self.puffs[n % len(self.puffs)]
            clear = np.exp(-min(dist[k] / 1000, 7.0 / np.sin(np.radians(max(el, 4)))) / (HAZE_KM * 1.6))
            glow = np.exp(-(ft - born[k]) / 0.10) if ft <= self.sc.end else 0.0
            self._stamp(img, alpha, lit, px[k], max(size, 2.0), float(op[k]), hue, clear, glow, n)

    def _smoke(self, born, ft):
        age = np.maximum(ft - born, 0.0)
        pos = self.sim.traj.position(born)
        alt = pos[:, 2]
        wid = 5.0 + 9.0 * age**0.75 * (1 + alt / 20_000)
        drift = self.sim.wind * (age * np.clip(age / 10, 0, 1))[:, None]
        shear = np.stack([self._wobble(alt / 900, 0), self._wobble(alt / 900 + 50, 1), np.zeros(len(alt))], 1) * (np.clip(age - 2, 0, None) * 1.6)[:, None]
        rough = np.stack([self._wobble(born * 5, 0), self._wobble(born * 5 + 100, 1), self._wobble(born * 5 + 200, 0)], 1) * (0.13 * wid * np.clip(age, 0, 1))[:, None]
        op = 0.62 * np.exp(-age / 80.0) * np.exp(-np.maximum(alt - 15_000, 0) / 22_000)
        return pos + drift + shear + rough, wid, op

    @staticmethod
    def _stamp(img, alpha, lit, c, size, op, hue, clear, glow, n):
        H, W = img.shape[:2]
        x0, y0 = max(int(c[0] - size / 2), 0), max(int(c[1] - size / 2), 0)
        x1, y1 = min(int(c[0] + size / 2) + 2, W), min(int(c[1] + size / 2) + 2, H)
        if x0 >= x1 or y0 >= y1:
            return
        s, m = alpha.shape[0] / size, alpha.shape[0] / 2
        flip = -1 if n % 2 else 1
        M = np.array([[flip * s, 0, m + flip * (x0 - c[0]) * s], [0, s, m + (y0 - c[1]) * s]], np.float32)
        f = cv2.WARP_INVERSE_MAP | (cv2.INTER_AREA if s > 2 else cv2.INTER_LINEAR)
        src = (alpha, lit)
        if s > 2:
            q = max(int(alpha.shape[0] / s), 2)
            src = tuple(cv2.resize(v, (q, q), interpolation=cv2.INTER_AREA) for v in src)
            r = q / alpha.shape[0]
            M = M * r
        a, l = (cv2.warpAffine(v, M, (x1 - x0, y1 - y0), flags=f) for v in src)
        a, l = (a * op)[..., None], l[..., None]
        col = SHADOW * (1 - l) + WHITE * l
        col = col + glow * np.array([1.0, 0.50, 0.14], np.float32)
        col = col * clear + hue * (1 - clear)
        p = img[y0:y1, x0:x1]
        p += a * (col - p)

    def _rocket(self, img, az, el, ft, t):
        if ft > self.sc.end:
            return
        traj, cam = self.sim.traj, self.cam
        p = traj.position(ft)
        d = traj.position(ft + 0.1) - p
        d = d / max(np.linalg.norm(d), 1e-6)
        a, b = project(cam, az, el, np.stack([p, p + d * BODY_LEN]))
        if not np.isfinite([a, b]).all() or np.abs(a).max() > 3 * cam.width:
            return
        dist = float(np.linalg.norm(p))
        ppm = 1 / np.degrees(1 / dist) * cam.deg_per_px
        ppm = 1 / ppm  # 1m あたりの画素
        v = b - a
        long = float(np.hypot(*v))
        u = v / long if long > 0.3 else np.array([0.0, -1.0])
        # 炎: 白く飛んだ芯と、だいだい色のにじみ。高いところほど広がる
        r = np.random.default_rng(int(t * 30))
        flick = 1 + 0.10 * r.normal()
        alt = p[2] / 1000
        size, wide = 40 * flick, 1.5 * (1 + alt / 18)
        for k, x in enumerate(np.linspace(0, 1, 14)):
            c = a - u * (x * size * (long / BODY_LEN if long > 1 else ppm * 0.3))
            s = max(wide * ppm * (0.75 + 0.9 * x - 1.35 * x * x), 0.6)
            amp = 2.6 * (1 - x) ** 1.1 * min((14_000 / dist) ** 1.0, 1.2)
            self._glow(img, c, s, amp * np.array([1.0, 0.74 - 0.28 * x, 0.42 - 0.34 * x]))
        self._glow(img, a, max(9 * ppm, 3.0), 0.30 * np.array([1.0, 0.66, 0.34]) * min(14_000 / dist, 1))
        # 機体: 細いので4倍の細かさで描いて縮める
        if long > 0.8:
            self._hull(img, a, b, u, max(BODY_DIA * ppm, 0.4))

    @staticmethod
    def _glow(img, c, s, amp):
        R = int(4 * s) + 2
        x0, x1, y0, y1 = max(int(c[0]) - R, 0), min(int(c[0]) + R + 2, img.shape[1]), max(int(c[1]) - R, 0), min(int(c[1]) + R + 2, img.shape[0])
        if x0 < x1 and y0 < y1:
            yy, xx = np.ogrid[y0:y1, x0:x1]
            img[y0:y1, x0:x1] += (np.exp(-((xx - c[0]) ** 2 + (yy - c[1]) ** 2) / (2 * s * s))[..., None] * amp).astype(np.float32)

    @staticmethod
    def _hull(img, a, b, u, dia):
        K = 8
        lo, hi = np.floor(np.minimum(a, b) - 4).astype(int), np.ceil(np.maximum(a, b) + 4).astype(int)
        x0, y0, x1, y1 = max(lo[0], 0), max(lo[1], 0), min(hi[0], img.shape[1]), min(hi[1], img.shape[0])
        if x0 >= x1 or y0 >= y1:
            return
        n, tip = np.array([-u[1], u[0]]), (b - a)
        side = [(0, 0.5), (0.80, 0.5), (0.90, 0.40), (0.97, 0.2), (1, 0)]
        def poly(q0, q1):  # 横方向 q0〜q1（-1〜1）の帯
            pts = [a + tip * f + n * dia * w * q0 for f, w in side] + [a + tip * f + n * dia * w * q1 for f, w in side[::-1]]
            return np.round((np.array(pts) - [x0, y0] + 0.5) * K * 16).astype(np.int32)
        mask = np.zeros(((y1 - y0) * K, (x1 - x0) * K), np.float32)
        part = np.s_[y0:y1, x0:x1]
        for q0, q1, tone in ((-1, 1, 0.95), (0.35 if n[0] > 0 else -1, 1 if n[0] > 0 else -0.35, 0.62)):
            m = mask.copy()
            cv2.fillPoly(m, [poly(q0, q1)], 1.0, cv2.LINE_8, 4)
            m = cv2.resize(m, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)[..., None]
            img[part] += m * (WHITE * tone - img[part])
