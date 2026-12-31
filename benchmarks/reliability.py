"""Run only via the isolated benchmark runner. Uses the real simulator and queue."""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agent"))
from agent import Client, NoRedirect, execute

base = "http://127.0.0.1:17891"
kinds = ["SMART", "INVENTORY", "DEVICES", "CPU", "MEMORY"]


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


class Guest:
    def __init__(self):
        self.http = build_opener(NoRedirect())
        self.headers = {"Content-Type": "application/json", "X-BenchOS": "1"}
        self.send("demo", {})

    def send(self, path, data=None):
        body = None if data is None else json.dumps(data).encode()
        with self.http.open(Request(base + "/api/" + path, body, self.headers), timeout=10) as res:
            if path == "demo":
                self.headers["Cookie"] = res.headers["Set-Cookie"].split(";")[0]
            return json.load(res)


class Worker(Client):
    finished = None

    def __init__(self):
        super().__init__(base, os.environ["SIM_KEY"], simulator=True)

    def call(self, path, **data):
        response = super().call(path, **data)
        if path.endswith("/finish"):
            self.finished = (path, data, response)
        return response


def run(job):
    worker = Worker()
    execute(worker, job, simulate_mode=True)
    check(worker.finished, "Missing finish acknowledgement")
    path, data, response = worker.finished
    check(response == {"accepted": True, "replay": False}, "Unexpected first finish")
    check(data["status"] == "COMPLETED" and data["result"]["outcome"] == "PASS", "Simulator failure")
    return path, data


def main():
    Path("benchmarks/results").mkdir(parents=True, exist_ok=True)
    guests = [Guest() for _ in range(4)]
    devices = [(g, d["id"]) for g in guests for d in g.send("state")["devices"]]
    check(len(devices) == 20, "Expected 20 seeded devices")
    worker = Worker()
    records = {}
    seconds = []
    with ThreadPoolExecutor(max_workers=20) as pool:
        for kind in kinds:
            batch = {}
            for guest, device in devices:
                job = guest.send("jobs", {"deviceId": device, "kind": kind})
                batch[job["id"]] = guest
            claims = [worker.call("claim", capabilities=kinds) for _ in devices]
            check(all(claims) and {j["id"] for j in claims} == set(batch), "Unexpected claim")
            if kind == "SMART":
                # Five workers disappear immediately after claiming. No database clock edits.
                abandoned = {j["id"]: j for j in claims[:5]}
                started = time.monotonic()
                pending = [pool.submit(run, j) for j in claims[5:]]
                remaining = set(abandoned)
                while remaining:
                    check(time.monotonic() - started < 45, "Requeue timed out")
                    new = worker.call("claim", capabilities=kinds)
                    if not new:
                        time.sleep(0.5)
                        continue
                    jid = new["id"]
                    remaining.remove(jid)
                    old = abandoned[jid]
                    check(new["lease"] != old["lease"], "Lease reused")
                    seconds.append(round(time.monotonic() - started, 3))
                    try:
                        worker.call(jid + "/finish", lease=old["lease"], status="COMPLETED",
                                    result=dict(version="1", outcome="PASS", summary="stale", fields={}))
                    except HTTPError as exc:
                        check(exc.code == 409, "Wrong stale lease response")
                    else:
                        raise RuntimeError("Stale finish accepted")
                    pending.append(pool.submit(run, new))
                results = [p.result() for p in pending]
            else:
                results = list(pool.map(run, claims))
            for path, data in results:
                jid = path.split("/")[0]
                check(jid not in records, "Duplicate job ID")
                guest = batch[jid]
                before = guest.send("jobs/" + jid)
                check(before["attempt"] == (2 if jid in abandoned else 1), "Incorrect attempts")
                check(before["kind"] == kind and before["status"] == "COMPLETED"
                      and before["result"] == data["result"] and before["samples"] == data["samples"],
                      "Stored diagnostic mismatch")
                check(worker.call(path, **data) == {"accepted": True, "replay": True}, "Replay failed")
                check(before == guest.send("jobs/" + jid), "Replay mutated job")
                records[jid] = kind
            print(kind, len(results), "verified", flush=True)
    check(len(records) == 100 and len(seconds) == 5, "Incomplete run")
    summary = dict(jobs=len(records), completedByKind={k: list(records.values()).count(k) for k in kinds},
                   verifiedReplays=len(records), recovered=len(seconds), staleRejected=len(seconds),
                   reclaimSeconds=seconds)
    Path("benchmarks/results/reliability.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(summary)


if __name__ == "__main__":
    main()
