import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';

import AccessAdministration from './access-administration';

export default async function AdminPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.sessionInvalidated || session.user.mustChangePassword) {
    redirect('/login');
  }
  const account = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { username: true, active: true },
  });
  if (!account?.active || account.username !== 'breno.camargo') redirect('/');
  return <AccessAdministration />;
}
