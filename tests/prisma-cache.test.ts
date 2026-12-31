import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPrisma } from '@/server/db/prisma';

test('shares one Prisma client per schema and replaces it when the schema changes', async () => {
  const globals = globalThis as typeof globalThis & { expoosPrisma?: unknown };
  const savedClient = globals.expoosPrisma;
  const savedUrl = process.env.DATABASE_URL;
  globals.expoosPrisma = { client: { user: {} }, schema: 'an older schema' };
  process.env.DATABASE_URL = 'postgresql://127.0.0.1:1/expoos_test';
  const client = getPrisma();
  try {
    assert.equal(typeof client.membership.findFirst, 'function');
    assert.equal(getPrisma(), client);
    // Server bundles share the client through this schema key, not through class identity.
    const { schema } = globals.expoosPrisma as { schema: string };
    assert.match(schema, /UserScalarFieldEnum.*twoFactorEnabled/);
  } finally {
    if (savedClient === undefined) delete globals.expoosPrisma;
    else globals.expoosPrisma = savedClient;
    if (savedUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedUrl;
    await client.$disconnect();
  }
});
