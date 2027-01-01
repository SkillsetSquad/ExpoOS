import 'server-only';
import { randomUUID } from 'node:crypto';
import { getPrisma } from '@/server/db/prisma';

const windowMs = 60_000;

/** A fixed one-minute window per key, counted in one statement so parallel requests add up. */
export async function countInWindow(key: string, now = Date.now()) {
  const start = BigInt(now - windowMs);
  const [row] = await getPrisma().$queryRaw<{ count: number; started: bigint }[]>`
    INSERT INTO "RateLimit" AS r (id, key, count, "lastRequest")
    VALUES (${randomUUID()}, ${key}, 1, ${BigInt(now)})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN r."lastRequest" <= ${start} THEN 1 ELSE r.count + 1 END,
      "lastRequest" = CASE WHEN r."lastRequest" <= ${start} THEN ${BigInt(now)} ELSE r."lastRequest" END
    RETURNING count, "lastRequest" AS started`;
  return {
    count: row.count,
    retryAfter: Math.max(1, Math.ceil((Number(row.started) - now + windowMs) / 1000))
  };
}
