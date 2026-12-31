# BenchOS benchmark report

[Source under test](https://github.com/ShaneFer/BenchOS/commit/362038c09081ebefbd14014ccf096b6b32520deb) · [Dashboard trials](benchmarks/comparison.json) · [Queue results](benchmarks/reliability.json)

## Diagnostic reliability

| Check | Observed |
|---|---:|
| Unique diagnostic jobs completed with the expected result and telemetry | 100 / 100 |
| Identical completion retries acknowledged as replays with unchanged job data | 100 / 100 |
| Abandoned jobs reclaimed and completed on their second attempt | 5 / 5 |
| Old leases rejected with HTTP 409 after reclaim | 5 / 5 |

The test created four isolated workspaces with five devices each and used the Python agent's simulator against the HTTP API and PostgreSQL. It ran 20 jobs per diagnostic type across storage health, inventory, connected devices, CPU load and memory. Each batch had up to 20 concurrent simulator calls. The five recovery cases were part of the 100 jobs.

For five storage checks the harness stopped after claiming a lease and sent no heartbeats. After the normal 25-second deadline and housekeeping sweep, a replacement worker acquired each job. Reclaim took 25.449 to 25.604 seconds measured from the end of the initial batch of claims. The old worker's finish attempt was rejected before the new result was submitted. This simulates lost workers and exercises the retry policy for storage checks. It does not test real hardware, physical network outages or automatic retries of CPU and memory tests.

The harness reads each job before and after an identical retry and compares the entire API representation, including completion time and attempt count. These observations establish idempotent result handling in this run. They do not guarantee exactly-once execution.

## Dashboard comparison

A dashboard request including authentication produced eight SQL statements with separate relation reads and five with joins in the Windows SQL traces. Combining session/user, repair/events and part/movements removed three statements (37.5%). The earlier Windows 200-request bursts were too short to estimate sustained throughput.

| Strategy | Successful | Errors | Requests/s | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|
| query | 2920 | 0 | 58.69 | 465.05 | 769.71 | 862.97 |
| join | 4073 | 0 | 96.31 | 300.88 | 470.27 | 545.07 |

With joins, median throughput was 64.1% higher and median trial p95 latency was 38.9% lower. All 6,993 measured requests succeeded across both strategies.

The controlled comparison ran in a shared Linux workspace using Node 24.24.0, Prisma 6.19.0, PostgreSQL 17.10, and a pool of ten connections per API process. Two temporary loopback API copies used the same session and five-device seed. Only their three relation strategies differed. The harness raised the request limit in both disposable copies and verified that both dashboard JSON responses matched before starting. The deployed service and its limits were untouched.

Each trial used 30 concurrent request loops, three seconds of warm-up and 15 seconds of measured traffic plus time to finish outstanding requests. The order was separate reads, joins, joins, separate reads, separate reads, joins. Latency includes fetching and parsing the JSON response. Counts are totals. Rates and percentiles are medians of three run-level values. The [pilot](benchmarks/pilot.json) overlapped simulator activity and was excluded. Neither environment estimates public Render capacity or concurrent user count.

## Regression checks

The production build and type check passed. Test runners reported 15 Python passes, 12 Node passes including the parent workflow test, and two Chromium end-to-end passes. Browser checks covered repair and retest, report evidence, device intake, inventory and part installation. The Windows executable was outside the scope of this Linux run.

## Reproduce

1. Open **Actions → BenchOS benchmarks → Run workflow** on the default branch. The manual workflow uses a disposable PostgreSQL service and generated credentials. It needs no hosted database secrets.
2. Review the job summary and download the benchos-benchmarks artifact for the commit and raw JSON. Normal push and pull request CI runs the separate regression suite.
3. To compare changes, repeat on the same runner class with the same fixture and settings. Compare all trials, including failures. Shared runner load can affect absolute numbers.

For a local run use an empty disposable PostgreSQL database named benchos_bench at 127.0.0.1. Follow the environment and commands in the [workflow](../.github/workflows/benchmarks.yml). Keep ports 17891 through 17893 free and external agents stopped. The harness starts the two comparison APIs itself. Start the unmodified API for the Python check as shown in the workflow. The simulator claims from the entire demo queue, so always use a dedicated test instance. No personal devices or customer records are needed.
