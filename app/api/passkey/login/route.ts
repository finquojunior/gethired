import { NextResponse, type NextRequest } from 'next/server';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { q } from '@/lib/db';
import { createSession, setWebauthnChallenge, takeWebauthnChallenge, webauthnRp } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { clientIp, rateLimit } from '@/lib/ratelimit';

// Discoverable-credential sign-in: no email first, the browser offers the
// passkeys it holds for this site.
export async function GET(req: NextRequest) {
  const options = await generateAuthenticationOptions({
    rpID: webauthnRp(req.headers).rpID,
    userVerification: 'required',
  });
  await setWebauthnChallenge(options.challenge);
  return NextResponse.json(options);
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!rateLimit(`login:${ip}`, 10, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts — wait 15 minutes and try again.' }, { status: 429 });
  }
  const fail = () => NextResponse.json({ error: 'That passkey isn’t registered here. Sign in with your password.' }, { status: 400 });
  const challenge = await takeWebauthnChallenge();
  const response = await req.json().catch(() => null);
  if (!challenge || typeof response?.id !== 'string') return fail();

  const {
    rows: [pk],
  } = await q<{ user_id: string; public_key: Buffer; counter: string; transports: string[] }>(
    `select k.user_id, k.public_key, k.counter, k.transports
     from public.passkeys k join public.profiles p on p.id = k.user_id
     where k.id = $1`,
    [response.id]
  );
  if (!pk) return fail();

  const { rpID, origin } = webauthnRp(req.headers);
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: response.id,
        publicKey: new Uint8Array(pk.public_key),
        counter: Number(pk.counter),
        transports: pk.transports as never,
      },
    });
  } catch {
    return fail();
  }
  if (!result.verified) return fail();

  await q(`update public.passkeys set counter = $2, last_used_at = now() where id = $1`, [
    response.id,
    result.authenticationInfo.newCounter,
  ]);
  await createSession(pk.user_id);
  await audit(pk.user_id, 'login', 'profile', pk.user_id, { ip, method: 'passkey' });
  return NextResponse.json({ ok: true });
}
