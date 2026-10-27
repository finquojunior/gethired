'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/Toaster';

// mode 'login': sign in with a passkey, then go to /app.
// mode 'register': add a passkey for the signed-in user, then refresh.
export default function PasskeyButton({
  mode,
  children,
  ...props
}: { mode: 'login' | 'register' } & React.ComponentProps<typeof Button>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (!browserSupportsWebAuthn()) {
      toast('error', 'This browser doesn’t support passkeys.');
      return;
    }
    setBusy(true);
    try {
      const url = `/api/passkey/${mode}`;
      const opts = await fetch(url);
      const optionsJSON = await opts.json();
      if (!opts.ok) throw new Error(optionsJSON.error ?? 'Something went wrong — try again.');
      const response =
        mode === 'login' ? await startAuthentication({ optionsJSON }) : await startRegistration({ optionsJSON });
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(response),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Something went wrong — try again.');
      if (mode === 'login') {
        window.location.assign('/app');
      } else {
        toast('success', 'Passkey added. Next time, sign in with it instead of your password.');
        router.refresh();
      }
    } catch (err) {
      // the user closing the browser's passkey sheet isn't an error worth shouting about
      const name = (err as Error).name;
      if (name !== 'NotAllowedError' && name !== 'AbortError') {
        toast('error', 
          name === 'InvalidStateError' ? 'This device already has a passkey for your account.' : (err as Error).message
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" onClick={run} disabled={busy} {...props}>
      <KeyRound />
      {busy ? 'Waiting for passkey…' : children}
    </Button>
  );
}
