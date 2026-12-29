"""BenchOS outbound diagnostic worker. Only locally defined diagnostics can run."""

import argparse
import json
import math
import multiprocessing
import os
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import hardware as hw


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Client:
    def __init__(self, base, token="", simulator=False):
        self.base = base.rstrip("/")
        parsed = urlsplit(self.base)
        if (
            not parsed.hostname
            or parsed.username
            or parsed.query
            or parsed.fragment
            or parsed.path
            or (
                parsed.scheme != "https"
                and not (simulator and self.base == "http://web:8080")
                and not (
                    parsed.scheme == "http"
                    and parsed.hostname in ("127.0.0.1", "localhost", "::1")
                )
            )
        ):
            raise ValueError("Use an HTTPS origin or loopback HTTP")
        self.token = token
        self.transport = build_opener(NoRedirect())

    def call(self, path, **data):
        req = Request(
            self.base + "/api/agent/" + path,
            json.dumps(data, allow_nan=False).encode(),
            {
                "Content-Type": "application/json",
                "X-BenchOS": "1",
                "Authorization": "Bearer " + self.token,
            },
        )
        with self.transport.open(req, timeout=5) as r:
            return json.load(r)


def simulate(kind, duration, stop, samples):
    data = {
        "INVENTORY": {
            "Processor": "AMD Ryzen 7 7800X3D",
            "Graphics": "NVIDIA RTX 4070",
            "Memory": "32 GB",
            "Disk 1": "1 TB NVMe",
            "Operating system": "Windows 11 Pro",
            "BIOS": "UEFI · 1.11",
        },
        "DEVICES": {
            "Audio": "Configured",
            "USB hub": "Configured",
            "Bluetooth": "Configured",
        },
        "SMART": {"Drive 1": "1 TB NVMe", "Media errors": 0, "Temperature °C": 36},
        "CPU": {"Peak CPU °C": 72, "Errors": 0},
        "SENSORS": {"CPU °C": 48, "Fan RPM": 1140},
        "GPU": {"GPU °C": 52, "GPU load %": 62},
        "MEMORY": {"Patterns": 4, "MiB": 32},
        "SELFTEST": {"Last self-test": "Completed without error"},
    }
    for i in range(13):
        if stop.wait(0.38):
            raise hw.Stopped()
        if kind in ["CPU", "GPU", "SENSORS"]:
            samples.append(
                {
                    "second": round(duration * i / 12, 1),
                    "cpu": round(14 if i == 0 else 81 + 8 * math.sin(i * 2)),
                    "ram": 35 + i % 5,
                    "temp": min(72, 40 + 4 * i),
                    "gpu": 45 + i,
                }
            )
    return hw.report("Simulated check passed", data[kind])


def execute(client, job, simulate_mode=False):
    jid, lease = job["id"], job["lease"]
    stop = threading.Event()
    samples = []
    print("Running", job["kind"], jid, flush=True)

    def task():
        try:
            fn = simulate if simulate_mode else hw.run
            result = fn(job["kind"], job["duration"], stop, samples)
            status = "COMPLETED"
        except hw.Stopped:
            status, result = (
                "CANCELLED",
                hw.report("Cancelled or declined", {}, "INCONCLUSIVE"),
            )
        except hw.Unsupported as exc:
            status, result = "COMPLETED", hw.report(str(exc), {}, "UNSUPPORTED")
        except Exception as exc:
            status, result = (
                "FAILED",
                hw.report("Adapter error · " + type(exc).__name__, {}, "INCONCLUSIVE"),
            )
        payload.update(status=status, result=result)

    payload = {}
    thread = threading.Thread(target=task)
    thread.start()
    started = last = time.monotonic()
    while thread.is_alive():
        try:
            thread.join(1.5)
        except KeyboardInterrupt:
            stop.set()
            thread.join()
            raise
        if time.monotonic() - last > 14 or time.monotonic() - started > 210:
            stop.set()
        try:
            if not client.call(jid + "/beat", lease=lease, samples=samples.copy())[
                "continue"
            ]:
                stop.set()
            last = time.monotonic()
        except OSError:
            pass
    for delay in (0, 1, 2, 4):
        time.sleep(delay)
        try:
            client.call(jid + "/finish", lease=lease, samples=samples, **payload)
            print(payload["status"], payload["result"]["outcome"], flush=True)
            return
        except HTTPError as e:
            if e.code == 409:
                return
            if e.code < 500:
                raise
        except OSError:
            pass
    print("Upload not confirmed. Check history before re-running.", flush=True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--server", default=os.getenv("BENCH_URL", "http://127.0.0.1:8080"))
    p.add_argument("--simulate", action="store_true")
    p.add_argument("--once", action="store_true")
    p.add_argument("--pair", action="store_true")
    p.add_argument("--forget", action="store_true")
    p.add_argument(
        "--inventory",
        action="store_true",
        help="Show local inventory and exit without contacting a server.",
    )
    args = p.parse_args()
    if args.inventory:
        print(json.dumps(hw.inventory(), indent=2))
        return
    client = Client(args.server, simulator=args.simulate)
    if args.simulate:
        client.token = os.environ["SIM_KEY"]
    else:
        if os.name != "nt":
            raise SystemExit(
                "Native pairing requires Windows. Use --inventory or --simulate."
            )
        import keyring

        if args.forget:
            keyring.delete_password("BenchOS", client.base)
            return
        saved = keyring.get_password("BenchOS", client.base)
        if args.pair or not saved:
            print("Pairing with", client.base)
            print(
                "This shares system specs and requested diagnostic results. Only pair with a server you trust."
            )
            code = input("One-time pairing code: ").strip()
            saved = client.call("pair", code=code)["token"]
            keyring.set_password("BenchOS", client.base, saved)
        client.token = saved
    print("Connected to", client.base, "· Ctrl+C to exit", flush=True)
    delay = 1
    while True:
        try:
            job = client.call("claim", capabilities=list(hw.KINDS))
            if job:
                execute(client, job, args.simulate)
            delay = 1 if args.simulate else 3
        except (OSError, ValueError) as exc:
            if isinstance(exc, HTTPError) and exc.code in [401, 403]:
                raise SystemExit("Agent credential rejected. Pair again.")
            print("Connection interrupted. Retrying.", flush=True)
            delay = min(delay * 2, 30)
        if args.once:
            break
        time.sleep(delay)


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
