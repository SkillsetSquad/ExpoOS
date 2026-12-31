import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/expoos-client';

const database = globalThis as typeof globalThis & { expoosPrisma?: PrismaClient };

const scopedPrisma = new AsyncLocalStorage<PrismaClient>();

function createPrisma(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export async function withPrisma<T>(
  connectionString: string,
  operation: (client: PrismaClient) => Promise<T>
): Promise<T> {
  const client = createPrisma(connectionString);
  try {
    return await scopedPrisma.run(client, () => operation(client));
  } finally {
    await client.$disconnect();
  }
}

export function getPrisma(): PrismaClient {
  const scoped = scopedPrisma.getStore();
  if (scoped) return scoped;
  if (database.expoosPrisma) return database.expoosPrisma;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required for database access.');

  database.expoosPrisma = createPrisma(connectionString);
  return database.expoosPrisma;
}
