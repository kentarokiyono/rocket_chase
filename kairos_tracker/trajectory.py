"""ロケットの想定軌道。

公式の飛行経路は未公表のため、報道値（3号機: 68.8秒で高度約29km、2号機: 約141秒で
1段分離、187秒で高度110.7km）に高度を合わせた推定モデル。水平距離は仮定値。
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property

import numpy as np

from .config import Site
from .geometry import to_azel

SEPARATION_T = 141.0

# 打ち上げからの秒, 高度m, 水平距離m
_KNOTS = np.array(
    [
        [0.0, 0.0, 0.0],
        [10.0, 600.0, 5.0],
        [25.0, 3_700.0, 350.0],
        [45.0, 12_300.0, 3_200.0],
        [68.8, 29_000.0, 12_500.0],
        [100.0, 54_000.0, 38_000.0],
        [141.0, 82_000.0, 95_000.0],
        [187.0, 110_700.0, 185_000.0],
    ]
)


def _spline(x: np.ndarray, y: np.ndarray, q: np.ndarray) -> np.ndarray:
    """始点で速度0、終点で自然境界の3次スプライン。"""
    n = len(x)
    h = np.diff(x)
    a = np.zeros((n, n))
    b = np.zeros(n)
    a[0, 0], a[0, 1], b[0] = 2 * h[0], h[0], 6 * (y[1] - y[0]) / h[0]
    for i in range(1, n - 1):
        a[i, i - 1 : i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
    a[-1, -1] = 1
    m = np.linalg.solve(a, b)
    i = np.clip(np.searchsorted(x, q, side="right") - 1, 0, n - 2)
    s, r = q - x[i], x[i + 1] - q
    return (
        (m[i] * r**3 + m[i + 1] * s**3) / (6 * h[i])
        + (y[i] / h[i] - m[i] * h[i] / 6) * r
        + (y[i + 1] / h[i] - m[i + 1] * h[i] / 6) * s
    )


@dataclass(frozen=True)
class Trajectory:
    """launch_az は飛行方位。time_scale>1 で速く、range_scale>1 で遠くへ飛ぶ。"""

    site: Site = Site()
    launch_az: float = 180.0
    time_scale: float = 1.0
    range_scale: float = 1.0

    @cached_property
    def _table(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        t = np.arange(0.0, _KNOTS[-1, 0] + 0.05, 0.1)
        up = np.maximum(_spline(_KNOTS[:, 0], _KNOTS[:, 1], t), 0.0)
        down = np.maximum(_spline(_KNOTS[:, 0], _KNOTS[:, 2], t), 0.0)
        return t, up, down

    def position(self, t) -> np.ndarray:
        """カメラを原点とする位置 (東, 北, 上)。t は打ち上げからの秒。"""
        table_t, up, down = self._table
        s = np.clip(np.asarray(t, float) * self.time_scale, 0.0, table_t[-1])
        d = np.interp(s, table_t, down) * self.range_scale
        h = np.interp(s, table_t, up)
        pad, la = np.radians(self.site.pad_az), np.radians(self.launch_az)
        e = self.site.pad_range * np.sin(pad) + d * np.sin(la)
        n = self.site.pad_range * np.cos(pad) + d * np.cos(la)
        # 地球の丸みによる見かけの沈み込み
        drop = (e**2 + n**2) / (2 * 6_371_000.0)
        return np.stack([e, n, h + self.site.pad_height - self.site.camera_height - drop], axis=-1)

    def azel(self, t):
        return to_azel(self.position(t))
