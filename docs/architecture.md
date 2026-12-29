# Architecture and protocol

## A diagnostic request

1. A user submits a test kind, device ID, optional repair ID and duration. Express verifies the session, shop, pairing, queue depth and case association.
2. PostgreSQL stores a queued job. A device can have multiple queued jobs. A partial unique index allows one running job per device.
3. An agent polls using an opaque bearer credential, claims the oldest available job and receives an attempt-specific lease. The server stores only the lease digest.
4. The worker chooses a local adapter from a fixed set. It never interprets commands or executable paths received from the server. Load and memory checks require local approval.
5. Heartbeats renew the 25-second lease and upload bounded sample arrays. The UI polls once a second during active work and otherwise refreshes about every four seconds.
6. The agent submits the outcome, version, structured fields and telemetry. The job ID and lease identify the submission. A matching retry returns the same success, and conflicting or expired submissions return HTTP 409.

```mermaid
flowchart TB
  UI[React dashboard] <-->|Session| API[Express API]
  API <-->|Prisma| DB[(PostgreSQL)]
  Agent[Windows worker] <-->|Device credential| API
  Demo[Simulator] <-->|Demo scope| API
  Agent --> CIM[Windows CIM]
  Agent --> Tools[SMART and sensors]
```

A terminal execution state and a diagnostic assessment are independent. A completed check can report PASS, FAIL, INCONCLUSIVE or UNSUPPORTED. Disconnected read-only jobs get one automatic retry. Expired CPU and memory jobs time out without re-executing. Queued jobs expire after 15 minutes. The local worker retries transient result uploads within a bounded window and backs off during connectivity problems. A process exit can lose an unacknowledged result. Check the server before requesting another workload. Cancellation is cooperative and a blocking utility may take time to exit.

## Repair rules

```mermaid
flowchart TD
  Intake --> Diagnosis --> Repair
  Repair --> Waiting --> Repair
  Repair --> Validation
  Validation --> Repair
  Validation --> Completed
```

Any active case can also be cancelled with a reason once its pending checks are resolved. Every update requires the case version and an explanatory note. Rows are locked during transitions. A stale version returns 409. A partial unique index enforces one active case per device.

Entering validation records a new cutoff. Only the latest case-linked check of each required kind requested after the cutoff counts. Standalone runs never unlock sign-off. A newer failure or cancellation supersedes an earlier pass. This verifies the submitted record, not the trustworthiness of a compromised PC or the age of an underlying historical sensor record.

Parts can only be installed during Repair. A conditional stock decrement, stock movement, audit event and version increment commit together. Prices use integer Canadian cents. Admins add and restock SKUs. Technicians can install parts and create repairs within the same shop. Events are append-only through the application, without tamper-proof archival guarantees.

## Contracts

All endpoints below are relative to `/api`. POST requests use JSON and the header `X-BenchOS: 1`. Browser requests use an HTTP-only, SameSite strict session cookie. Agent requests use a bearer credential after pairing.

| Method and path | Purpose |
| --- | --- |
| GET /health | Application and database readiness |
| POST /login, /demo, /logout | Establish or terminate a session |
| POST /password, /users | Rotate own password or provision a technician |
| GET /state | Workspace summary with 100 most recent jobs |
| POST /devices | Register label and model |
| POST /devices/:id/access | Issue a code or revoke the pairing |
| GET /devices/:id/inventory | Latest completed inventory |
| POST /repairs | Open an intake with required checks |
| POST /repairs/:id | Add a note, transition or install a part |
| POST /parts, /parts/:id/restock | Add or replenish an SKU |
| GET /jobs | Newest first, 50 per zero-based page, optional deviceId or repairId |
| GET /jobs/:id | Full result and samples |
| POST /jobs, /jobs/:id/cancel | Request or cancel a diagnostic |
| POST /agent/pair | Exchange one-time code for a device credential |
| POST /agent/claim | Poll for the next eligible job |
| POST /agent/:id/beat | Renew the lease and check cancellation |
| POST /agent/:id/finish | Submit or replay a terminal result |

The overview and review count describe the latest 100 jobs. History is paginated. Searches in the diagnostic table filter the visible page. The part view lists its latest 20 movements. Reports retrieve all pages for the case.

## Data handling

A browser can open a two-hour demo with synthetic devices. Demo accounts cannot register real agents. Native jobs are restricted to the paired device and simulator credentials are restricted to demo shops. The agent uses selected hardware fields. It excludes raw serial numbers, instance IDs and raw utility output by design. Free-form labels, peripheral names and notes can still identify people. Hardware details in printed reports are optional. Never commit local configuration or real diagnostic output.

Review `tests/system.test.ts` for executable examples of account access, pairing, concurrent edits, part rollback, duplicate uploads, historical validation and revocation.
