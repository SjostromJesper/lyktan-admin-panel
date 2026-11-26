-- Kassaköp som personalen registrerar för hand (butiksköp syns inte i Shopify).
-- De sparas som vanliga köprader (purchase_lines) med källa 'kassa', så att achievements på en produkt
-- eller kategori räknar dem, och ger XP till kontots level precis som webbköp.

-- 1) Köprader får en källa och vem som registrerade dem.
alter table public.purchase_lines
  add column if not exists source text not null default 'webb' check (source in ('webb', 'kassa')),
  add column if not exists created_by text;

create index if not exists purchase_lines_kassa_idx on public.purchase_lines (purchased_at desc) where source = 'kassa';

-- 2) Achievements kan räkna på "namnet innehåller" (t.ex. "monster"), så att även produkter som bara
--    säljs i butiken går att räkna.
alter table public.achievements drop constraint if exists achievements_filter_type_check;
alter table public.achievements
  add constraint achievements_filter_type_check
  check (filter_type is null or filter_type in ('product', 'collection', 'type', 'tag', 'title'));

-- 3) Snabbval för butiksprodukter som inte finns i Shopify (namn, standardpris och valfria taggar som
--    kan användas som kategori i achievements).
create table if not exists public.shop_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price_kr numeric(10, 2) check (price_kr is null or price_kr >= 0),
  tags text[] not null default '{}',
  active boolean not null default true,
  sort integer not null default 100,
  created_by text,
  created_at timestamptz not null default now()
);

alter table public.shop_items enable row level security;
revoke all on public.shop_items from anon, authenticated;

create policy "service_role_full_access" on public.shop_items
  for all to service_role using (true) with check (true);
