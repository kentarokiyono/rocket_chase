import numpy as np
import pytest

from kairos_tracker.config import Camera, Config, GimbalLimits
from kairos_tracker.detector import LaunchDetector, SpotDetector
from kairos_tracker.estimator import TargetEstimator
from kairos_tracker.geometry import project, separation, unit, unproject, wrap180
from kairos_tracker.gimbal import az_to_pan, pan_to_az, safe_rate
from kairos_tracker.sim.gimbal import SimGimbal
from kairos_tracker.tracker import State, Tracker
from kairos_tracker.trajectory import Trajectory

CAM = Camera(6.37, 960, 540)


@pytest.mark.parametrize("az,el", [(48.3, 1.2), (0.0, 30.0), (359.9, 70.0), (180.0, 80.0)])
def test_project_unproject_roundtrip(az, el):
    px = np.array([[10.0, 20.0], [480.0, 270.0], [950.0, 530.0]])
    a, e = unproject(CAM, az, el, px)
    np.testing.assert_allclose(project(CAM, az, el, unit(a, e)), px, atol=1e-6)


def test_image_directions():
    """東寄りは右、高い方は上に写る。"""
    x, y = project(CAM, 10.0, 20.0, unit(11.0, 21.0))
    assert x > CAM.width / 2 and y < CAM.height / 2


def test_point_behind_camera_is_nan():
    assert np.isnan(project(CAM, 0.0, 0.0, unit(180.0, 0.0))).all()


def test_wrap_and_pan():
    assert wrap180(359.0) == pytest.approx(-1.0)
    assert pan_to_az(az_to_pan(359.0, 90.0), 90.0) == pytest.approx(359.0)


@pytest.mark.parametrize("t,alt", [(68.8, 29_000), (141.0, 82_000)])
def test_trajectory_matches_reported_altitude(t, alt):
    p = Trajectory().position(t)
    assert p[2] + (p[0] ** 2 + p[1] ** 2) / (2 * 6_371_000) == pytest.approx(alt, rel=0.01)


def test_trajectory_starts_at_pad_and_climbs():
    tr = Trajectory()
    assert tr.azel(0.0)[0] == pytest.approx(48.3, abs=0.01)
    assert np.all(np.diff(tr.position(np.arange(1, 141, 0.5))[:, 2]) > 0)


def test_spot_detector_subpixel_and_gate():
    yy, xx = np.mgrid[:200, :300]
    img = 100 + 120 * np.exp(-((xx - 150.4) ** 2 + (yy - 80.7) ** 2) / 4.0)
    img = np.clip(img + np.random.default_rng(0).normal(0, 2, img.shape), 0, 255).astype(np.uint8)
    d = SpotDetector().detect(img, (145, 85), 20)
    assert (d.x, d.y) == (pytest.approx(150.4, abs=0.3), pytest.approx(80.7, abs=0.3))
    assert SpotDetector().detect(img, (60, 150), 20) is None


def test_launch_detector_ignores_static_scene():
    rng = np.random.default_rng(0)
    base = np.full((200, 300), 110.0)
    base[150:] = 50
    det = LaunchDetector()
    for _ in range(60):
        assert det.detect(np.clip(base + rng.normal(0, 2, base.shape), 0, 255).astype(np.uint8)) == []


def test_estimator_predicts_through_gap():
    """想定と方位が違う軌道でも、5秒の欠測後に広角の画角内で予測できる。"""
    true = Trajectory(launch_az=165.0)
    est = TargetEstimator(Trajectory())
    az, el = true.azel(np.array([5.0, 5.1]))
    est.start(5.0, az[0], el[0], (az[1] - az[0]) * 10, (el[1] - el[0]) * 10)
    for t in np.arange(5.1, 45.0, 1 / 30):
        est.advance(t)
        est.update(*true.azel(t), 0.02)
    a, e, _, _ = est.at(50.0)
    assert separation(a, e, *true.azel(50.0)) < 1.0


def test_estimator_copy_is_independent():
    est = TargetEstimator(Trajectory())
    est.start(5.0, 48.0, 1.0, 0.0, 0.5)
    c = est.copy()
    est.advance(6.0)
    est.update(49.0, 2.0, 0.02)
    assert c.t == 5.0 and c.el.x[0] == 1.0


def test_safe_rate_stops_at_limits():
    lim = GimbalLimits()
    g = SimGimbal(lim, pan=150.0, tilt=80.0)
    for _ in range(2000):
        p, t = g.position()
        g.set_rate(safe_rate(p, 6.0, lim.pan_min, lim.pan_max, lim), safe_rate(t, 6.0, lim.tilt_min, lim.tilt_max, lim))
        g.advance(1 / 120)
        assert np.all(np.abs(g.rate) <= lim.max_rate + 1e-9)
    assert g.position()[0] <= lim.pan_max + 0.02 and g.position()[1] <= lim.tilt_max + 0.02
    assert g.position()[0] > lim.pan_max - 0.5


def test_stop_overrides_everything():
    tr = Tracker(Config())
    tr.arm()
    tr.stop()
    tr.arm()
    tr.manual(2.0, 2.0)
    assert tr.state is State.STOP
    assert tr.command(1.0, 0.0, 10.0) == (0.0, 0.0)
    tr.reset_stop()
    assert tr.state is State.IDLE


def test_manual_rates_pass_through():
    tr = Tracker(Config())
    tr.manual(1.5, -0.5)
    assert tr.command(0.0, 0.0, 10.0) == (1.5, -0.5)
