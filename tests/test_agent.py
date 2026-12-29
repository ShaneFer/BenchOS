import threading
import time

import hardware as hw
import pytest

from agent import Client


def test_no_plaintext_remote():
    with pytest.raises(ValueError):
        Client("http://example.org")
    Client("http://127.0.0.1:8080")
    Client("https://workshop.example")


@pytest.mark.parametrize(
    "code,health,expected",
    [
        (0, True, "PASS"),
        (0, False, "FAIL"),
        (0, None, "INCONCLUSIVE"),
        (2, True, "INCONCLUSIVE"),
        (8, True, "FAIL"),
        (64, True, "INCONCLUSIVE"),
    ],
)
def test_drive_status(code, health, expected):
    data = {"smart_status": {"passed": health}, "serial_number": "private"}
    fields, status = hw.interpret_drive(data, code)
    assert status == expected and "private" not in str(fields)


def test_unknown_history_is_never_a_pass():
    assert hw.interpret_drive({}, 0, True)[1] == "INCONCLUSIVE"


def test_reject_unknown_command():
    with pytest.raises(ValueError):
        hw.run("OTHER", 10, threading.Event(), [])


def test_device_errors(monkeypatch):
    monkeypatch.setattr(
        hw,
        "powershell",
        lambda command: [{"Name": "Adapter", "ConfigManagerErrorCode": 28}],
    )
    assert hw.devices()["outcome"] == "FAIL"


def test_cancelled_workload():
    stop = threading.Event()
    stop.set()
    assert hw.cycle(time.monotonic() + 1, stop) == 0


def test_guard(monkeypatch):
    monkeypatch.setattr(hw, "approve", lambda *a: None)
    monkeypatch.setattr(hw, "sensors", lambda: {"CPU °C": 90})
    with pytest.raises(hw.Unsupported):
        hw.monitor("CPU", 10, threading.Event(), [])


def test_nvme_media_errors_require_review():
    assert (
        hw.interpret_drive(
            {
                "smart_status": {"passed": True},
                "nvme_smart_health_information_log": {"media_errors": 1},
            },
            0,
        )[1]
        == "INCONCLUSIVE"
    )


def test_internal_http_origin_is_simulator_only():
    with pytest.raises(ValueError):
        Client("http://web:8080")
    Client("http://web:8080", simulator=True)
    with pytest.raises(ValueError):
        Client("http://untrusted.example", simulator=True)


def test_bounded_memory_check(monkeypatch):
    monkeypatch.setattr(hw, "approve", lambda *args: None)
    monkeypatch.setattr(
        hw.psutil, "virtual_memory", lambda: type("Mem", (), {"available": 2**30})()
    )
    assert hw.monitor("MEMORY", 10, threading.Event(), [])["outcome"] == "PASS"
