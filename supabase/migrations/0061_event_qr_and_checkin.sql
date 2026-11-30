-- 1) QR-koder som personalen skapar inför ett event: den som skannar får XP i spelets skill.
--    En gång per konto (xp_events_event_ref_key på event_ref 'qr:<id>' från migration 0058)
--    och bara i 3 timmar efter att koden skapats.
create table if not exists public.xp_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9]{12,32}$'),
  title text not null,
  skill_id text not null references public.skills (id) on delete cascade,
  xp integer not null check (xp between 1 and 10000),
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 hours')
);

create index if not exists xp_codes_created_at_idx on public.xp_codes (created_at desc);

alter table public.xp_codes enable row level security;
revoke all on public.xp_codes from anon, authenticated;

drop policy if exists "service_role_full_access" on public.xp_codes;
create policy "service_role_full_access" on public.xp_codes
  for all to service_role using (true) with check (true);

-- Samma konto får aldrig koden två gånger. Indexet finns redan om migration 0058 är körd.
create unique index if not exists xp_events_event_ref_key
  on public.xp_events (member_id, event_ref)
  where source in ('event', 'bonus') and event_ref is not null;

-- 2) Incheckning: personalen skannar medlemmens QR-kod när sällskapet kommer till sitt bord.
--    Speltiden räknas som bokningens längd.
alter table public.bookings
  add column if not exists checked_in_at timestamptz,
  add column if not exists checked_in_by text;

create index if not exists bookings_checked_in_idx on public.bookings (booking_date desc) where checked_in_at is not null;
