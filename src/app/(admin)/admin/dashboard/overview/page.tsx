import Link from 'next/link';
import { requireAccount } from '@/server/admin-session';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';

export default async function Overview() {
  const { user } = await requireAccount();
  return (
    <main className='space-y-6 p-4 md:p-6'>
      <h1 className='text-2xl font-semibold tracking-tight'>Dashboard</h1>
      <Card className='max-w-xl'>
        <CardHeader>
          <CardTitle className='break-words'>Welcome, {user.fullName}</CardTitle>
          <CardDescription className='break-all'>{user.username}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            className={cn(buttonVariants({ variant: 'outline' }))}
            href='/admin/dashboard/account'
          >
            <Icons.lock />
            Account security
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
