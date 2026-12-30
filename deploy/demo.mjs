// Dedicated portfolio runtime. Never point this at a workshop database.
import { Client } from "pg";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
if (!process.env.DATABASE_URL)
  throw Error("Set DATABASE_URL to a dedicated empty demo database");
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(827498)");
  const { rows } = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public'",
  );
  if (rows.length === 0) {
    await client.query(
      await readFile("prisma/migrations/001_initial/migration.sql", "utf8"),
    );
    await client.query(
      "CREATE TABLE benchos_demo_v1 (created timestamptz DEFAULT now())",
    );
  } else if (!rows.some((r) => r.tablename === "benchos_demo_v1")) {
    throw Error("Refusing a nonempty database without the demo marker");
  }
  await client.query("COMMIT");
} finally {
  await client.end();
}
const port = process.env.PORT || "10000";
Object.assign(process.env, {
  DEMO_ONLY: "true",
  SIM_KEY: randomBytes(32).toString("hex"),
  BIND: "0.0.0.0",
  PORT: port,
  SECURE_COOKIE: "true",
});
await import("./server.mjs");
const worker = spawn(
  "python3",
  ["agent/agent.py", "--simulate", "--server", "http://127.0.0.1:" + port],
  {
    stdio: "inherit",
    env: { PATH: process.env.PATH, SIM_KEY: process.env.SIM_KEY },
  },
);
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
  worker.kill();
});
worker.on("exit", () => {
  if (!stopping) process.exit(1);
});
