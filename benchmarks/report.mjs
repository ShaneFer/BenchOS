import fs from "node:fs";
import assert from "node:assert/strict";

const read = (name) =>
  JSON.parse(fs.readFileSync("benchmarks/results/" + name + ".json", "utf8"));
const runs = read("comparison");
const queue = read("reliability");
const median = (values) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = ["query", "join"].map((mode) => {
  const data = runs.filter((r) => r.mode === mode);
  assert.equal(data.length, 3);
  const total = (k) => data.reduce((s, r) => s + r[k], 0);
  assert.equal(total("failed"), 0);
  return [
    mode,
    total("success"),
    total("failed"),
    ...["rps", "p50", "p95", "p99"].map((k) => median(data.map((r) => r[k]))),
  ];
});
console.log("## Dashboard benchmark\n");
console.log(
  "30 concurrent requests per trial. Rates and latencies are medians of three runs.\n",
);
console.log(
  "| Strategy | Successful | Errors | Requests/s | p50 ms | p95 ms | p99 ms |",
);
console.log("|---|---:|---:|---:|---:|---:|---:|");
for (const row of rows) console.log("| " + row.join(" | ") + " |");
console.log("\n## Queue checks\n");
console.log(
  queue.jobs +
    " simulated jobs completed, " +
    queue.verifiedReplays +
    " results replayed unchanged, " +
    queue.recovered +
    " expired jobs recovered, " +
    queue.staleRejected +
    " stale finishes rejected.",
);
