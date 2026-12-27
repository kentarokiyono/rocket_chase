"""模擬映像を使った閉ループ試験。1〜2分かかる。"""
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace

import cv2
import pytest

from kairos_tracker.sim.run import simulate
from kairos_tracker.sim.scenarios import SCENARIOS, Cloud
from kairos_tracker.tracker import State

CASES = {
    "launch": (SCENARIOS["clear"], 40.0),
    "cloud": (replace(SCENARIOS["clear"], name="cloud", launch_az=170.0, clouds=(Cloud(50.5, 17.0, 9.0, 3.5),)), 45.0),
    "windy": (SCENARIOS["windy"], 35.0),
    # 打ち上げなし。鳥だけで動き出さないこと
    "no_launch": (replace(SCENARIOS["birds"], name="no_launch", liftoff=100.0), 20.0),
}


def _run(item):
    cv2.setNumThreads(1)
    return simulate(item[0], duration=item[1])


@pytest.fixture(scope="module")
def results():
    with ProcessPoolExecutor() as ex:
        return dict(zip(CASES, ex.map(_run, CASES.values())))


@pytest.mark.parametrize("name", ["launch", "cloud", "windy"])
def test_keeps_target_in_frame(results, name):
    r = results[name]
    assert not r.false_start
    assert r.acquired_after < 1.5
    assert r.in_tele > 0.99 and r.in_crop > 0.98
    assert r.p95_error < 0.75


def test_coasts_and_recovers_from_cloud(results):
    states = [s for _, s in results["cloud"].events]
    assert State.COAST.value in states
    assert results["cloud"].final_state == State.TRACK.value


def test_birds_do_not_trigger(results):
    assert results["no_launch"].final_state == State.STANDBY.value


def _manual_session():
    cv2.setNumThreads(1)
    log = {}

    def step(t, tr, g):
        if abs(t - 20.0) < 1e-6:
            tr.manual(1.0, 0.0)
        elif abs(t - 21.0) < 1e-6:
            tr.resume()
        elif abs(t - 30.0) < 1e-6:
            log["auto"] = tr.state
            tr.stop()
        elif abs(t - 31.0) < 1e-6:
            log["rate"] = g.rate.copy()

    simulate(SCENARIOS["clear"], duration=32.0, on_step=step)
    return log


def test_manual_then_resume_then_stop():
    log = _manual_session()
    assert log["auto"] is State.TRACK
    assert abs(log["rate"]).max() == 0.0
