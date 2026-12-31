import 'server-only';
import { cache } from 'react';
import { connection } from 'next/server';
import { z } from 'zod';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { activeOwner, auditMany, workspaceTransaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { emailAddress, input, organizationSchema } from '@/features/workspace/validation';
import { firstOwnerAuth } from './api/data/provider';

export const needsFirstOwner = cache(async () => {
  await connection();
  return !(await activeOwner(getPrisma()));
});

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(100),
  email: emailAddress,
  password: z.string().min(12, 'Use at least 12 characters for your password.').max(128),
  organizationName: organizationSchema.shape.name
});

export async function createFirstOwner(body: unknown, headers: Headers) {
  const { organizationName: name, ...credentials } = input(signupSchema, body);
  return workspaceTransaction(async (tx) => {
    if (await activeOwner(tx))
      throw new OperationError(
        409,
        'This organization already has an owner. Sign in or use a team invitation.'
      );

    // Claim the singleton organization before creating credentials. If an older setup
    // stopped before enrolling an owner, keep its locale defaults and existing data.
    const organization = await tx.organization.upsert({
      where: { id: organizationId },
      create: { id: organizationId, name, currency: 'USD', timezone: 'UTC' },
      update: { name }
    });
    const existing = await tx.user.findUnique({
      where: { email: credentials.email },
      select: { id: true }
    });
    if (existing) throw new OperationError(409, 'An account already uses this email address.');

    const signup = await firstOwnerAuth(tx).api.signUpEmail({
      body: credentials,
      headers,
      asResponse: true
    });
    if (!signup.ok) throw new Error('Could not create the first owner account.');
    const { user } = (await signup.json()) as { user: { id: string; name: string } };
    const cookies = signup.headers.getSetCookie();
    if (!user?.id || !cookies.length) throw new Error('Could not start the owner session.');

    const member = await tx.membership.create({
      data: { organizationId, userId: user.id, role: 'OWNER' }
    });
    await auditMany(tx, [
      {
        action: 'organization.created',
        actor: user,
        targetLabel: organization.name,
        details: { currency: organization.currency, timezone: organization.timezone }
      },
      {
        action: 'membership.created',
        actor: user,
        targetId: member.id,
        targetLabel: user.name,
        details: { role: 'OWNER' }
      }
    ]);

    const response = Response.json(
      { created: true },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
    for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
    return response;
  });
}
