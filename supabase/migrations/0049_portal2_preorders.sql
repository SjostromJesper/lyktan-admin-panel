-- Portal 2.0: förbokningslistor för produkter som säljs fysiskt i butik innan de kommit in
-- (t.ex. en ny Pokémon-produkt), så att kunderna registreras i en lista i stället för i webshoppen.

create table if not exists public.preorder_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  product_note text,
  price_kr integer check (price_kr is null or price_kr >= 0),
  deposit_kr integer not null default 0 check (deposit_kr >= 0),
  max_per_customer integer not null default 2 check (max_per_customer > 0),
  total_cap integer check (total_cap is null or total_cap > 0),
  expected_date date,
  status text not null default 'open' check (status in ('open', 'closed', 'arrived', 'done')),
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.preorder_entries (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.preorder_lists(id) on delete cascade,
  customer_name text not null,
  phone text,
  email text,
  quantity integer not null default 1 check (quantity > 0),
  paid_kr integer not null default 0 check (paid_kr >= 0),
  status text not null default 'reserved' check (status in ('reserved', 'paid', 'picked_up', 'cancelled')),
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  picked_up_at timestamptz
);

create index if not exists preorder_entries_list_idx on public.preorder_entries (list_id, created_at);

alter table public.preorder_lists enable row level security;
alter table public.preorder_entries enable row level security;

create policy "service_role_full_access" on public.preorder_lists
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.preorder_entries
  for all to service_role using (true) with check (true);
