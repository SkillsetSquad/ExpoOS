import { existsSync } from 'node:fs';
if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL }
});
