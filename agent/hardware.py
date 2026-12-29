"""Read-only hardware adapters and explicitly approved, bounded local checks."""

import binascii
import json
import math
import multiprocessing as mp
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path

import psutil

KINDS = ("INVENTORY", "DEVICES", "SMART", "CPU", "MEMORY", "SENSORS", "GPU", "SELFTEST")


class Stopped(Exception):
    pass


class Unsupported(Exception):
    pass


def report(summary, fields=None, outcome="PASS", version="1"):
    return dict(
        version=version,
        summary=summary,
        outcome=outcome,
        fields={
            str(k)[:155]: v[:495] if isinstance(v, str) else v
            for k, v in (fields or {}).items()
            if v is not None
        },
    )


def tool(args, timeout=12):
    return subprocess.run(
        args,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        stdin=subprocess.DEVNULL,
    )


def powershell(command, timeout=25):
    if os.name != "nt":
        raise Unsupported("Requires Windows CIM")
    exe = (
        Path(os.environ["SystemRoot"])
        / "System32"
        / "WindowsPowerShell"
        / "v1.0"
        / "powershell.exe"
    )
    script = (
        "[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); $ErrorActionPreference='Stop'; & { "
        + command
        + " } | ConvertTo-Json -Compress -Depth 4"
    )
    p = tool([str(exe), "-NoProfile", "-NonInteractive", "-Command", script], timeout)
    if p.returncode:
        raise Unsupported("Provider unavailable or access denied")
    return json.loads(p.stdout.strip() or "null")


def rows(value):
    return value if isinstance(value, list) else ([value] if value else [])


def inventory():
    f = {
        "Operating system": platform.platform(),
        "Logical CPUs": psutil.cpu_count(),
        "Physical cores": psutil.cpu_count(False),
        "Memory": f"{psutil.virtual_memory().total / 2**30:.1f} GiB",
        "Processor": platform.processor() or platform.machine(),
    }
    if os.name == "nt":
        # No serial, network address, instance ID, hostname or username fields.
        groups = {
            "Win32_Processor": "Name",
            "Win32_BaseBoard": "Manufacturer,Product",
            "Win32_VideoController": "Name,DriverVersion",
            "Win32_PhysicalMemory": "Capacity,Manufacturer,ConfiguredClockSpeed",
            "Win32_BIOS": "Manufacturer,SMBIOSBIOSVersion,@{n='Date';e={$_.ReleaseDate.ToString('yyyy-MM-dd')}}",
            "Win32_DiskDrive": "Model,Size,InterfaceType",
            "Win32_OperatingSystem": "Caption,Version",
        }
        for cls, properties in groups.items():
            label = cls[6:]
            try:
                for i, obj in enumerate(
                    rows(
                        powershell(
                            f"Get-CimInstance {cls} | Select-Object {properties}"
                        )
                    ),
                    1,
                ):
                    for k, v in obj.items():
                        if v is not None:
                            f[f"{label} {i} · {k}"] = v
            except (Unsupported, subprocess.TimeoutExpired):
                f[label] = "Unavailable"
        try:
            history = powershell(
                "Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-MemoryDiagnostics-Results'} -MaxEvents 1 | Select-Object Id,LevelDisplayName,@{n='Recorded';e={$_.TimeCreated.ToString('o')}}"
            )
            if history:
                f["Last Windows memory event"] = (
                    f"{history['Recorded']} · {history['LevelDisplayName']} · Event {history['Id']}"
                )
        except (Unsupported, subprocess.TimeoutExpired):
            pass
    else:
        f["System volume GiB"] = round(psutil.disk_usage("/").total / 2**30, 1)
    return report(
        "System inventory captured",
        f,
        "INCONCLUSIVE" if "Unavailable" in f.values() else "PASS",
    )


def devices():
    data = rows(
        powershell(
            "Get-CimInstance Win32_PnPEntity -Filter 'Present = True' | Sort-Object PNPClass,Name | Select-Object Name,PNPClass,ConfigManagerErrorCode"
        )
    )
    fields = {}
    errors = 0
    unknown = 0
    for d in data:
        code = d.get("ConfigManagerErrorCode")
        errors += code not in (None, 0)
        unknown += code is None
        key = f"{d.get('PNPClass') or 'Other'} · {d.get('Name') or 'Unnamed'}"[:120]
        suffix = 1
        while f"{key} #{suffix}" in fields:
            suffix += 1
        fields[f"{key} #{suffix}"] = (
            "Unknown"
            if code is None
            else ("Configured" if code == 0 else f"Error {code}")
        )
    return report(
        f"{len(data)} present · {errors} device errors",
        fields,
        "FAIL" if errors else ("INCONCLUSIVE" if unknown or not data else "PASS"),
    )


def interpret_drive(data, code, history=False):
    if code & 7:
        return {"Access": "Unavailable or incomplete"}, "INCONCLUSIVE"
    if history:
        entry = (
            ((data.get("ata_smart_self_test_log") or {}).get("standard") or {}).get(
                "table"
            )
            or [{}]
        )[0]
        status = entry.get("status", {})
        return {
            "Last self-test": status.get("string", "Unavailable")
        }, "PASS" if status.get("passed") is True else (
            "FAIL" if status.get("passed") is False else "INCONCLUSIVE"
        )
    nv = data.get("nvme_smart_health_information_log", {})
    passed = data.get("smart_status", {}).get("passed")
    values = {
        "Model": data.get("model_name"),
        "Temperature °C": data.get("temperature", {}).get("current"),
        "Power-on hours": data.get("power_on_time", {}).get("hours"),
        "Media errors": nv.get("media_errors"),
        "Percentage used": nv.get("percentage_used"),
        "Critical warning": nv.get("critical_warning"),
        "SMART": {True: "Passed", False: "Failed"}.get(passed, "Unknown"),
    }
    for row in data.get("ata_smart_attributes", {}).get("table", []):
        if row.get("id") in [5, 197, 198]:
            values[row["name"]] = row.get("raw", {}).get("value")
    if passed is False or code & 24 or nv.get("critical_warning"):
        outcome = "FAIL"
    elif (
        not passed
        or code & 224
        or nv.get("media_errors")
        or any(
            row.get("raw", {}).get("value")
            for row in data.get("ata_smart_attributes", {}).get("table", [])
            if row.get("id") in [5, 197, 198]
        )
    ):
        outcome = "INCONCLUSIVE"
    else:
        outcome = "PASS"
    return values, outcome


def smart(history, stop):
    exe = shutil.which("smartctl")
    if not exe:
        raise Unsupported("Install smartmontools and put smartctl on PATH")
    scan = tool([exe, "--scan", "-j"])
    drives = json.loads(scan.stdout or "{}").get("devices", [])
    if not drives:
        raise Unsupported(
            "No SMART drives visible. Check controller support and permissions."
        )
    fields = {}
    outcomes = []
    for i, d in enumerate(drives, 1):
        if stop.is_set():
            raise Stopped()
        try:
            p = tool([exe, "-j", "-a", "-d", d["type"], d["name"]], 25)
            values, status = interpret_drive(
                json.loads(p.stdout or "{}"), p.returncode, history
            )
        except (subprocess.TimeoutExpired, ValueError, KeyError):
            values, status = {"Access": "No usable data"}, "INCONCLUSIVE"
        fields.update({f"Drive {i} · {k}": v for k, v in values.items()})
        outcomes.append(status)
    outcome = (
        "FAIL"
        if "FAIL" in outcomes
        else ("INCONCLUSIVE" if "INCONCLUSIVE" in outcomes else "PASS")
    )
    return report(
        f"{len(drives)} drives · "
        + ("last recorded tests" if history else "SMART review"),
        fields,
        outcome,
    )


def sensors():
    if os.name != "nt":
        return {
            f"{name} · {s.label or i} °C": s.current
            for name, items in getattr(psutil, "sensors_temperatures", dict)().items()
            for i, s in enumerate(items)
            if math.isfinite(s.current)
        }
    data = rows(
        powershell(
            r"Get-CimInstance -Namespace root\LibreHardwareMonitor -ClassName Sensor | Where-Object SensorType -in Temperature,Fan,Power,Clock,Load | Select-Object Name,Value,SensorType,Identifier",
            timeout=4,
        )
    )
    units = {
        "Temperature": "°C",
        "Clock": "MHz",
        "Fan": "RPM",
        "Power": "W",
        "Load": "%",
    }
    return {
        f"{d['Identifier']} · {d['Name']} {units[d['SensorType']]}": round(
            d["Value"], 2
        )
        for d in data
        if d.get("Value") is not None and math.isfinite(d["Value"])
    }


def gpu_read():
    exe = shutil.which("nvidia-smi")
    if exe:
        p = tool(
            [
                exe,
                "--query-gpu=utilization.gpu,temperature.gpu",
                "--format=csv,noheader,nounits",
            ]
        )
        if not p.returncode:
            load, temp = p.stdout.splitlines()[0].split(",")
            return {"GPU load %": float(load), "GPU °C": float(temp)}
    f = {k: v for k, v in sensors().items() if "gpu" in k.lower()}
    if not f:
        raise Unsupported("No GPU sensors available")
    return f


def cpu_temp(f):
    return max(
        (
            v
            for k, v in f.items()
            if k.endswith("°C")
            and any(a in k.lower() for a in ["cpu", "coretemp", "k10temp", "package"])
        ),
        default=None,
    )


def cycle(end, halt):
    block = bytes(range(256)) * 2048
    expected = binascii.crc32(block)
    count = 0
    while time.monotonic() < end and not halt.is_set():
        if binascii.crc32(block) != expected:
            raise ArithmeticError("Checksum mismatch")
        count += 1
    return count


def load_worker(end, halt, output):
    output.put(cycle(end, halt))


def approve(kind, stop):
    # Never leave a blocking reader behind after a timeout or cancellation.
    if os.name != "nt" or not sys.stdin.isatty():
        raise Stopped()
    import msvcrt

    while msvcrt.kbhit():
        msvcrt.getwch()
    print(
        f"Approve {kind} locally? Save work, check cooling, then type RUN within 40 s. Escape declines.",
        flush=True,
    )
    entered = ""
    for _ in range(400):
        if stop.wait(0.1):
            raise Stopped()
        if msvcrt.kbhit():
            key = msvcrt.getwch()
            if key == "\x1b":
                raise Stopped()
            entered = (entered + key)[-3:]
            if entered == "RUN":
                return
    raise Stopped()


def monitor(kind, duration, stop, samples):
    if kind in ("CPU", "MEMORY"):
        approve(kind, stop)
    if kind == "MEMORY":
        if psutil.virtual_memory().available < 512 * 2**20:
            raise Unsupported("Insufficient free memory")
        buf = bytearray(32 * 2**20)
        for pattern in (0x55, 0xAA, 0, 255):
            if stop.is_set():
                raise Stopped()
            buf[:] = bytes([pattern]) * len(buf)
            if buf.count(pattern) != len(buf):
                return report("Pattern mismatch", {}, "FAIL")
        return report(
            "32 MiB buffer verified, limited coverage",
            {"Patterns": 4, "MiB": 32},
            version="buffer-1",
        )
    read = gpu_read if kind == "GPU" else sensors
    values = read()
    if not values:
        raise Unsupported(
            "No sensor provider. On Windows run LibreHardwareMonitor with WMI enabled."
        )
    workers = []
    ctx = mp.get_context("spawn")
    halt = ctx.Event()
    output = ctx.Queue()
    if kind == "CPU":
        temp = cpu_temp(values)
        if temp is None or temp < 1 or temp >= 80:
            raise Unsupported(
                "Requires a readable CPU temperature below the start limit"
            )
    start = time.monotonic()
    end = start + duration
    psutil.cpu_percent()
    try:
        if kind == "CPU":
            for _ in range(min(8, max(1, (psutil.cpu_count() or 2) // 2))):
                p = ctx.Process(target=load_worker, args=(end, halt, output))
                p.start()
                workers.append(p)
        while True:
            if stop.is_set():
                raise Stopped()
            now = time.monotonic()
            temp = cpu_temp(values)
            sample = {
                "second": round(now - start, 2),
                "cpu": psutil.cpu_percent(),
                "ram": psutil.virtual_memory().percent,
            }
            if temp is not None:
                sample["temp"] = temp
            if "GPU load %" in values:
                sample["gpu"] = values["GPU load %"]
            samples.append(sample)
            if kind == "CPU" and (temp is None or temp < 1 or temp >= 85):
                return report(
                    "Stopped at temperature guard or lost sensor",
                    values,
                    "INCONCLUSIVE",
                )
            if now >= end:
                break
            if stop.wait(min(1, end - now)):
                raise Stopped()
            values = read()
        if workers:
            for p in workers:
                p.join(2)
            if any(p.exitcode != 0 for p in workers):
                return report("Worker error", {}, "INCONCLUSIVE")
            counts = [output.get(timeout=2) for _ in workers]
            return report(
                "Bounded CPU load completed",
                {
                    "Workers": len(workers),
                    "Checks": sum(counts),
                    "Peak CPU °C": max(s["temp"] for s in samples),
                },
                "PASS" if min(counts) > 0 else "INCONCLUSIVE",
                f"crc32-1-{len(workers)}",
            )
        return report("Sensor samples recorded", values)
    finally:
        halt.set()
        for p in workers:
            p.join(0.5)
            if p.is_alive():
                p.terminate()
                p.join()
        output.close()


def run(kind, duration, stop, samples):
    if kind not in KINDS or duration not in (10, 30, 60):
        raise ValueError("Unsupported request")
    if kind == "INVENTORY":
        return inventory()
    if kind == "DEVICES":
        return devices()
    if kind in ("SMART", "SELFTEST"):
        return smart(kind == "SELFTEST", stop)
    return monitor(kind, duration, stop, samples)
