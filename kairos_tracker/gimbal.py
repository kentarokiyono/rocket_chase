"""雲台のインターフェースと、方位・仰角からの変換。"""
from __future__ import annotations

from typing import Protocol

import numpy as np

from .config import GimbalLimits
from .geometry import wrap180


class Gimbal(Protocol):
    """実機（ESP32）とシミュレーターが同じ形で実装する。"""

    def set_rate(self, pan_rate: float, tilt_rate: float) -> None: ...

    def position(self) -> tuple[float, float]:
        """(pan, tilt) の報告値。"""


def safe_rate(pos: float, rate: float, lo: float, hi: float, limits: GimbalLimits) -> float:
    """可動端の手前で止まれる速度に制限する。"""
    room = max(hi - pos, 0.0) if rate > 0 else max(pos - lo, 0.0)
    # 端では余裕を見て最大加速度の半分で減速
    cap = min(limits.max_rate, float(np.sqrt(limits.max_accel * room)))
    return float(np.clip(rate, -cap, cap))


def az_to_pan(az: float, pan_zero_az: float) -> float:
    return float(wrap180(az - pan_zero_az))


def pan_to_az(pan: float, pan_zero_az: float) -> float:
    return float((pan + pan_zero_az) % 360.0)
