"""方位角・仰角のカルマンフィルタ。

状態は各軸 [角度, 角速度, 加速度の補正]。想定軌道の角加速度を入力に使うため、
雲で隠れている間も軌道の曲がりを予測できる。
"""
from __future__ import annotations

import copy

import numpy as np

from .geometry import wrap180
from .trajectory import Trajectory


class AxisFilter:
    def __init__(self, angle: float, rate: float, sigma: float, rate_sigma: float, jerk: float = 0.12,
                 bias_tau: float = 4.0):
        self.x = np.array([angle, rate, 0.0])
        self.p = np.diag([sigma**2, rate_sigma**2, 0.05**2])
        self.jerk = jerk
        self.bias_tau = bias_tau

    def predict(self, dt: float, accel: float) -> None:
        if dt <= 0:
            return
        k = np.exp(-dt / self.bias_tau)
        f = np.array([[1, dt, dt * dt / 2], [0, 1, dt], [0, 0, k]])
        g = np.array([dt**3 / 6, dt**2 / 2, dt])
        self.x = f @ self.x + np.array([dt * dt / 2, dt, 0.0]) * accel
        self.p = f @ self.p @ f.T + np.outer(g, g) * self.jerk**2 / dt

    def update(self, innovation: float, sigma: float) -> None:
        s = self.p[0, 0] + sigma**2
        k = self.p[:, 0] / s
        self.x = self.x + k * innovation
        self.x[2] = np.clip(self.x[2], -0.12, 0.12)
        a = np.eye(3)
        a[:, 0] -= k
        self.p = a @ self.p @ a.T + np.outer(k, k) * sigma**2


class TargetEstimator:
    def __init__(self, nominal: Trajectory):
        self.nominal = nominal
        self.az: AxisFilter | None = None
        self.el: AxisFilter | None = None
        self.t = 0.0
        self.t0 = 0.0

    @property
    def ready(self) -> bool:
        return self.az is not None

    def start(self, t: float, az: float, el: float, az_rate: float, el_rate: float) -> None:
        """発見時の仰角から打ち上げ時刻を逆算して開始する。"""
        s = np.arange(0.0, 60.0, 0.05)
        nominal_el = self.nominal.azel(s)[1]
        self.t0 = t - float(s[np.argmax(nominal_el >= el)]) if el <= nominal_el.max() else t
        self.t = t
        self.az = AxisFilter(az, az_rate, 0.05, 0.3)
        self.el = AxisFilter(el, el_rate, 0.05, 0.3)

    def _nominal_accel(self, t: float) -> tuple[float, float]:
        h = 0.5
        s = max(t - self.t0, h)
        az, el = self.nominal.azel(np.array([s - h, s, s + h]))
        az = np.unwrap(az, period=360.0)
        return tuple(float((a[0] - 2 * a[1] + a[2]) / h**2) for a in (az, el))

    def advance(self, t: float) -> None:
        while t - self.t > 1e-9:
            dt = min(t - self.t, 0.1)
            aa, ea = self._nominal_accel(self.t + dt / 2)
            self.az.predict(dt, aa)
            self.el.predict(dt, ea)
            self.t += dt

    def nominal_rate(self, t: float) -> tuple[float, float]:
        s = max(t - self.t0, 0.5)
        az, el = self.nominal.azel(np.array([s - 0.5, s + 0.5]))
        return float(wrap180(az[1] - az[0])), float(el[1] - el[0])

    def copy(self) -> "TargetEstimator":
        c = copy.copy(self)
        c.az, c.el = copy.deepcopy(self.az), copy.deepcopy(self.el)
        return c

    def at(self, t: float) -> tuple[float, float, float, float]:
        """時刻 t の (方位, 仰角, 方位の角速度, 仰角の角速度)。状態は変えない。"""
        c = self.copy()
        c.advance(t)
        return c.az.x[0] % 360.0, c.el.x[0], c.az.x[1], c.el.x[1]

    def update(self, az: float, el: float, sigma: float) -> None:
        cos_el = max(np.cos(np.radians(el)), 0.05)
        self.az.update(float(wrap180(az - self.az.x[0])), sigma / cos_el)
        self.el.update(el - self.el.x[0], sigma)

    def sigma(self) -> float:
        """見かけの角度での予測の不確かさ（1σ、度）。"""
        cos_el = np.cos(np.radians(self.el.x[0]))
        return float(np.hypot(np.sqrt(self.az.p[0, 0]) * cos_el, np.sqrt(self.el.p[0, 0])))
