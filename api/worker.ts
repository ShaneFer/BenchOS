import { Router } from "express";
import { z } from "zod";
import { db, uid, digest, offset } from "./data";
import { assert } from "./util";
import { rateLimit } from "express-rate-limit";
import { isDeepStrictEqual } from "node:util";
export const agentRoutes = Router();
const sample = z.object({
  second: z.number().min(0).max(600),
  cpu: z.number().min(0).max(100),
  ram: z.number().min(0).max(100),
  temp: z.number().optional(),
  gpu: z.number().optional(),
});
const result = z.object({
  version: z.string().max(48),
  outcome: z.enum(["PASS", "FAIL", "UNSUPPORTED", "INCONCLUSIVE"]),
  summary: z.string().max(500),
  fields: z.record(
    z.string().max(160),
    z.union([z.number(), z.string().max(500), z.boolean()]),
  ),
});
agentRoutes.post(
  "/pair",
  rateLimit({ limit: 30, windowMs: 60000 }),
  async (q, r) => {
    const code = z.string().length(16).parse(q.body.code).toUpperCase();
    const token = uid();
    const change = await db.device.updateMany({
      where: {
        code: digest(code),
        until: { gt: new Date() },
        shop: { demo: false },
      },
      data: {
        paired: digest(token),
        code: null,
        until: null,
        lastSeen: new Date(),
      },
    });
    assert(change.count, "Invalid or expired code", 403);
    r.json({ token });
  },
);
agentRoutes.use(async (q, r, next) => {
  const token = q.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  assert(token, "Agent credential required", 401);
  if (process.env.SIM_KEY && token === process.env.SIM_KEY) r.locals.sim = true;
  else {
    const device = await db.device.findUnique({
      where: { paired: digest(token) },
    });
    assert(device, "Revoked or invalid agent", 401);
    r.locals.deviceId = device.id;
    r.locals.paired = device.paired;
  }
  next();
});
agentRoutes.post("/claim", async (q, r) => {
  const { sim, deviceId } = r.locals;
  const capabilities = z
    .array(z.string().max(40))
    .max(24)
    .parse(q.body.capabilities);
  if (!sim)
    await db.device.update({
      where: { id: deviceId, paired: r.locals.paired },
      data: { lastSeen: new Date(), capabilities },
    });
  const scope = sim
    ? { shop: { demo: true, expires: { gt: new Date() } } }
    : { id: deviceId, paired: r.locals.paired };
  const job = await db.job.findFirst({
    where: {
      status: "QUEUED",
      device: { ...scope, jobs: { none: { status: "RUNNING" } } },
    },
    orderBy: { created: "asc" },
  });
  if (!job) {
    r.json(null);
    return;
  }
  const lease = uid();
  const claim = await db.job.updateMany({
    where: { id: job.id, status: "QUEUED", device: scope },
    data: {
      lease: digest(lease),
      attempt: { increment: 1 },
      status: "RUNNING",
      started: new Date(),
      deadline: offset(25),
      samples: [],
    },
  });
  r.json(
    claim.count
      ? { id: job.id, lease, kind: job.kind, duration: job.duration }
      : null,
  );
});
agentRoutes.post("/:id/:operation", async (q, r) => {
  const { sim, deviceId } = r.locals;
  const id = z.string().uuid().parse(q.params.id);
  const lease = digest(z.string().length(64).parse(q.body.lease));
  const samples = z
    .array(sample)
    .max(180)
    .parse(q.body.samples ?? []);
  const where = {
    id,
    lease,
    device: sim
      ? { shop: { demo: true } }
      : { id: deviceId, paired: r.locals.paired },
  };
  const active = { ...where, status: "RUNNING", deadline: { gt: new Date() } };
  if (q.params.operation === "beat") {
    const update = await db.job.updateMany({
      where: active,
      data: { samples, deadline: offset(25) },
    });
    if (update.count && !sim)
      await db.device.updateMany({
        where: { id: deviceId, paired: r.locals.paired },
        data: { lastSeen: new Date() },
      });
    r.json({ continue: update.count === 1 });
    return;
  }
  assert(q.params.operation === "finish", "Unknown agent operation");
  const data = result.parse(q.body.result);
  const status = z
    .enum(["COMPLETED", "FAILED", "CANCELLED"])
    .parse(q.body.status);
  assert(status === "COMPLETED" || data.outcome !== "PASS", "Invalid outcome");
  const changed = await db.job.updateMany({
    where: active,
    data: { samples, status, result: data, ended: new Date() },
  });
  if (!changed.count) {
    const old = await db.job.findFirst({ where });
    assert(
      old &&
        old.status === status &&
        isDeepStrictEqual(old.result, data) &&
        isDeepStrictEqual(old.samples, samples),
      "Stale lease or conflicting result",
      409,
    );
  }
  r.json({ accepted: true, replay: !changed.count });
});
export async function housekeeping() {
  const now = new Date();
  await db.job.updateMany({
    where: {
      status: "RUNNING",
      deadline: { lt: now },
      kind: {
        in: ["INVENTORY", "DEVICES", "SMART", "SENSORS", "GPU", "SELFTEST"],
      },
      attempt: { lt: 2 },
    },
    data: { status: "QUEUED", lease: null, deadline: null },
  });
  await db.job.updateMany({
    where: {
      OR: [
        { status: "RUNNING", deadline: { lt: now } },
        { status: "QUEUED", created: { lt: offset(-900) } },
      ],
    },
    data: { status: "TIMED_OUT", ended: now },
  });
  await db.session.deleteMany({ where: { expires: { lt: now } } });
  await db.shop.deleteMany({ where: { demo: true, expires: { lt: now } } });
}
