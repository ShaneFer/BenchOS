import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { blockers, compare } from "../shared";
const suffix = randomUUID().slice(0, 8);
const root = (process.env.BASE_URL || "http://127.0.0.1:8080") + "/api/";
class Api {
  cookie = "";
  token = "";
  async send(path: string, data?: object, status = 200) {
    const response = await fetch(root + path, {
      method: data ? "POST" : "GET",
      headers: {
        cookie: this.cookie,
        "Content-Type": "application/json",
        "x-benchos": "1",
        Authorization: "Bearer " + this.token,
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const text = await response.text();
    assert.equal(response.status, status, path + " " + text.slice(0, 200));
    if (response.headers.has("set-cookie"))
      this.cookie = response.headers.get("set-cookie")!.split(";")[0];
    return JSON.parse(text);
  }
}
const pass = {
  version: "1",
  summary: "Captured",
  outcome: "PASS" as const,
  fields: { Memory: 32 },
};
test("snapshot comparison retains zeros and detects removed and added fields", () => {
  assert.deepEqual(
    compare(pass, { ...pass, fields: { Errors: 0 } }).map((x) => x.key),
    ["Errors", "Memory"],
  );
});
test("a newer failed run supersedes an earlier passing result", () => {
  assert.deepEqual(
    blockers(
      ["CPU"],
      [
        { kind: "CPU", status: "FAILED", result: null },
        { kind: "CPU", status: "COMPLETED", result: pass },
      ],
    ),
    ["CPU"],
  );
});
test("live PostgreSQL workflow and agent protocol", async (t) => {
  const api = new Api(),
    agent = new Api(),
    guest = new Api(),
    tech = new Api();
  await api.send("state", undefined, 401);
  await api.send("login", {
    name: "admin",
    password: process.env.ADMIN_PASSWORD,
  });
  const device = await api.send("devices", {
    label: "Bench " + suffix,
    model: "Test fixture",
  });
  const deviceId = device.id;
  const codePath = "devices/" + deviceId + "/access";
  const repair = await api.send("repairs", {
    deviceId,
    issue: "Test",
    required: ["SMART"],
  });
  const repairId = repair.id,
    path = "repairs/" + repairId;
  await t.test("demo session is isolated from native devices", async () => {
    await guest.send("demo", {});
    await guest.send(codePath, { action: "pair" }, 403);
    await guest.send(path, { version: 0, note: "intrusion" }, 404);
    await guest.send("jobs", { deviceId, kind: "CPU" }, 404);
  });
  await t.test(
    "technicians cannot issue pairing codes or restock parts",
    async () => {
      const login = { name: "tech" + suffix, password: randomUUID() };
      await api.send("users", login);
      await tech.send("login", login);
      await tech.send(codePath, { action: "pair" }, 403);
    },
  );
  await t.test("single use pairing and schema validation", async () => {
    const { code } = await api.send(codePath, { action: "pair" });
    agent.token = (await agent.send("agent/pair", { code })).token;
    await agent.send("agent/pair", { code }, 403);
    await api.send("jobs", { deviceId, kind: "UNKNOWN" }, 400);
    await api.send("jobs", { deviceId, kind: "CPU", duration: 9000 }, 400);
  });
  await t.test("invalid state and racing edits", async () => {
    await api.send(
      path,
      { version: 0, note: "skip", target: "COMPLETED" },
      409,
    );
    const edit = { version: 0, note: "start", target: "DIAGNOSIS" };
    const responses = await Promise.all(
      [api, tech].map((a) =>
        fetch(root + path, {
          method: "POST",
          headers: {
            cookie: a.cookie,
            "content-type": "application/json",
            "x-benchos": "1",
          },
          body: JSON.stringify(edit),
        }),
      ),
    );
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    await api.send(path, { version: 1, note: "replace", target: "REPAIR" });
  });
  await t.test(
    "insufficient stock cannot create a movement, case change or negative balance",
    async () => {
      const part = await api.send("parts", {
        label: "Drive",
        sku: suffix,
        stock: 1,
        cost: 900,
      });
      await tech.send("parts/" + part.id + "/restock", { quantity: 1 }, 403);
      await api.send(
        path,
        { partId: part.id, quantity: 2, version: 2, note: "invalid" },
        409,
      );
      const updated = await api.send(path, {
        partId: part.id,
        version: 2,
        note: "installed",
      });
      assert.equal(updated.version, 3);
      const state = await api.send("state");
      const after = state.parts.find((p: any) => p.id === part.id);
      assert.equal(after.stock, 0);
      assert.equal(after.movements.length, 2);
      assert.equal(
        state.repairs.find((c: any) => c.id === repairId).events.length,
        4,
      );
    },
  );
  const queue = () => api.send("jobs", { deviceId, kind: "SMART", repairId });
  const claim = () => agent.send("agent/claim", { capabilities: ["SMART"] });
  async function run() {
    const queued = await queue(),
      job = await claim();
    assert.equal(job.id, queued.id);
    assert.equal(await claim(), null);
    const url = "agent/" + job.id;
    await agent.send(url + "/beat", { lease: job.lease, samples: [] });
    const payload = { lease: job.lease, status: "COMPLETED", result: pass };
    const first = await agent.send(url + "/finish", payload);
    assert.equal(first.replay, false);
    assert.equal((await agent.send(url + "/finish", payload)).replay, true);
    await agent.send(
      url + "/finish",
      { ...payload, status: "COMPLETED", result: { ...pass, outcome: "FAIL" } },
      409,
    );
  }
  await t.test("exclusive claim and idempotent retries", run);
  await t.test("validation requires newer evidence", async () => {
    await api.send(path, {
      version: 3,
      note: "now test",
      target: "VALIDATION",
    });
    await api.send(
      path,
      { version: 4, note: "stale result", target: "COMPLETED" },
      409,
    );
    const queued = await queue(),
      job = await claim();
    await api.send("jobs/" + queued.id + "/cancel", {});
    assert.equal(
      (await agent.send("agent/" + job.id + "/beat", { lease: job.lease }))
        .continue,
      false,
    );
    await agent.send(
      "agent/" + job.id + "/finish",
      { lease: job.lease, status: "COMPLETED", result: pass },
      409,
    );
    await run();
    await api.send(path, { version: 4, note: "verified", target: "COMPLETED" });
    await api.send("jobs", { deviceId, kind: "CPU", repairId }, 409);
  });
  await t.test(
    "revocation disables polling and logout invalidates session",
    async () => {
      await api.send(codePath, { action: "revoke" });
      await agent.send("agent/claim", { capabilities: [] }, 401);
      await api.send("logout", {});
      await api.send("state", undefined, 401);
    },
  );
});

test("native and simulated workers are limited to their own queue", async () => {
  const admin = new Api(),
    native = new Api(),
    sim = new Api();
  sim.token = process.env.SIM_KEY!;
  await admin.send("login", {
    name: "admin",
    password: process.env.ADMIN_PASSWORD,
  });
  const d = await admin.send("devices", {
    label: "Protocol " + suffix,
    model: "Test",
  });
  const pair = await admin.send("devices/" + d.id + "/access", {
    action: "pair",
  });
  native.token = (await native.send("agent/pair", pair)).token;
  const job = await admin.send("jobs", { deviceId: d.id, kind: "INVENTORY" });
  const wrongWorker = await sim.send("agent/claim", {
    capabilities: ["INVENTORY"],
  });
  assert.notEqual(wrongWorker?.id, job.id);
  const claimed = await native.send("agent/claim", {
    capabilities: ["INVENTORY"],
  });
  const payload = { lease: claimed.lease, status: "COMPLETED", result: pass };
  await sim.send("agent/" + job.id + "/finish", payload, 409);
  await native.send("agent/" + job.id + "/finish", payload);
  await admin.send("devices/" + d.id + "/access", { action: "revoke" });
});
