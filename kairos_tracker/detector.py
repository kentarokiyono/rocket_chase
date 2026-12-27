"""光点（エンジンの炎）の検出。実写の BGR でもグレースケールでも使える。"""
from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass(frozen=True)
class Detection:
    x: float
    y: float
    strength: float


def to_gray(img: np.ndarray) -> np.ndarray:
    return img if img.ndim == 2 else cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def _refine(resp: np.ndarray, px: int, py: int, x0: int, y0: int) -> Detection:
    """ピーク周辺の重心で1画素未満の位置を求める。"""
    val, r = float(resp[py, px]), 4
    ya, yb = max(0, py - r), min(resp.shape[0], py + r + 1)
    xa, xb = max(0, px - r), min(resp.shape[1], px + r + 1)
    w = np.maximum(resp[ya:yb, xa:xb] - 0.5 * val, 0.0)
    ys, xs = np.mgrid[ya:yb, xa:xb]
    s = w.sum()
    return Detection(float((w * xs).sum() / s) + x0, float((w * ys).sum() / s) + y0, val)


def _is_spot(resp: np.ndarray, py: np.ndarray, px: np.ndarray, max_ratio: float) -> np.ndarray:
    """雲の縁や噴煙のような線状の明部を除く。曲率の縦横比で判定する。"""
    h, w = resp.shape
    d = 2
    y, x = np.clip(py, d, h - 1 - d), np.clip(px, d, w - 1 - d)
    c = resp[y, x]
    xx = resp[y, x + d] + resp[y, x - d] - 2 * c
    yy = resp[y + d, x] + resp[y - d, x] - 2 * c
    xy = (resp[y + d, x + d] + resp[y - d, x - d] - resp[y + d, x - d] - resp[y - d, x + d]) / 4
    det = xx * yy - xy**2
    return (det > 0) & ((xx + yy) ** 2 * max_ratio < (max_ratio + 1) ** 2 * det)


def _noise(resp: np.ndarray) -> float:
    s = resp[::4, ::4]
    return float(1.4826 * np.median(np.abs(s - np.median(s)))) + 0.3


class SpotDetector:
    """予測位置の周辺で、周囲より明るい小さな点を探す。"""

    def __init__(self, min_contrast: float = 12.0, snr: float = 7.0, max_elongation: float = 6.0):
        self.max_elongation = max_elongation
        self.min_contrast = min_contrast
        self.snr = snr

    def detect(self, img: np.ndarray, center, radius: float) -> Detection | None:
        """予測に近く明るい候補を1つ返す。"""
        found = self.candidates(img, center, radius, 1)
        return found[0] if found else None

    def candidates(self, img: np.ndarray, center, radius: float, limit: int) -> list[Detection]:
        """有望な順に最大 limit 個の候補を返す。"""
        gray = to_gray(img)
        h, w = gray.shape
        cx, cy = float(center[0]), float(center[1])
        if not (np.isfinite(cx) and np.isfinite(cy)):
            return []
        pad = 16
        x0, x1 = int(max(0, cx - radius - pad)), int(min(w, cx + radius + pad + 1))
        y0, y1 = int(max(0, cy - radius - pad)), int(min(h, cy + radius + pad + 1))
        if x1 - x0 < 24 or y1 - y0 < 24:
            return []
        roi = gray[y0:y1, x0:x1].astype(np.float32)
        resp = cv2.GaussianBlur(roi, (0, 0), 1.0) - cv2.GaussianBlur(roi, (0, 0), 5.0)
        floor = max(self.min_contrast, self.snr * _noise(resp))
        ys, xs = np.ogrid[y0:y1, x0:x1]
        d2 = (xs - cx) ** 2 + (ys - cy) ** 2
        # 予測に近い候補を優先し、範囲外は無視
        weight = np.where(d2 <= radius**2, np.exp(-0.5 * d2 / (0.6 * radius) ** 2), 0.0)
        peak = (resp >= floor) & (weight > 0) & (resp >= cv2.dilate(resp, np.ones((9, 9), np.uint8)))
        py, px = np.nonzero(peak)
        keep = _is_spot(resp, py, px, self.max_elongation)
        py, px = py[keep], px[keep]
        order = np.argsort(-(resp * weight)[py, px])[:limit]
        return [_refine(resp, int(px[i]), int(py[i]), x0, y0) for i in order]


class LaunchDetector:
    """雲台が止まっている待機中に、背景との差分で新しい光点を探す。"""

    def __init__(self, min_change: float = 25.0, learn_rate: float = 0.02):
        self.min_change = min_change
        self.learn_rate = learn_rate
        self.background: np.ndarray | None = None
        self.frames = 0

    def reset(self) -> None:
        self.background = None
        self.frames = 0

    def detect(self, img: np.ndarray, limit: int = 8) -> list[Detection]:
        blur = cv2.GaussianBlur(to_gray(img).astype(np.float32), (0, 0), 1.2)
        if self.background is None or self.background.shape != blur.shape:
            self.background, self.frames = blur, 1
            return []
        diff = blur - self.background
        self.frames += 1
        # 変化した画素は背景に取り込まない
        rate = np.where(np.abs(diff) < self.min_change, self.learn_rate, 0.0).astype(np.float32)
        self.background += rate * diff
        if self.frames < 15:
            return []
        hit = diff >= self.min_change
        if not hit.any():
            return []
        n, labels, stats, _ = cv2.connectedComponentsWithStats(hit.astype(np.uint8), connectivity=8)
        out = []
        for i in range(1, n):
            x, y, w, h, _ = stats[i]
            part = np.where(labels[y : y + h, x : x + w] == i, diff[y : y + h, x : x + w], 0.0)
            # 噴煙ではなく先端を取るため、明るい部分のうち最も高い位置を選ぶ
            ys, xs = np.nonzero(part >= 0.6 * part.max())
            sel = ys <= ys.min() + 6
            out.append(Detection(float(xs[sel].mean()) + x, float(ys[sel].mean()) + y, float(part.max())))
        return sorted(out, key=lambda d: -d.strength)[:limit]
