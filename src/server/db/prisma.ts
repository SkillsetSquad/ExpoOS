import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/expoos-client';

const database = globalThis as typeof globalThis & {
  expoosPrisma?: { client: PrismaClient; schema: string };
};

// Each server bundle has its own copy of the generated client, so its classes cannot be compared.
// The field lists match across copies and differ once hot reload brings in a regenerated client.
const schema = JSON.stringify(
  Object.entries(Prisma).filter(([name]) => name.endsWith('ScalarFieldEnum'))
);

const scopedPrisma = new AsyncLocalStorage<PrismaClient>();

function createPrisma(connectionString: string) {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      // The adapter sends and reads timestamps as UTC clock time, so each session must be UTC.
      // Elsewhere, times the database fills in itself read back shifted by its offset.
      onConnect: async (client) => {
        await client.query("SET TIME ZONE 'UTC'");
      }
    })
  });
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
  const cached = database.expoosPrisma;
  if (cached?.schema === schema) return cached.client;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required for database access.');

  const client = createPrisma(connectionString);
  database.expoosPrisma = { client, schema };
  return client;
}
