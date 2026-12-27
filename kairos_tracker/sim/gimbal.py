"""ステッピングモーター雲台のモデル。"""
from __future__ import annotations

import numpy as np

from ..config import GimbalLimits


class SimGimbal:
    """加減速の上限、マイクロステップ、ベルトのガタ、原点のずれを再現する。

    原点合わせは一度だけなので、報告値と実際の向きには一定のずれが残る。
    """

    def __init__(self, limits: GimbalLimits, pan=0.0, tilt=0.0, step=0.0125, backlash=0.04,
                 offset=(0.0, 0.0), vibration=0.0, rng=None):
        self.limits = limits
        self.motor = np.array([pan, tilt], float)
        self.output = self.motor.copy()
        self.rate = np.zeros(2)
        self.target = np.zeros(2)
        self.step, self.backlash = step, backlash
        self.offset = np.array(offset, float)
        self.vibration = vibration
        self.rng = rng or np.random.default_rng(0)

    def set_rate(self, pan_rate: float, tilt_rate: float) -> None:
        m = self.limits.max_rate
        self.target = np.clip([pan_rate, tilt_rate], -m, m)

    def advance(self, dt: float) -> None:
        dv = self.limits.max_accel * dt
        self.rate += np.clip(self.target - self.rate, -dv, dv)
        self.motor += self.rate * dt
        lo = np.array([self.limits.pan_min, self.limits.tilt_min])
        hi = np.array([self.limits.pan_max, self.limits.tilt_max])
        hit = (self.motor < lo) | (self.motor > hi)
        self.motor = np.clip(self.motor, lo, hi)
        self.rate[hit] = 0.0
        q = np.round(self.motor / self.step) * self.step
        half = self.backlash / 2
        self.output = np.clip(self.output, q - half, q + half)

    def position(self) -> tuple[float, float]:
        q = np.round(self.motor / self.step) * self.step
        return float(q[0]), float(q[1])

    def true_position(self) -> tuple[float, float]:
        """実際のカメラの向き（シミュレーター専用）。"""
        p = self.output + self.offset + self.rng.normal(0.0, self.vibration, 2)
        return float(p[0]), float(p[1])
