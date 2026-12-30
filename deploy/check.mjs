import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
const base = (process.env.BASE_URL || "http://127.0.0.1:10000") + "/api/";
const headers = { "X-BenchOS": "1", "Content-Type": "application/json" };
function post(path, body = {}) {
  return fetch(base + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}
async function get(path) {
  const r = await fetch(base + path, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
for (const path of ["login", "agent/pair", "agent/claim"]) {
  const r = await post(path);
  assert.equal(r.status, 403, path);
  console.log(path, "blocked");
}
const r = await post("demo");
assert.equal(r.status, 200);
headers.Cookie = r.headers.get("set-cookie").split(";")[0];
const s = await get("state");
assert.equal(s.devices.length, 5);
const j = await (
  await post("jobs", { kind: "SMART", deviceId: s.devices[0].id })
).json();
let row;
for (let i = 0; i < 25; i++) {
  row = await get("jobs/" + j.id);
  console.log(row.status);
  if (row.result) break;
  await pause(1000);
}
assert.equal(row.result?.outcome, "PASS");
