-- Portal 2.0: listor med egna inställningar – förbokningar, anmälningar till ligor/event, väntelistor m.m.
-- Allt som skiljer listorna åt är inställningar på listan (betalning, gränser, frågor, datum …).

create table if not exists public.portal2_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'custom' check (kind in ('preorder', 'signup', 'waitlist', 'custom')),
  description text,
  event_date date,
  opens_at date,
  closes_at date,
  uses_payment boolean not null default false,
  price_kr integer check (price_kr is null or price_kr >= 0),
  deposit_kr integer not null default 0 check (deposit_kr >= 0),
  max_per_person integer not null default 1 check (max_per_person > 0),
  total_cap integer check (total_cap is null or total_cap > 0),
  waitlist_when_full boolean not null default false,
  require_phone boolean not null default true,
  require_email boolean not null default false,
  completion_label text not null default 'Klar',
  -- Egna frågor: [{ "key": "f1", "label": "Deck", "type": "text|select|checkbox", "options": ["A","B"], "required": false }]
  fields jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'closed', 'done')),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.portal2_list_entries (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.portal2_lists(id) on delete cascade,
  person_name text not null,
  phone text,
  email text,
  quantity integer not null default 1 check (quantity > 0),
  paid_kr integer not null default 0 check (paid_kr >= 0),
  status text not null default 'registered' check (status in ('registered', 'paid', 'completed', 'cancelled', 'waitlist')),
  answers jsonb not null default '{}'::jsonb,
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists portal2_list_entries_list_idx on public.portal2_list_entries (list_id, created_at);

alter table public.portal2_lists enable row level security;
alter table public.portal2_list_entries enable row level security;

create policy "service_role_full_access" on public.portal2_lists
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.portal2_list_entries
  for all to service_role using (true) with check (true);
