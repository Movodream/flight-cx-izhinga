import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE } from '@izhinga/security';

export const dynamic = 'force-dynamic';

/** The console has no public page: signed-in people go to the dashboard, everyone else to sign in. */
export default async function HomePage() {
  const hasSession = Boolean((await cookies()).get(SESSION_COOKIE)?.value);
  redirect(hasSession ? '/dashboard' : '/login');
}
