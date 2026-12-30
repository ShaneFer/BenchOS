import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  db,
  bootstrap,
  password,
  verify,
  digest,
  demo,
  uid,
  offset,
  deviceFields,
} from "./data";
import { checks, transitions, blockers, pending, type Kind } from "../shared";
import { agentRoutes, housekeeping } from "./worker";
import { assert, jobView, lockCase } from "./util";
import path from "node:path";

const demoOnly = process.env.DEMO_ONLY === "true";
export const app = express();
if (demoOnly) {
  app.enable("case sensitive routing");
  if (process.env.RENDER === "true") app.set("trust proxy", 1);
  app.use(
    "/api",
    rateLimit({
      limit: 240,
      windowMs: 60000,
      handler: (_, r) =>
        r.status(429).json({ error: "Wait a minute before retrying." }),
    }),
  );
  app.use("/api/agent", (req, res, next) => {
    if (
      !process.env.SIM_KEY ||
      req.headers.authorization !== "Bearer " + process.env.SIM_KEY ||
      req.path.toLowerCase().startsWith("/pair")
    )
      return res.status(403).json({ error: "Simulation only" });
    next();
  });
  app.post(
    ["/api/login", "/api/password", "/api/users", "/api/devices/:id/access"],
    (_, r) => {
      r.status(403).json({ error: "Simulation only" });
    },
  );
}
app.use(
  helmet({
    strictTransportSecurity:
      process.env.SECURE_COOKIE === "true" ? undefined : false,
    contentSecurityPolicy: {
      directives: { "upgrade-insecure-requests": null },
    },
  }),
);
app.use("/api", express.json({ limit: "512kb" }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method === "POST" &&
    (!req.is("application/json") || req.headers["x-benchos"] !== "1")
  )
    return res.status(403).json({ error: "Missing request headers" });
  next();
});
app.get("/api/health", async (_, res) => {
  await db.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
const authLimit = rateLimit({
  limit: 30,
  windowMs: 60000,
  handler: (_, res) =>
    res.status(429).json({ error: "Please try again later" }),
});
const login = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_.-]{3,36}$/),
  password: z.string().min(12).max(128),
});
async function startSession(res: Response, userId: string) {
  const token = uid();
  await db.session.create({
    data: { token: digest(token), userId, expires: offset(28800) },
  });
  res
    .cookie("bench", token, {
      sameSite: "strict",
      secure: process.env.SECURE_COOKIE === "true",
      httpOnly: true,
      maxAge: 28800000,
    })
    .json({ ok: true });
}
app.post("/api/login", authLimit, async (req, res) => {
  const { name, password: pass } = login.parse(req.body);
  const u = await db.user.findUnique({ where: { name } });
  assert(
    u?.password && (await verify(pass, u.password)),
    "Invalid credentials",
    401,
  );
  await startSession(res, u.id);
});
app.post("/api/demo", authLimit, async (_, res) => {
  assert(process.env.SIM_KEY, "Demo disabled", 403);
  if (demoOnly)
    assert(
      (await db.shop.count({ where: { demo: true } })) < 40,
      "Demo at capacity. Try again later.",
      429,
    );
  await startSession(res, (await demo()).id);
});
app.use("/api/agent", agentRoutes);
app.use(
  "/api",
  rateLimit({
    limit: 360,
    windowMs: 60000,
    handler: (_, r) =>
      r.status(429).json({ error: "Too many requests. Please wait a minute." }),
  }),
);
app.use("/api", async (req, res, next) => {
  const token = digest(
    req.headers.cookie?.match(/(?:^|; *)bench=([a-f0-9]+)/)?.[1] || "",
  );
  const session = await db.session.findUnique({
  where: { token },
  select: {
    expires: true,
    user: {
      select: {
        id: true,
        shopId: true,
        name: true,
        role: true,
      },
    },
  },
});
  assert(session && session.expires > new Date(), "Sign in to continue", 401);
  if (demoOnly) assert(session.user.role === "DEMO", "Simulation only", 403);
  res.locals = { ...session.user, token };
  next();
});
const label = z.string().trim().min(1).max(80),
  detail = z.string().trim().min(1).max(600),
  id = z.string().uuid();
const kind = z.enum(Object.keys(checks) as [Kind, ...Kind[]]);
app.post("/api/logout", async (_, r) => {
  await db.session.deleteMany({ where: { token: r.locals.token } });
  r.clearCookie("bench").json({ ok: true });
});
app.post("/api/users", async (q, r) => {
  assert(r.locals.role === "ADMIN", "Admin only", 403);
  const user = login.parse(q.body);
  await db.user.create({
    data: {
      shopId: r.locals.shopId,
      name: user.name,
      password: await password(user.password),
    },
  });
  r.json({ ok: true });
});
app.post("/api/password", authLimit, async (q, r) => {
  const { oldPassword, newPassword } = z
    .object({
      oldPassword: z.string().max(128),
      newPassword: z.string().min(12).max(128),
    })
    .parse(q.body);
  const user = await db.user.findUniqueOrThrow({ where: { id: r.locals.id } });
  assert(
    user.password && (await verify(oldPassword, user.password)),
    "Check your current password",
    403,
  );
  const hash = await password(newPassword);
  await db.$transaction([
    db.user.update({
      where: { id: user.id, password: user.password },
      data: { password: hash },
    }),
    db.session.deleteMany({
      where: { userId: user.id, token: { not: r.locals.token } },
    }),
  ]);
  r.json({ ok: true });
});
// Telemetry, full PnP inventories and older jobs are fetched on demand.
app.get("/api/state", async (_, r) => {
  const { shopId, name, role } = r.locals;
  const [devices, repairs, jobs, parts] = await Promise.all([
    db.device.findMany({
      where: { shopId },
      select: { ...deviceFields, paired: true },
      orderBy: { created: "desc" },
    }),
    db.repair.findMany({
  where: { device: { shopId } },
  include: {
    events: {
      orderBy: { created: "desc" },
    },
  },
  orderBy: { created: "desc" },
}),
    db.job.findMany({
      where: { device: { shopId } },
      omit: { lease: true, samples: true },
      orderBy: { created: "desc" },
      take: 100,
    }),
    db.part.findMany({
  where: { shopId },
  include: {
    movements: {
      orderBy: { created: "desc" },
      take: 20,
    },
  },
  orderBy: { label: "asc" },
}),
  ]);
  const summaries = jobs.map((j) => ({
    ...j,
    result: j.result
      ? { outcome: (j.result as { outcome: string }).outcome }
      : null,
  }));
  r.json({
    name,
    role,
    devices: devices.map((d) => ({
      ...d,
      paired: !!d.paired || role === "DEMO",
    })),
    repairs,
    jobs: summaries,
    parts,
  });
});
app.get("/api/devices/:id/inventory", async (q, r) => {
  const job = await db.job.findFirst({
    where: {
      deviceId: id.parse(q.params.id),
      device: { shopId: r.locals.shopId },
      kind: "INVENTORY",
      status: "COMPLETED",
    },
    orderBy: { created: "desc" },
    select: { created: true, result: true },
  });
  r.json(job);
});
app.get("/api/jobs", async (q, r) => {
  const params = z
    .object({
      deviceId: id.optional(),
      repairId: id.optional(),
      page: z.coerce.number().int().min(0).max(10000).default(0),
    })
    .parse(q.query);
  const { page, ...filters } = params;
  r.json(
    await db.job.findMany({
      where: { ...filters, device: { shopId: r.locals.shopId } },
      orderBy: [{ created: "desc" }, { id: "desc" }],
      take: 50,
      skip: page * 50,
      omit: { lease: true },
    }),
  );
});
app.get("/api/jobs/:id", async (q, r) => {
  r.json(
    await db.job.findFirstOrThrow({
      where: { id: id.parse(q.params.id), device: { shopId: r.locals.shopId } },
      omit: { lease: true },
    }),
  );
});
app.post("/api/devices", async (q, r) => {
  const data = z.object({ label, model: label }).parse(q.body);
  r.json(
    await db.device.create({
      data: { ...data, shopId: r.locals.shopId },
      select: deviceFields,
    }),
  );
});
app.post("/api/devices/:id/access", async (q, r) => {
  assert(r.locals.role === "ADMIN", "Only admins manage agents", 403);
  const action = z.enum(["pair", "revoke"]).parse(q.body.action);
  const deviceId = id.parse(q.params.id);
  const code = randomBytes(8).toString("hex").toUpperCase();
  await db.$transaction(async (tx) => {
    await tx.device.update({
      where: { id: deviceId, shopId: r.locals.shopId },
      data: {
        paired: null,
        lastSeen: null,
        code: action === "pair" ? digest(code) : null,
        until: offset(300),
      },
    });
    await tx.job.updateMany({
      where: { deviceId, status: { in: pending } },
      data: { status: "CANCELLED", ended: new Date() },
    });
  });
  r.json({ code: action === "pair" ? code : null });
});
app.post("/api/repairs", async (q, r) => {
  const data = z
    .object({
      deviceId: id,
      issue: detail,
      required: z.array(kind).min(1).max(8),
    })
    .parse(q.body);
  await db.device.findFirstOrThrow({
    where: { id: data.deviceId, shopId: r.locals.shopId },
  });
  r.json(
    await db.repair.create({
      data: {
        ...data,
        events: { create: { actor: r.locals.name, detail: "Case opened" } },
      },
    }),
  );
});
app.post("/api/repairs/:id", async (q, r) => {
  const repairId = id.parse(q.params.id);
  const { version, note, target, partId, quantity } = z
    .object({
      version: z.int().nonnegative(),
      note: detail,
      target: label.optional(),
      partId: id.optional(),
      quantity: z.int().min(1).max(999).default(1),
    })
    .parse(q.body);
  const { shopId, name: actor } = r.locals;
  r.json(
    await db.$transaction(async (tx) => {
      const c = await lockCase(tx, repairId, shopId);
      assert(
        c.version === version,
        "Case changed. Reload and review the latest version.",
        409,
      );
      const stage = target || c.stage;
      assert(transitions[c.stage]?.length, "Case is closed", 409);
      assert(
        !target || transitions[c.stage].includes(stage),
        "Invalid transition",
        409,
      );
      assert(!(partId && target), "Record parts separately");
      let message = target ? c.stage + " → " + stage + " · " + note : note;
      if (partId) {
        assert(
          c.stage === "REPAIR",
          "Parts can only be used during repair",
          409,
        );
        const changed = await tx.part.updateMany({
          where: { id: partId, shopId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        assert(changed.count, "Insufficient stock", 409);
        const part = await tx.part.findUniqueOrThrow({ where: { id: partId } });
        message =
          quantity +
          " × " +
          part.label +
          " (" +
          part.sku +
          ") · $" +
          ((quantity * part.cost) / 100).toFixed(2) +
          " · " +
          note;
        await tx.movement.create({
          data: {
            partId,
            delta: -quantity,
            actor,
            detail: "Repair " + repairId + " · " + note,
          },
        });
      }
      if (target && ["COMPLETED", "CANCELLED", "VALIDATION"].includes(target)) {
        const jobs = await tx.job.findMany({
          where: { repairId },
          orderBy: { created: "desc" },
        });
        assert(
          !jobs.some((j) => pending.includes(j.status)),
          "Finish or cancel pending jobs first",
          409,
        );
        if (target === "COMPLETED") {
          const missing = blockers(
            c.required,
            jobs.filter((j) => c.validationAt && j.created >= c.validationAt),
          );
          assert(
            !missing.length,
            "Fresh passing results required for " + missing.join(", "),
            409,
          );
        }
      }
      return tx.repair.update({
        where: { id: repairId, version },
        data: {
          stage,
          validationAt: target === "VALIDATION" ? new Date() : undefined,
          version: { increment: 1 },
          events: { create: { actor, detail: message } },
        },
      });
    }),
  );
});
app.post("/api/parts", async (q, r) => {
  assert(r.locals.role !== "TECH", "Admin only", 403);
  const data = z
    .object({
      sku: label,
      label,
      stock: z.int().min(0).max(100000),
      cost: z.int().min(0).max(100000000),
    })
    .parse(q.body);
  r.json(
    await db.part.create({
      data: {
        ...data,
        shopId: r.locals.shopId,
        movements: {
          create: {
            delta: data.stock,
            actor: r.locals.name,
            detail: "Opening balance",
          },
        },
      },
    }),
  );
});
app.post("/api/parts/:id/restock", async (q, r) => {
  assert(r.locals.role !== "TECH", "Admin only", 403);
  const delta = z.int().min(1).max(10000).parse(q.body.quantity);
  r.json(
    await db.part.update({
      where: { id: id.parse(q.params.id), shopId: r.locals.shopId },
      data: {
        stock: { increment: delta },
        movements: {
          create: { delta, actor: r.locals.name, detail: "Restock" },
        },
      },
    }),
  );
});
app.post("/api/jobs", async (q, r) => {
  const data = z
    .object({
      deviceId: id,
      repairId: id.nullish(),
      kind,
      duration: z
        .union([z.literal(10), z.literal(30), z.literal(60)])
        .default(30),
    })
    .parse(q.body);
  const { shopId, name, role } = r.locals;
  const job = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Device" WHERE id=${data.deviceId} AND "shopId"=${shopId} FOR UPDATE`;
    const d = await tx.device.findFirstOrThrow({
      where: { id: data.deviceId, shopId },
    });
    assert(d.paired || role === "DEMO", "Pair an agent first", 409);
    if (data.repairId) {
      const repair = await lockCase(tx, data.repairId, shopId);
      assert(
        repair.deviceId === data.deviceId && transitions[repair.stage].length,
        "Invalid repair for device",
        409,
      );
    }
    assert(
      (await tx.job.count({
        where: { deviceId: d.id, status: { in: pending } },
      })) < 8,
      "Queue full",
      409,
    );
    return tx.job.create({
      data: { ...data, actor: name, created: new Date() },
    });
  });
  r.json(jobView(job));
});
app.post("/api/jobs/:id/cancel", async (q, r) => {
  const changed = await db.job.updateMany({
    where: {
      id: id.parse(q.params.id),
      device: { shopId: r.locals.shopId },
      status: { in: pending },
    },
    data: { status: "CANCELLED", ended: new Date() },
  });
  assert(changed.count, "Job already finished", 409);
  r.json({ ok: true });
});
app.use("/api", (_, r) => {
  r.status(404).json({ error: "Unknown endpoint" });
});
app.use(express.static("dist"));
app.get("/", (_, r) => r.sendFile(path.resolve("dist/index.html")));
app.use((e: any, _q: Request, r: Response, _n: NextFunction) => {
  const status =
    e instanceof z.ZodError
      ? 400
      : e.code === "P2025"
        ? 404
        : ["P2002", "P2034"].includes(e.code)
          ? 409
          : e.status || 500;
  if (status >= 500) console.error(e.code || e.name);
  r.status(status).json({
    error:
      e.publicMessage ||
      (status === 409
        ? "Duplicate or concurrent change. Refresh the record."
        : status === 404
          ? "Record not found"
          : status === 400
            ? "Invalid request. Check the fields."
            : "Request failed"),
  });
});
if (demoOnly) {
  if (
    !process.env.SIM_KEY ||
    process.env.SIM_KEY.length < 32 ||
    !process.env.DATABASE_URL ||
    (await db.shop.findFirst({ where: { demo: false } }))
  )
    throw Error("Demo requires a dedicated database and worker key");
} else await bootstrap();
const timer = setInterval(
  () => housekeeping().catch((e) => console.error(e.code || e.name)),
  5000,
);
timer.unref();
const server = app.listen(
  Number(process.env.PORT || 8080),
  process.env.BIND || "127.0.0.1",
  () => console.info("BenchOS ready", server.address()),
);
process.on("SIGTERM", () => server.close(() => db.$disconnect()));
