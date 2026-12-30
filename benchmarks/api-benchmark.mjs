import { performance } from "node:perf_hooks";

const BASE = "http://127.0.0.1:8081/api";
const REQUESTS = 200;
const CONCURRENCY = 30;

const headers = {
  "Content-Type": "application/json",
  "X-BenchOS": "1",
};

// Create an isolated demo workspace
const login = await fetch(`${BASE}/demo`, {
  method: "POST",
  headers,
  body: "{}",
});

if (!login.ok) {
  throw new Error(`Demo failed: ${login.status}`);
}

headers.Cookie = login.headers.get("set-cookie").split(";")[0];

const times = [];
const errors = {};

async function request() {
  const start = performance.now();

  try {
    const response = await fetch(`${BASE}/state`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });

    const data = await response.json();

    if (!response.ok) {
      errors[response.status] =
        (errors[response.status] || 0) + 1;
      return;
    }

    if (!Array.isArray(data.devices)) {
      throw new Error("Invalid response");
    }

    times.push(performance.now() - start);
  } catch (error) {
    errors[error.message] = (errors[error.message] || 0) + 1;
  }
}

// Warm up the server
for (let i = 0; i < 10; i++) {
  await request();
}

times.length = 0;

for (const key of Object.keys(errors)) {
  delete errors[key];
}

const start = performance.now();

let next = 0;

async function worker() {
  while (next++ < REQUESTS) {
    await request();
  }
}

await Promise.all(
  Array.from({ length: CONCURRENCY }, worker)
);

const duration = (performance.now() - start) / 1000;

times.sort((a, b) => a - b);

function percentile(p) {
  if (!times.length) return "N/A";
  return times[Math.ceil(times.length * p) - 1].toFixed(2);
}

console.table({
  Requests: REQUESTS,
  Concurrency: CONCURRENCY,
  Successful: times.length,
  Failed: REQUESTS - times.length,
  "Success rate (%)": (times.length / REQUESTS * 100).toFixed(2),
  "Average (ms)": times.length
    ? (times.reduce((a, b) => a + b, 0) / times.length).toFixed(2)
    : "N/A",
  "p50 (ms)": percentile(0.50),
  "p95 (ms)": percentile(0.95),
  "p99 (ms)": percentile(0.99),
  "Successful requests/sec": (times.length / duration).toFixed(2),
  "Duration (s)": duration.toFixed(2),
});

console.log("Errors:", errors);