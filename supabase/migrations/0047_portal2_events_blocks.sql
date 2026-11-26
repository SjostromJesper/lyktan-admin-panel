-- Portal 2.0, fas 2: veckoevent-regler, inställda tillfällen, eventstatus och spärrade bord.
-- Alla ändringar är additiva – inget befintligt innehåll ändras eller tas bort.

-- 1) Veckoevent: fält som designen har men som inte lagras idag.
alter table public.recurring_events
  add column if not exists game text,
  add column if not exists max_seats integer check (max_seats is null or max_seats > 0),
  add column if not exists price_kr integer check (price_kr is null or price_kr >= 0),
  add column if not exists valid_from date,
  add column if not exists valid_to date,
  add column if not exists publish_weeks_ahead integer not null default 2
    check (publish_weeks_ahead between 1 and 8);

alter table public.recurring_events
  drop constraint if exists recurring_events_valid_order;
alter table public.recurring_events
  add constraint recurring_events_valid_order check (valid_to is null or valid_from is null or valid_to >= valid_from);

-- 2) Inställda tillfällen av ett veckoevent (t.ex. jul och nyår).
create table if not exists public.recurring_event_exceptions (
  id uuid primary key default gen_random_uuid(),
  recurring_event_id uuid not null references public.recurring_events(id) on delete cascade,
  event_date date not null,
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (recurring_event_id, event_date)
);

-- 2b) Vilket Shopify-biljettevent som skapats för ett visst tillfälle av ett veckoevent
--     (så att samma tillfälle aldrig skapas två gånger och ändringar hittar rätt produkt).
create table if not exists public.recurring_event_occurrences (
  recurring_event_id uuid not null references public.recurring_events(id) on delete cascade,
  event_date date not null,
  shopify_product_id text not null,
  created_at timestamptz not null default now(),
  primary key (recurring_event_id, event_date)
);

-- 3) Status per event som inte kan utläsas ur Shopify/bokningar: portalregistrering och förlagets event-id.
--    event_key: 's:<produkt-id>:<variant-id>' | 'o:<one_off_event-id>' | 'r:<recurring-id>:<datum>'
create table if not exists public.event_status (
  event_key text primary key,
  portal_registered boolean not null default false,
  portal_name text,
  publisher_event_id text,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- 4) Spärrade bord återanvänder one_off_events, som redan stänger bord i både webbshopens och
--    adminpanelens tillgänglighet. is_block markerar en spärr; den publika etiketten är bara
--    "Spärrat" medan orsaken ligger i note.
alter table public.one_off_events
  add column if not exists is_block boolean not null default false,
  add column if not exists note text,
  add column if not exists created_by text;

alter table public.recurring_event_exceptions enable row level security;
alter table public.event_status enable row level security;
alter table public.recurring_event_occurrences enable row level security;

create policy "service_role_full_access" on public.recurring_event_exceptions
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.event_status
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.recurring_event_occurrences
  for all to service_role using (true) with check (true);
