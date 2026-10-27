-- WebAuthn passkeys for staff sign-in (the app's own auth, not Supabase Auth).
-- One row per registered credential; removing the person cascades.
create table public.passkeys (
  id text primary key, -- credential id, base64url
  user_id uuid not null references public.profiles (id) on delete cascade,
  public_key bytea not null,
  counter bigint not null default 0,
  transports text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index passkeys_user_id_idx on public.passkeys (user_id);
alter table public.passkeys enable row level security;
