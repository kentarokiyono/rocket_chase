"""方位角・仰角と画像座標の変換。座標系は東・北・上。"""
from __future__ import annotations

import numpy as np

from .config import Camera


def wrap180(a):
    return (np.asarray(a) + 180.0) % 360.0 - 180.0


def unit(az, el) -> np.ndarray:
    a, e = np.radians(az), np.radians(el)
    return np.stack([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)], axis=-1)


def to_azel(v) -> tuple[np.ndarray, np.ndarray]:
    v = np.asarray(v, float)
    az = np.degrees(np.arctan2(v[..., 0], v[..., 1])) % 360.0
    el = np.degrees(np.arctan2(v[..., 2], np.hypot(v[..., 0], v[..., 1])))
    return az, el


def separation(az1, el1, az2, el2) -> float:
    """2方向のなす角（度）。"""
    a, b = unit(az1, el1), unit(az2, el2)
    return float(np.degrees(np.arctan2(np.linalg.norm(np.cross(a, b)), np.dot(a, b))))


def camera_axes(az: float, el: float) -> np.ndarray:
    """行が 右・下・前 の回転行列。"""
    a, e = np.radians(az), np.radians(el)
    right = [np.cos(a), -np.sin(a), 0.0]
    down = [np.sin(a) * np.sin(e), np.cos(a) * np.sin(e), -np.cos(e)]
    fwd = [np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)]
    return np.array([right, down, fwd])


def focal_px(cam: Camera) -> float:
    return cam.width / 2 / np.tan(np.radians(cam.hfov) / 2)


def project(cam: Camera, cam_az: float, cam_el: float, v) -> np.ndarray:
    """方向ベクトル(...,3)を画素(...,2)へ。後方の点は NaN。"""
    p = np.asarray(v, float) @ camera_axes(cam_az, cam_el).T
    z = np.where(p[..., 2] > 1e-6 * np.linalg.norm(p, axis=-1), p[..., 2], np.nan)
    f = focal_px(cam)
    return np.stack(
        [f * p[..., 0] / z + (cam.width - 1) / 2, f * p[..., 1] / z + (cam.height - 1) / 2], axis=-1
    )


def unproject(cam: Camera, cam_az: float, cam_el: float, px) -> tuple[np.ndarray, np.ndarray]:
    """画素(...,2)を方位角・仰角へ。"""
    px = np.asarray(px, float)
    f = focal_px(cam)
    p = np.stack(
        [
            (px[..., 0] - (cam.width - 1) / 2) / f,
            (px[..., 1] - (cam.height - 1) / 2) / f,
            np.ones(px.shape[:-1]),
        ],
        axis=-1,
    )
    return to_azel(p @ camera_axes(cam_az, cam_el))
