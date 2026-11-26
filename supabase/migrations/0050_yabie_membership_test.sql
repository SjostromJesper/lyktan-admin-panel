-- MEMBERSHIP TEST (Yabie): en enda rad med den krypterade anslutningen mot Yabie/Backstage.
-- Tokens lagras krypterade (AES-256-GCM, nyckel ur servern) – aldrig i klartext.
-- Testet kan tas bort med: drop table public.yabie_connection;

create table if not exists public.yabie_connection (
  id integer primary key default 1 check (id = 1),
  access_token_enc text,
  refresh_token_enc text,
  expires_at timestamptz,
  scope text,
  client_id text,
  last_login_at timestamptz,
  last_login_attempt_at timestamptz,
  last_refresh_at timestamptz,
  last_fetch_at timestamptz,
  last_error text,
  -- Icke-hemlig info om inloggningen: antal steg, tvåfaktor sedd, refresh_expires_in m.m.
  login_meta jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.yabie_connection enable row level security;

create policy "service_role_full_access" on public.yabie_connection
  for all to service_role using (true) with check (true);
