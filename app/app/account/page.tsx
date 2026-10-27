import Link from 'next/link';
import { q } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { fmtDateTime } from '@/lib/tz';
import Flash from '@/components/Flash';
import PasskeyButton from '@/components/PasskeyButton';
import SubmitButton from '@/components/SubmitButton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { removePasskey } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ ok?: string; setup?: string }> }) {
  const { ok, setup } = await searchParams;
  const user = await currentUser();
  const { rows: passkeys } = await q<{ id: string; created_at: Date; last_used_at: Date | null }>(
    `select id, created_at, last_used_at from public.passkeys where user_id = $1 order by created_at`,
    [user.id]
  );

  return (
    <div>
      <Flash kind="success" message={ok === 'removed' ? 'Passkey removed.' : null} cleanParams={['ok']} />
      <h1 className="track font-display text-3xl font-bold">Your account</h1>

      <section className="mt-10 max-w-2xl">
        <h2 className="font-display text-lg font-semibold">Passkeys</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with your fingerprint, face, or device PIN instead of a password. Add one on each device you use.
        </p>

        {setup && passkeys.length === 0 && (
          <Alert className="mt-4">
            <AlertTitle>Add a passkey to this device</AlertTitle>
            <AlertDescription>
              It takes a few seconds and next time you won’t need your password.{' '}
              <Link href="/app" className="underline">Skip for now</Link>
            </AlertDescription>
          </Alert>
        )}

        {passkeys.length > 0 && (
          <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
            {passkeys.map((k, i) => (
              <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">Passkey {i + 1}</span>
                  <span className="block text-xs text-muted-foreground">
                    Added {fmtDateTime(k.created_at)} ·{' '}
                    {k.last_used_at ? `last used ${fmtDateTime(k.last_used_at)}` : 'not used yet'}
                  </span>
                </span>
                <form action={removePasskey}>
                  <input type="hidden" name="passkeyId" value={k.id} />
                  <SubmitButton variant="outline" size="sm" pendingLabel="Removing…"
                    confirmText="Remove this passkey? The device it’s on won’t be able to sign you in with it any more.">
                    Remove
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}

        <PasskeyButton mode="register" className="mt-4">Add a passkey</PasskeyButton>
      </section>
    </div>
  );
}
