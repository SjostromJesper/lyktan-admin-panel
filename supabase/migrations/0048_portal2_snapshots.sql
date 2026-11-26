-- Portal 2.0: små sparade ögonblicksbilder (t.ex. inklistrade One Piece-event från Bandai TCG+).
create table if not exists public.portal2_snapshots (
  key text primary key,
  data jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.portal2_snapshots enable row level security;

create policy "service_role_full_access" on public.portal2_snapshots
  for all to service_role using (true) with check (true);
