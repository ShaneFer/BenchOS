# BenchOS
[Live Demo](https://benchos.onrender.com) ·
[Windows Download](https://github.com/ShaneFer/BenchOS/releases) ·
[Architecture](docs/architecture.md) · [Benchmarks](docs/benchmarks.md)

Try BenchOS directly in your browser with an isolated,
simulated repair environment. No installation or account required.

Note: Live Demo is hosted on Render's free tier. Initial startup may take up to a minute following inactivity. Each visitor receives an isolated two-hour demo workspace with simulated hardware.

The hosted demo uses simulated hardware. Self-host BenchOS
and install the Windows agent to perform real diagnostics.

![BenchOS overview with CPU telemetry, four open repairs and a failed storage check on Studio PC](docs/dashboard.png)

### Studio PC repair walkthrough

In the [live demo](https://benchos.onrender.com), open **Studio PC** in the repair queue. The original 512 GB drive recorded 14 media errors. After the simulated replacement, a fresh storage check on the 1 TB drive reports zero.

<details>
<summary>Compare the failed and passing storage checks</summary>

![BenchOS comparison showing the drive change from 512 GB to 1 TB and media errors dropping from 14 to 0](docs/comparison.png)

</details>

<details>
<summary>View the completed service report</summary>

The report keeps the original failure alongside the passing retest, so a technician can review the evidence behind the sign-off.

![Completed Studio PC service report showing repair notes and diagnostic results](docs/report.png)

</details>

## Start on Windows

1. Install Git for Windows and Docker Desktop. Start Docker Desktop in Linux container mode. The app uses port 8080 on loopback.
2. From a checkout, open **Start-BenchOS.cmd**. It creates local secrets in `.env` on the first run and starts PostgreSQL, the app and a simulator. The first build downloads images, packages and Prisma engines.
3. Open [BenchOS](http://127.0.0.1:8080). Choose **Explore demo** for a private, simulated workshop. No local agent is needed for the demo.
4. To use real devices, sign out and use username `admin` and the value of `ADMIN_PASSWORD` from the generated `.env`. Change it in Settings. The environment value is used once at database creation. Keep the file private even after changing the password.

From a terminal with Docker Compose v2, you can instead copy `.env.example` to `.env`, supply three independent random secrets and run `docker compose up --build -d --wait`. Use at least 32 random alphanumeric characters per secret. Avoid special characters in the database password because it forms part of the connection URL.

Use `docker compose logs -f web simulator` to troubleshoot and `docker compose down` to stop. The records volume persists across restarts. Deleting that volume removes all saved cases.

## Try the complete workflow

- In the demo open **Studio PC** in the repair queue. Inspect the failing storage check. The example starts after the drive replacement was recorded.
- Document the action, select **Move to Validation**, save, then choose **Run check** and **Queue diagnostic**. The Python simulator claims the actual database job and posts a passing response.
- Return via **Repair case**, select **Compare**, and inspect the drive and media-error changes. The data is fictional and timing is compressed.
- Record the sign-off, choose **Move to Completed** and save. Open **Report** and print or save a PDF. Detailed hardware fields are opt-in.
- To see live charts, queue a CPU test in the demo. To try parts tracking, create a device and a case, advance it to Repair and install a part. Review the movement in Inventory.

Each demo session creates a new workspace that expires after two hours. The simulator uses synthetic fixtures across devices and cannot access paired native agents.

## Connect a Windows PC

1. On the target PC install Python 3.12 with the Windows `py` launcher. Optionally install smartmontools and put `smartctl.exe` on PATH. For sensors, start a compatible LibreHardwareMonitor instance with its WMI provider available. GPU monitoring can also use `nvidia-smi`.
2. Sign in as admin. Choose **Add device**, enter a label and model, and select **Get pairing code**. It is single-use and expires in five minutes.
3. Open **Start-Agent.cmd** on the same PC as the server and enter the code when prompted. The script creates a virtual environment and installs the agent dependencies. The agent stores a credential per server in the Windows keyring. Keep the console open. Reconnect by reopening the script.
4. Choose **Scan** in the device page. A technician can run checks by themselves or attach them to an open case. Choose only supported tests as closure requirements. An unavailable mandatory check blocks completion.
5. To retire the device, revoke the agent on its device page. This cancels pending jobs. Use `Start-Agent.cmd --forget` locally to erase its credential. Use `Start-Agent.cmd --pair` to enter a new code. Revoke the old pairing before switching devices.

Use `Start-Agent.cmd --inventory` for a local-only preview. To package a self-contained console program, run **Build-Agent.cmd** on Windows and use `build\windows\BenchOS-Agent.exe`. The Windows CI job also builds this executable. External hardware utilities remain separate dependencies.

For another PC, host the server behind trusted HTTPS and run `BenchOS-Agent.exe --server https://your-host.example --pair` on the target. Only pair to a server you control. Loopback addresses refer to the PC running the agent. The default Compose deployment is intentionally local.

## What each check means

| Check | Data and limits |
| --- | --- |
| Inventory | CPU, memory, disks, motherboard, GPU, OS and BIOS metadata via psutil and PowerShell CIM. Includes the latest Windows memory diagnostic event metadata if available. Firmware access is read-only. |
| Connected devices | Present PnP devices and configuration error codes. A configured peripheral can still have a physical fault. |
| Storage health | Reads SMART status, temperature, media warnings and selected counters from accessible drives. A failed command or missing result cannot pass. Some controllers need different permissions. |
| Drive self-test history | Reads the last supported ATA self-test record. It does not start a disk self-test. Do not use a historical reading as evidence of a new physical test. |
| CPU load | Local operator types RUN within 40 seconds. Up to eight worker processes perform repeated checksum calculations for 10, 30 or 60 seconds. Requires CPU temperature readings. The program declines starts at 80 °C or above and stops on sensor loss or at 85 °C. These are application limits, not hardware ratings. |
| Memory | With local confirmation, verifies four patterns in a 32 MiB buffer. A full boot-time RAM test is outside this check. |
| Sensor recording | Records supported sensor values and a sampled CPU, memory and temperature trace. Device support varies. |
| GPU | Samples GPU utilization and temperature where supported. No GPU stress workload is launched. |

Save your work before running diagnostic loads. Supervise them locally and stop on abnormal behavior. A sample can be delayed or incorrect. The app cannot guarantee safe operating conditions or certify a device. Results describe one run. The technician interprets the evidence.

## Implementation

React and TypeScript render a responsive dashboard. Express serves the compiled UI and same-origin JSON API. Zod validates payloads. Prisma and PostgreSQL handle persistence. The Python worker makes outbound requests only. A separate Python simulator shares the queue protocol. See [the architecture and protocol](docs/architecture.md).

### Local development without Docker

Use Node 22.12+ or Node 24, Python 3.12, and a dedicated PostgreSQL database. Set `DATABASE_URL`, `ADMIN_PASSWORD` and `SIM_KEY` in your environment. Use a long random admin password and a different random simulator secret. Default address is 127.0.0.1 on port 8080.

```sh
npm ci
npm run generate
npm run migrate
npm run build
npm start
```

In another terminal with the same simulator secret, run the following commands.

```sh
python -m pip install -r agent/requirements.txt
python agent/agent.py --simulate
```

Rebuild the frontend with `npm run build` after changes. For API development `npm run dev` uses Node watch mode and reads a local `.env` containing a direct database URL. Compose generates its own internal database address.

### Verification

Use a disposable database for integration tests. They create device, user and inventory records. Start the app and simulator first. Export the test admin password and simulator secret in the test shell.

```sh
npm run check
npm test
python -m pip install pytest -r agent/requirements.txt
python -m pytest tests/test_agent.py -q
npx playwright install chromium
npm run e2e
```

The GitHub Actions workflow runs the integration suite against Compose and has a separate Windows build and local inventory smoke test. There is no automatic publication or external deployment.

### Deployment boundary

This is a single-workshop application with tenant-isolated demos. Use only synthetic data in a public portfolio demonstration. For hosting, terminate TLS, set `SECURE_COOKIE=true`, protect admin access, apply external rate and storage limits, and configure database backups and retention. The default stack binds only to loopback. No public host, analytics service or external customer data is required.
