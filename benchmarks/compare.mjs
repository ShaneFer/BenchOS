// A/B test inside an isolated disposable PostgreSQL workspace.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

fs.mkdirSync("benchmarks/results", { recursive: true });
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/benchos_bench");
assert(!url.search);
const dir = fs.mkdtempSync("./.bench-");
const processes = [];
const headers = { "X-BenchOS": "1", "Content-Type": "application/json" };
const origins = {
  query: "http://127.0.0.1:17892",
  join: "http://127.0.0.1:17893",
};
const marker = randomBytes(20).toString("hex");
const results = [];
let reference;
async function start(mode) {
  const folder = dir + "/" + mode;
  fs.cpSync("api", folder + "/api", { recursive: true });
  fs.copyFileSync("shared.ts", folder + "/shared.ts");
  const file = folder + "/api/server.ts";
  let src = fs.readFileSync(file, "utf8");
  function replace(from, to) {
    assert.equal(src.split(from).length, 2, "Unexpected source: " + from);
    src = src.replace(from, to);
  }
  // Only temporary loopback copies accept sustained test traffic.
  replace("limit: 360,", "limit: 1000000,");
  replace(
    "export const app = express();",
    'export const app = express();\napp.get("/benchmark-ready",(_,r)=>r.send("' +
      marker +
      '"));',
  );
  for (const read of [
    "db.session.findUnique({",
    "db.repair.findMany({",
    "db.part.findMany({",
  ]) {
    replace(read, read + ' relationLoadStrategy: "' + mode + '",');
  }
  fs.writeFileSync(file, src);
  const child = spawn(process.execPath, ["--import", "tsx", file], {
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: new URL(origins[mode]).port,
      BIND: "127.0.0.1",
      DB_POOL_SIZE: "10",
      DEMO_ONLY: "false",
      SECURE_COOKIE: "false",
    },
  });
  processes.push(child);
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null);
    const r = await fetch(origins[mode] + "/benchmark-ready", {
      redirect: "error",
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (r) {
      assert.equal(await r.text(), marker);
      return;
    }
    await sleep(150);
  }
  throw Error("Local API startup timed out");
}
async function state(mode) {
  const response = await fetch(origins[mode] + "/api/state", {
    headers,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  assert.equal(response.status, 200);
  return response.json();
}
async function measure(mode, ms) {
  let failed = 0;
  const times = [];
  const start = performance.now();
  async function client() {
    while (performance.now() - start < ms) {
      const t = performance.now();
      try {
        const data = await state(mode);
        const duration = performance.now() - t;
        if (
          data.devices.length !== 5 ||
          data.jobs.length !== reference.jobs.length
        )
          throw Error("Invalid data");
        times.push(duration);
      } catch (e) {
        if (!failed++) console.error(e.message);
      }
    }
  }
  await Promise.all(Array.from({ length: 30 }, client));
  const elapsed = (performance.now() - start) / 1000;
  times.sort((a, b) => a - b);
  const pct = (p) => Number(times[Math.ceil(times.length * p) - 1]?.toFixed(2));
  return {
    mode,
    seconds: +elapsed.toFixed(3),
    success: times.length,
    failed,
    rps: +(times.length / elapsed).toFixed(2),
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
  };
}
try {
  for (const mode of ["query", "join"]) await start(mode);
  const session = await fetch(origins.query + "/api/demo", {
    headers,
    method: "POST",
    body: "{}",
    redirect: "error",
  });
  assert.equal(session.status, 200);
  headers.Cookie = session.headers.get("set-cookie").split(";")[0];
  await session.json();
  reference = await state("query");
  assert(
    isDeepStrictEqual(reference, await state("join")),
    "Dashboard outputs differ",
  );
  for (const mode of ["query", "join", "join", "query", "query", "join"]) {
    const warm = await measure(mode, 3000);
    assert.equal(warm.failed, 0);
    const row = await measure(mode, 15000);
    console.log(row);
    results.push(row);
    assert.equal(row.failed, 0);
  }
  fs.writeFileSync(
    "benchmarks/results/comparison.json",
    JSON.stringify(results, null, 2) + "\n",
  );
} finally {
  await Promise.all(
    processes.map(async (child) => {
      if (child.exitCode === null && !child.signalCode) {
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
    }),
  );
  fs.rmSync(dir, { recursive: true, force: true });
}
