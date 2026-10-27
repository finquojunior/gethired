'use server';

import { redirect } from 'next/navigation';
import { q } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';

export async function removePasskey(formData: FormData) {
  const user = await currentUser();
  const id = String(formData.get('passkeyId') ?? '');
  // scoped to the signed-in user: nobody removes someone else's passkey from here
  await q(`delete from public.passkeys where id = $1 and user_id = $2`, [id, user.id]);
  await audit(user.id, 'remove_passkey', 'profile', user.id);
  redirect('/app/account?ok=removed');
}
