"""設定値。角度は度、距離はメートル、時間は秒。"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Site:
    """撮影地点から見た射点。国土地理院の地図から読んだ概略値。"""

    pad_range: float = 13_690.0
    pad_az: float = 48.3
    pad_height: float = 22.0
    camera_height: float = 16.0
    ridge_el: float = 0.29


@dataclass(frozen=True)
class Camera:
    """歪みのないカメラ。width は処理に使う画像の横幅。"""

    hfov: float
    width: int
    height: int

    @property
    def deg_per_px(self) -> float:
        return self.hfov / self.width


@dataclass(frozen=True)
class GimbalLimits:
    pan_min: float = -170.0
    pan_max: float = 170.0
    tilt_min: float = -5.0
    tilt_max: float = 85.0
    max_rate: float = 6.0
    max_accel: float = 15.0


@dataclass(frozen=True)
class TrackerConfig:
    standby_el: float = 1.2
    # 発見: 上昇する光点を confirm_hits 回続けて検出
    confirm_hits: int = 6
    launch_box: float = 0.6
    min_climb: float = 0.2
    min_climb_rate: float = 0.12
    max_climb_rate: float = 1.5
    # 追尾
    kp: float = 3.0
    actuator_lead: float = 0.05
    gate_min: float = 0.15
    gate_max: float = 1.5
    gate_growth: float = 0.15
    wide_gate_min: float = 0.6
    wide_gate_max: float = 12.0
    coast_after: float = 0.25
    hold_after: float = 30.0
    # 望遠で見失ってからこの時間内は、予測付近の光点をそのまま採用
    direct_window: float = 0.5
    # 再捕捉: 予測との角速度の差が match_rate 以内の点を、この回数続けて検出
    match_rate: float = 0.5
    reacquire_hits: int = 8
    reacquire_hits_wide: int = 13
    # 想定軌道での発射方位（真北から時計回り）
    nominal_launch_az: float = 180.0


@dataclass(frozen=True)
class Config:
    site: Site = field(default_factory=Site)
    # 実機は 3840x2160。検出は縮小画像で行う
    tele: Camera = field(default_factory=lambda: Camera(6.37, 960, 540))
    wide: Camera = field(default_factory=lambda: Camera(40.0, 960, 540))
    limits: GimbalLimits = field(default_factory=GimbalLimits)
    tracker: TrackerConfig = field(default_factory=TrackerConfig)
    # 4K のうち配信に使う 1080p の割合
    crop_fraction: float = 0.5
    # 雲台の pan=0 が向く方位
    pan_zero_az: float = 90.0
