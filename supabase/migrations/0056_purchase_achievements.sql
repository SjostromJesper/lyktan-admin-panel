-- Achievements som räknar köp av en viss produkt eller kategori (t.ex. "köp 1000 Monster").
-- Då måste vi veta vad varje kund köpt, så varje köpt orderrad sparas med produkt, antal och kategorier
-- (kollektioner, produkttyp och taggar vid köptillfället). Räknas från det att tabellen börjar fyllas
-- (webhooken orders/paid); äldre köp räknas inte.

-- 1) Köpta orderrader per medlem.
create table if not exists public.purchase_lines (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  shopify_order_id text not null,
  shopify_line_item_id text not null,
  shopify_product_id text,
  title text not null default '',
  quantity integer not null check (quantity > 0),
  refunded_quantity integer not null default 0 check (refunded_quantity >= 0 and refunded_quantity <= quantity),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  product_type text not null default '',
  vendor text not null default '',
  tags text[] not null default '{}',
  collections text[] not null default '{}',
  purchased_at timestamptz not null default now(),
  unique (shopify_order_id, shopify_line_item_id)
);

create index if not exists purchase_lines_member_idx on public.purchase_lines (member_id);
create index if not exists purchase_lines_member_product_idx on public.purchase_lines (member_id, shopify_product_id);

-- 2) Återbetalningar per orderrad (en rad per återbetalning, så att samma webhook två gånger inte räknas dubbelt).
create table if not exists public.purchase_line_refunds (
  shopify_refund_id text not null,
  shopify_order_id text not null,
  shopify_line_item_id text not null,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  primary key (shopify_refund_id, shopify_line_item_id)
);

-- 3) Achievements: ny regeltyp "purchased" med filter (produkt, kollektion, produkttyp eller tagg) och mått (st eller kronor).
alter table public.achievements
  add column if not exists filter_type text check (filter_type is null or filter_type in ('product', 'collection', 'type', 'tag')),
  add column if not exists filter_value text,
  add column if not exists filter_label text,
  add column if not exists rule_measure text not null default 'units' check (rule_measure in ('units', 'kr'));

alter table public.achievements drop constraint if exists achievements_rule_type_check;
alter table public.achievements
  add constraint achievements_rule_type_check
  check (rule_type is null or rule_type in ('account', 'purchases', 'events', 'event_skills', 'wins', 'level', 'skill_level', 'membership_years', 'purchased'));

alter table public.achievements drop constraint if exists achievements_filter_required;
alter table public.achievements
  add constraint achievements_filter_required
  check (rule_type is distinct from 'purchased' or (filter_type is not null and filter_value is not null and filter_value <> ''));

-- 4) RLS: bara servern skriver. Kunden får läsa sina egna köprader (inget i kundsajten gör det idag).
alter table public.purchase_lines enable row level security;
alter table public.purchase_line_refunds enable row level security;

revoke all on public.purchase_lines, public.purchase_line_refunds from anon;
revoke insert, update, delete, truncate on public.purchase_lines from authenticated;
revoke all on public.purchase_line_refunds from authenticated;

create policy "purchase_lines_select_own" on public.purchase_lines
  for select to authenticated
  using (member_id in (select id from public.members where auth_user_id = (select auth.uid())));

create policy "service_role_full_access" on public.purchase_lines
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.purchase_line_refunds
  for all to service_role using (true) with check (true);
