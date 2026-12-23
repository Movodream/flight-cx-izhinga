import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { SESSION_COOKIE } from '@izhinga/security';
import { Shell } from '@/components/shell';
import { getAdminFromToken } from '@/lib/auth';
import { getEnv } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

/** Guards every page in the (admin) group. API routes still call requireAdmin on their own. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await getAdminFromToken(token);
  if (!user) redirect('/login');

  return (
    <Shell email={user.email} fixtureMode={getEnv().FIXTURE_MODE}>
      {children}
    </Shell>
  );
}
