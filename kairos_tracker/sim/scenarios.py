"""試験条件。追尾側には launch_az や打ち上げ時刻などの真値を渡さない。"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class Cloud:
    """方位・仰角で置いた雲。density=1 でほぼ完全に隠す。"""

    az: float
    el: float
    width: float
    height: float
    density: float = 1.0


@dataclass(frozen=True)
class Scenario:
    name: str
    note: str
    launch_az: float = 180.0
    time_scale: float = 1.0
    range_scale: float = 1.0
    liftoff: float = 6.0
    end: float = 141.0
    clouds: tuple[Cloud, ...] = ()
    abort_t: float | None = None
    birds: bool = False
    flame_gain: float = 1.0
    offset: tuple[float, float] = (0.15, -0.10)
    vibration: float = 0.003
    latency: float = 0.12
    wide_misalign: tuple[float, float] = (0.10, 0.08)
    seed: int = 1


SCENARIOS: dict[str, Scenario] = {
    s.name: s
    for s in (
        Scenario("clear", "快晴。軌道は想定どおり"),
        Scenario("off_nominal", "想定より東寄りに速く飛ぶ", launch_az=155.0, time_scale=1.07, range_scale=1.15, seed=2),
        Scenario("west", "想定より西寄り。真上近くを通る", launch_az=192.0, time_scale=0.95, seed=3),
        Scenario("clouds", "雲に2回隠れる", launch_az=170.0, seed=4,
                 clouds=(Cloud(50.5, 17.0, 9.0, 3.5), Cloud(68.0, 53.0, 16.0, 7.0))),
        Scenario("abort", "3号機と同じ68.8秒で飛行中断", launch_az=175.0, abort_t=68.8, end=95.0, seed=5),
        Scenario("birds", "待機中に鳥が横切る", launch_az=185.0, liftoff=14.0, birds=True, seed=6),
        Scenario("windy", "風で揺れ、映像の遅延も大きい", vibration=0.03, latency=0.25, seed=7),
        Scenario("dim", "炎が想定の1/4の明るさ", flame_gain=0.25, seed=8),
    )
}


def random_scenario(seed: int) -> Scenario:
    """調整に使っていない条件での確認用。同じ seed なら同じ条件になる。"""
    from ..trajectory import Trajectory

    r = np.random.default_rng(10_000 + seed)
    traj = dict(launch_az=float(r.uniform(145, 195)), time_scale=float(r.uniform(0.92, 1.08)),
                range_scale=float(r.uniform(0.75, 1.25)))
    clouds = []
    for t in r.uniform(15, 110, r.integers(0, 4)):
        az, el = Trajectory(**traj).azel(t)
        clouds.append(Cloud(float(az), float(el), float(r.uniform(4, 14)), float(r.uniform(2, 7)),
                            float(r.uniform(0.3, 1.0))))
    return Scenario(
        name=f"random{seed}", note=f"ランダム条件（雲{len(clouds)}個）", **traj,
        liftoff=float(r.uniform(3, 12)), clouds=tuple(clouds), birds=bool(r.random() < 0.3),
        flame_gain=float(r.uniform(0.4, 1.5)),
        offset=(float(r.normal(0, 0.15)), float(r.normal(0, 0.15))),
        vibration=float(r.uniform(0, 0.02)), latency=float(r.uniform(0.08, 0.22)),
        wide_misalign=(float(r.normal(0, 0.15)), float(r.normal(0, 0.15))), seed=seed,
    )
