import type { Job } from "@prisma/client";
import type { Tx } from "./data";
export function assert(
  ok: unknown,
  publicMessage: string,
  status = 400,
): asserts ok {
  if (!ok)
    throw Object.assign(new Error(publicMessage), { status, publicMessage });
}
export async function lockCase(tx: Tx, id: string, shopId: string) {
  await tx.$queryRaw`SELECT id FROM "Repair" WHERE id=${id} FOR UPDATE`;
  return tx.repair.findFirstOrThrow({ where: { id, device: { shopId } } });
}
export function jobView({ lease, ...job }: Job) {
  return job;
}
