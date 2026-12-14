import { prisma } from "./db";

/**
 * HARD SPEND CAP, stored in the DB so it holds across processes and deploys.
 * 6 video generations (3 per engine) and 20 image generations for the whole session.
 */
export const SPEND_CAPS: Record<string, number> = {
  video: 6,
  "video:happy_wan": 3,
  "video:magi_2": 3,
  "video:seedance": 3,
  image: 20,
};

export class SpendCapError extends Error {
  constructor(public key: string, public cap: number) {
    super(`Spend cap reached for ${key} (${cap}).`);
  }
}

type Tx = Pick<typeof prisma, "$executeRaw" | "$queryRaw">;

/** Atomically reserve one unit on every key, or throw without reserving anything. */
export async function reserveSpend(keys: string[], db: typeof prisma = prisma): Promise<void> {
  await db.$transaction(async (tx) => {
    for (const key of keys) {
      const cap = SPEND_CAPS[key];
      if (cap === undefined) throw new Error(`No cap configured for ${key}`);
      await (tx as unknown as Tx).$executeRaw`INSERT INTO "SpendCounter" ("key","count","updatedAt") VALUES (${key}, 0, now()) ON CONFLICT ("key") DO NOTHING`;
      const rows = await (tx as unknown as Tx).$queryRaw<{ count: number }[]>`
        UPDATE "SpendCounter" SET "count" = "count" + 1, "updatedAt" = now()
        WHERE "key" = ${key} AND "count" < ${cap} RETURNING "count"`;
      if (rows.length === 0) throw new SpendCapError(key, cap);
    }
  });
}

export function videoKeys(engine: string) {
  return ["video", `video:${engine}`];
}

export async function spendStatus() {
  const rows = await prisma.spendCounter.findMany();
  return Object.fromEntries(Object.keys(SPEND_CAPS).map((k) => [k, { used: rows.find((r) => r.key === k)?.count ?? 0, cap: SPEND_CAPS[k] }]));
}
