"""模擬映像。明るさや噴煙の形は仮定で、実写で調整する前提。"""
from __future__ import annotations

import cv2
import numpy as np

from ..config import Camera, Site
from ..geometry import project, unit, unproject
from ..trajectory import Trajectory
from .scenarios import Scenario

ROCKET_LENGTH = 18.0
SKY, PLUME, TERRAIN = 118.0, 205.0, 52.0


class Scene:
    def __init__(self, sc: Scenario, site: Site = Site()):
        self.sc, self.site = sc, site
        self.traj = Trajectory(site, sc.launch_az, sc.time_scale, sc.range_scale)
        self.rng = np.random.default_rng(sc.seed)
        self._noise: dict[tuple[int, int], np.ndarray] = {}
        self.wind = np.array([9.0, -4.0, 0.0])
        self.smooth = False  # 表示用。噴煙の輪郭をなめらかに描く

    # --- 真値 ---
    def flight_time(self, t: float) -> float:
        return t - self.sc.liftoff

    def burning(self, t: float) -> bool:
        ft = self.flight_time(t)
        return 0 <= ft <= self.sc.end and (self.sc.abort_t is None or ft < self.sc.abort_t)

    def rocket(self, t: float) -> np.ndarray:
        return self.traj.position(max(self.flight_time(t), 0.0))

    def transmission(self, az, el) -> np.ndarray:
        """雲の透過率（0〜1）。"""
        depth = np.zeros(np.broadcast(az, el).shape)
        for c in self.sc.clouds:
            u = (np.asarray(az) - c.az) * np.cos(np.radians(c.el)) / (c.width / 2)
            v = (np.asarray(el) - c.el) / (c.height / 2)
            edge = 0.12 * np.sin(7 * u + 3 * v) + 0.08 * np.sin(13 * v - 5 * u)
            r = np.sqrt(u * u + v * v) + edge
            depth = depth + 6.0 * c.density * np.clip((1.15 - r) / 0.3, 0, 1)
        return np.exp(-depth)

    def visible(self, t: float) -> bool:
        """稜線より上で、雲に隠れず、燃焼中か。"""
        if not self.burning(t):
            return False
        az, el = self.traj.azel(self.flight_time(t))
        return bool(el > self.site.ridge_el and self.transmission(az, el) > 0.3)

    # --- 描画 ---
    def _add_noise(self, img: np.ndarray) -> np.ndarray:
        h, w = img.shape
        n = self._noise.get((h, w))
        if n is None:
            n = self._noise[(h, w)] = self.rng.normal(0, 2.2, (h + 64, w + 64)).astype(np.float32)
        y, x = self.rng.integers(0, 64, 2)
        return cv2.add(img, n[y : y + h, x : x + w], dtype=cv2.CV_8U)

    def _ridge(self, az):
        d = np.asarray(az) - self.site.pad_az
        return self.site.ridge_el + 0.05 * np.sin(1.7 * d) + 0.03 * np.sin(4.1 * d + 1) - 0.05 * np.sin(1.0)

    def render(self, cam: Camera, az: float, el: float, t: float) -> np.ndarray:
        h, w = cam.height, cam.width
        ys = np.linspace(0, h - 1, 28)
        xs = np.linspace(0, w - 1, 48)
        grid = np.stack(np.meshgrid(xs, ys), -1)
        gaz, gel = unproject(cam, az, el, grid)
        img = cv2.resize((SKY - 0.45 * np.clip(gel, 0, 90)).astype(np.float32), (w, h))
        ft = self.flight_time(t)
        if ft > 0:
            self._plume(img, cam, az, el, ft)
            self._body(img, cam, az, el, t)
        if self.sc.clouds:
            tr = cv2.resize(self.transmission(gaz, gel).astype(np.float32), (w, h))
            img = img * tr + 178.0 * (1 - tr)
        if self.sc.birds:
            self._birds(img, cam, az, el, t)
        self._terrain(img, cam, az, el)
        return self._add_noise(img)

    def _plume(self, img, cam, az, el, ft) -> None:
        stop = ft if self.sc.abort_t is None else min(ft, self.sc.abort_t)
        stop = min(stop, self.sc.end)
        born = np.concatenate([np.arange(0.5, stop, 0.4), [max(stop - 0.02, 0.5)]])
        age = np.maximum(ft - born, 0.0)
        pos = self.traj.position(born)
        pos = pos + self.wind * (age[:, None] * np.clip(age[:, None] / 10, 0, 1))
        alt = pos[:, 2]
        # 高空ほど広がって薄くなる
        width = 5.0 + 9.0 * age**0.75 * (1 + alt / 20_000)
        opacity = np.exp(-age / 70.0) * np.exp(-np.maximum(alt - 15_000, 0) / 22_000)
        px = project(cam, az, el, pos)
        dist = np.linalg.norm(pos, axis=1)
        wpx = np.degrees(width / dist) / cam.deg_per_px
        mask = np.zeros(img.shape, np.uint8)
        lim = 4 * cam.width
        if self.smooth:
            self._smooth_plume(mask, px, wpx, opacity, lim)
        for i in range(0 if self.smooth else len(born) - 1):
            a, b = px[i], px[i + 1]
            if not (np.all(np.isfinite([a, b])) and np.abs([a, b]).max() < lim):
                continue
            cv2.line(mask, tuple(np.round(a * 8).astype(int).tolist()), tuple(np.round(b * 8).astype(int).tolist()),
                     int(235 * opacity[i + 1]), max(1, int(round(wpx[i + 1]))), cv2.LINE_AA, 3)
        if mask.any():
            # 噴煙のある範囲だけを計算
            x, y, w, h = cv2.boundingRect(mask)
            x0, y0 = max(x - 5, 0), max(y - 5, 0)
            part = np.s_[y0 : y + h + 5, x0 : x + w + 5]
            m = cv2.GaussianBlur(mask[part], (0, 0), 1.2).astype(np.float32) / 255
            img[part] += (PLUME - img[part]) * m

    @staticmethod
    def _smooth_plume(mask, px, wpx, opacity, lim) -> None:
        if len(px) < 2:
            return
        d = np.gradient(px, axis=0)
        n = np.stack([-d[:, 1], d[:, 0]], 1) / np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]
        left, right = px + n * wpx[:, None] / 2, px - n * wpx[:, None] / 2
        for i in range(len(px) - 1):
            q = np.array([left[i], left[i + 1], right[i + 1], right[i]])
            if np.isfinite(q).all() and np.abs(q).max() < lim:
                cv2.fillPoly(mask, [np.round(q * 8).astype(np.int32)], int(235 * opacity[i + 1]), cv2.LINE_8, 3)

    @staticmethod
    def _spot(img, x, y, sigma, amp) -> None:
        r = int(np.ceil(4 * sigma)) + 1
        x0, x1 = max(0, int(x) - r), min(img.shape[1], int(x) + r + 2)
        y0, y1 = max(0, int(y) - r), min(img.shape[0], int(y) + r + 2)
        if x0 >= x1 or y0 >= y1:
            return
        yy, xx = np.ogrid[y0:y1, x0:x1]
        img[y0:y1, x0:x1] += amp * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sigma**2))

    def _body(self, img, cam, az, el, t) -> None:
        ft = self.flight_time(t)
        if self.sc.abort_t is not None and ft >= self.sc.abort_t:
            # 爆発の閃光と、ゆっくり広がる煙
            age = ft - self.sc.abort_t
            p = self.traj.position(self.sc.abort_t) + self.wind * age
            x, y = project(cam, az, el, p)
            if np.isfinite(x):
                size = np.degrees((60 + 90 * age**0.6) / np.linalg.norm(p)) / cam.deg_per_px
                self._spot(img, x, y, max(1.0, size / 2), 110 * np.exp(-age / 14) + 400 * np.exp(-age / 0.3))
            return
        if ft > self.sc.end:
            return
        p = self.traj.position(ft)
        ahead = self.traj.position(ft + 0.1) - p
        d = ahead / max(np.linalg.norm(ahead), 1e-6)
        a, b = project(cam, az, el, np.stack([p, p + d * ROCKET_LENGTH]))
        rng = float(np.linalg.norm(p))
        if not np.isfinite(a).all() or np.abs(a).max() > 4 * cam.width:
            return
        if np.isfinite(b).all() and np.hypot(*(b - a)) > 1.5:
            cv2.line(img, tuple(np.round(a * 16).astype(int).tolist()), tuple(np.round(b * 16).astype(int).tolist()),
                     225.0, 1, cv2.LINE_AA, 4)
        # 炎: 受光量は距離の2乗に反比例。小さい点ほど画素あたりは画素の大きさに依存
        size = np.degrees(12.0 / rng) / cam.deg_per_px
        sigma = float(np.hypot(1.1, size / 2))
        flux = 9000.0 * self.sc.flame_gain * (14_000.0 / rng) ** 2
        flicker = 1 + 0.12 * np.sin(37 * t) + 0.08 * np.sin(91 * t)
        self._spot(img, a[0], a[1], sigma, flux * flicker / (2 * np.pi * sigma**2))

    def _birds(self, img, cam, az, el, t) -> None:
        for k, (t_in, h0, vaz, vel) in enumerate(((3.0, 1.6, 0.9, 0.10), (6.0, 2.0, -0.7, 0.25), (9.0, 1.0, 0.5, 0.0))):
            s = t - t_in
            if 0 < s < 9:
                x, y = project(cam, az, el, unit(self.site.pad_az - np.sign(vaz) * 3 + vaz * s,
                                                h0 + vel * s + 0.05 * np.sin(9 * s + k)))
                if np.isfinite(x):
                    self._spot(img, x, y, max(1.0, 0.03 / cam.deg_per_px), 85.0)

    def _terrain(self, img, cam, az, el) -> None:
        if el - 0.8 * cam.hfov > 1.0:
            return
        a = np.linspace(az - 0.75 * cam.hfov, az + 0.75 * cam.hfov, 120)
        p = project(cam, az, el, unit(a, self._ridge(a)))
        p = p[np.isfinite(p).all(axis=1)]
        if len(p) < 2:
            return
        low = 3 * cam.height
        poly = np.vstack([p, [[p[-1, 0], low], [p[0, 0], low]]])
        cv2.fillPoly(img, [np.round(poly * 8).astype(np.int32)], TERRAIN, cv2.LINE_AA, 3)
