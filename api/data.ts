import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
export const db = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_SIZE ?? 10),
  }),
});
export const uid = () => randomBytes(32).toString("hex");
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function password(value: string, salt = uid()) {
  const key = (await promisify(scrypt)(value, salt, 64)) as Buffer;
  return salt + "." + key.toString("hex");
}
export async function verify(pass: string, stored: string) {
  const computed = await password(pass, stored.split(".")[0]);
  return timingSafeEqual(Buffer.from(computed), Buffer.from(stored));
}
export async function bootstrap() {
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL required");
  if (!(await db.shop.findFirst({ where: { demo: false } }))) {
    const secret = process.env.ADMIN_PASSWORD;
    if (!secret || secret.length < 12)
      throw Error("Set ADMIN_PASSWORD (12+ characters) for first start.");
    await db.shop.create({
      data: {
        users: {
          create: {
            name: "admin",
            password: await password(secret),
            role: "ADMIN",
          },
        },
      },
    });
  }
}
export const deviceFields = {
  id: true,
  label: true,
  model: true,
  lastSeen: true,
  capabilities: true,
  created: true,
};
export const offset = (s: number) => new Date(Date.now() + s * 1000);
export async function demo() {
  const name = "guest-" + uid().slice(0, 16);
  return db.$transaction(
    async (tx) => {
      const shop = await tx.shop.create({
        data: {
          demo: true,
          expires: offset(7200),
          users: { create: { name, role: "DEMO" } },
          parts: {
            create: [
              { sku: "NV-1T", label: "NVMe SSD · 1 TB", stock: 6, cost: 8900 },
              { sku: "DDR5-16", label: "DDR5 · 16 GB", stock: 8, cost: 5500 },
              {
                sku: "PSU-750",
                label: "750 W power supply",
                stock: 2,
                cost: 10900,
              },
            ],
          },
        },
        include: { users: true },
      });
      const names = [
        "Studio PC",
        "ThinkPad T14",
        "Render station",
        "Front desk",
        "Travel laptop",
      ];
      const issues = [
        "Intermittent storage errors",
        "USB adapter drops connection",
        "Restart during rendering",
        "SSD replacement",
        "Battery service",
      ];
      const stages = [
        "REPAIR",
        "DIAGNOSIS",
        "INTAKE",
        "VALIDATION",
        "COMPLETED",
      ];
      for (const [i, label] of names.entries()) {
        const d = await tx.device.create({
          data: {
            shopId: shop.id,
            label,
            model: [
              "Custom desktop",
              "Lenovo Gen 3",
              "Precision 3660",
              "OptiPlex 7000",
              "Latitude 5420",
            ][i],
            lastSeen: offset(0),
            created: offset(-100000 - i * 1200),
          },
        });
        const stage = stages[i],
          at = offset(-1200 - i * 2200);
        const repair = await tx.repair.create({
          data: {
            deviceId: d.id,
            issue: issues[i],
            stage,
            created: offset(-98000 - i * 1200),
            validationAt: i >= 3 ? offset(-6000) : null,
            required: ["SMART"],
            events: {
              create: {
                actor: "Morgan",
                detail: [
                  "Replaced the failing drive. Repeat the storage check.",
                  "Inspect docking station",
                  "Awaiting baseline",
                  "Drive installed. Ready for testing.",
                  "Service completed",
                ][i],
                created: at,
              },
            },
          },
        });
        const fields = {
          Processor: [
            "AMD Ryzen 7 7800X3D",
            "AMD Ryzen 5 PRO",
            "Intel Core i9",
            "Intel Core i5",
            "Intel Core i5",
          ][i],
          Memory: i === 2 ? "64 GB" : "32 GB",
          "Operating system": "Windows 11 Pro",
          Graphics: i === 0 ? "NVIDIA RTX 4070" : "Integrated",
          "Disk 1": "512 GB NVMe",
          BIOS: "UEFI · 1.08",
        };
        const add = async (
          kind: string,
          summary: string,
          metrics: Record<string, string | number>,
          age: number,
          fail = false,
        ) => {
          const samples =
            kind === "CPU"
              ? Array.from({ length: 31 }, (_, second) => ({
                  second,
                  cpu:
                    second < 3
                      ? 13 + second * 5
                      : 86 + Math.round(6 * Math.sin(second * 1.3)),
                  ram: 35 + Math.round(3 * Math.cos(second)),
                  temp: 40 + Math.round(32 * (1 - Math.exp(-second / 7))),
                }))
              : [];
          await tx.job.create({
            data: {
              deviceId: d.id,
              actor: "Morgan",
              repairId: repair.id,
              kind,
              duration: 30,
              status: "COMPLETED",
              attempt: 1,
              created: offset(-age - 31),
              started: offset(-age - 30),
              ended: offset(-age),
              result: {
                version: "1",
                outcome: fail ? "FAIL" : "PASS",
                summary,
                fields: metrics,
              },
              samples,
            },
          });
        };
        await add(
          "INVENTORY",
          "Hardware inventory recorded",
          fields,
          6800 + i * 500,
        );
        if (i === 0 || i === 2)
          await add(
            "CPU",
            "Load completed",
            { "Peak CPU °C": 72, Errors: 0 },
            3600 + i * 2400,
          );
        await add(
          "SMART",
          i === 0
            ? "Drive reported media errors"
            : "No SMART warnings reported",
          {
            "Drive 1": i === 0 ? "512 GB NVMe" : "1 TB NVMe",
            "Media errors": i === 0 ? 14 : 0,
            "Temperature °C": 39,
          },
          i === 0 ? 2000 : 4200 + i * 300,
          i === 0,
        );
      }
      return shop.users[0];
    },
    { timeout: 20000 },
  );
}
export type Tx = Prisma.TransactionClient;
