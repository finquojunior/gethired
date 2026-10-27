import { NextResponse, type NextRequest } from 'next/server';
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import { q } from '@/lib/db';
import { currentUserOrNull, setWebauthnChallenge, takeWebauthnChallenge, webauthnRp } from '@/lib/auth';
import { audit } from '@/lib/audit';

// A signed-in staff member adds a passkey on the device they're using.
export async function GET(req: NextRequest) {
  const user = await currentUserOrNull();
  if (!user) return NextResponse.json({ error: 'Signed out.' }, { status: 401 });
  const [{ rows: [u] }, { rows: existing }] = await Promise.all([
    q<{ email: string }>(`select email from auth.users where id = $1`, [user.id]),
    q<{ id: string; transports: string[] }>(`select id, transports from public.passkeys where user_id = $1`, [user.id]),
  ]);
  const options = await generateRegistrationOptions({
    rpName: 'gethired',
    rpID: webauthnRp(req.headers).rpID,
    userName: u?.email ?? user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    // one passkey per authenticator; a second device gets its own
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports as never })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await setWebauthnChallenge(options.challenge);
  return NextResponse.json(options);
}

export async function POST(req: NextRequest) {
  const user = await currentUserOrNull();
  if (!user) return NextResponse.json({ error: 'Signed out.' }, { status: 401 });
  const fail = () => NextResponse.json({ error: 'Couldn’t add that passkey — try again.' }, { status: 400 });
  const challenge = await takeWebauthnChallenge();
  const response = await req.json().catch(() => null);
  if (!challenge || !response) return fail();

  const { rpID, origin } = webauthnRp(req.headers);
  let result;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    return fail();
  }
  if (!result.verified) return fail();

  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  await q(
    `insert into public.passkeys (id, user_id, public_key, counter, transports) values ($1, $2, $3, $4, $5)`,
    [id, user.id, Buffer.from(publicKey), counter, transports ?? []]
  );
  await audit(user.id, 'add_passkey', 'profile', user.id);
  return NextResponse.json({ ok: true });
}
