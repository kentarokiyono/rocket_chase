"""複数の候補を同時に追う短い軌跡。動きの違いで本物を見分けるために使う。"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np

from .geometry import separation, wrap180


@dataclass
class Tracklet:
    start: tuple[float, float, float, float]  # (t, az, el, 強さ)
    points: deque = field(default_factory=lambda: deque(maxlen=15))

    def __post_init__(self):
        self.points.append(self.start)

    @property
    def last(self) -> tuple[float, float, float, float]:
        return self.points[-1]

    def fit(self) -> tuple[float, float, float]:
        """(方位の角速度, 仰角の角速度, 直線からのずれ)。"""
        t, a, e, _ = np.array(self.points).T
        t = t - t[-1]
        a = a[-1] + wrap180(a - a[-1])
        ka, ke = np.polyfit(t, a, 1), np.polyfit(t, e, 1)
        c = np.cos(np.radians(e[-1]))
        resid = np.hypot(np.std(a - np.polyval(ka, t)) * c, np.std(e - np.polyval(ke, t)))
        return float(ka[0]), float(ke[0]), float(resid)

    def predict(self, t: float) -> tuple[float, float]:
        t1, az, el, _ = self.last
        if len(self.points) < 4:
            return az, el
        ra, re, _ = self.fit()
        return az + ra * (t - t1), el + re * (t - t1)


class TrackletPool:
    def __init__(self, radius: float, max_gap: float = 0.15):
        self.radius = radius
        self.max_gap = max_gap
        self.tracks: list[Tracklet] = []

    def clear(self) -> None:
        self.tracks = []

    def step(self, t: float, hits: list[tuple[float, float, float]]) -> list[Tracklet]:
        """検出を既存の軌跡につなぎ、この時刻に更新された軌跡を返す。"""
        self.tracks = [k for k in self.tracks if t - k.last[0] <= self.max_gap]
        pairs = []
        for i, k in enumerate(self.tracks):
            az, el = k.predict(t)
            pairs += [(d, i, j) for j, h in enumerate(hits) if (d := separation(az, el, h[0], h[1])) <= self.radius]
        used_track, used_hit, updated = set(), set(), []
        for _, i, j in sorted(pairs):
            if i in used_track or j in used_hit:
                continue
            used_track.add(i)
            used_hit.add(j)
            self.tracks[i].points.append((t, *hits[j]))
            updated.append(self.tracks[i])
        for j, h in enumerate(hits):
            if j not in used_hit:
                self.tracks.append(Tracklet((t, *h)))
        return updated
