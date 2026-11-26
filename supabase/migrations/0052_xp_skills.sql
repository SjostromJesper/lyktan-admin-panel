-- XP uppdelat i skills. XP sparas som händelser (xp_events) och aldrig bara som en summa.
-- Levelkurvan: xp_for_level(L) = 50 * L * (L - 1), max level 50. Siffrorna finns även i
-- web/shared/utils/xpConfig.ts – ändrar du dem på ett ställe, ändra på båda (se verifieringsskriptet).

-- 1) Skills (fler kan läggas till som rader).
create table if not exists public.skills (
  id text primary key,
  name text not null,
  sort integer not null default 0
);

insert into public.skills (id, name, sort) values
  ('magic', 'Magic', 10),
  ('pokemon', 'Pokémon', 20),
  ('riftbound', 'Riftbound', 30),
  ('onepiece', 'One Piece', 40),
  ('sorcery', 'Sorcery', 50),
  ('warhammer', 'Warhammer', 60),
  ('bradspel', 'Brädspel', 70),
  ('rollspel', 'Rollspel', 80)
on conflict (id) do nothing;

-- 2) XP-händelser. skill_id null = "övrigt" (räknas i total XP men inte i någon level).
--    xp kan vara negativ (retur, rättelse).
create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  skill_id text references public.skills (id),
  source text not null check (source in ('webb', 'kassa', 'event', 'bonus', 'retur', 'achievement')),
  xp integer not null check (xp <> 0),
  shopify_order_id text,
  shopify_line_item_id text,
  event_ref text,
  note text,
  created_by text,
  created_at timestamptz not null default now(),
  constraint xp_events_retur_negative check (source <> 'retur' or xp < 0)
);

create index if not exists xp_events_member_idx on public.xp_events (member_id, created_at desc);
create index if not exists xp_events_member_skill_idx on public.xp_events (member_id, skill_id);

-- En orderrad ger aldrig XP två gånger. event_ref ingår så att samma orderrad kan återbetalas
-- flera gånger (varje återbetalning har sitt eget refund-id i event_ref).
create unique index if not exists xp_events_order_line_key
  on public.xp_events (source, shopify_order_id, coalesce(shopify_line_item_id, ''), coalesce(event_ref, ''))
  where shopify_order_id is not null;

-- 3) Köpspärrar: en produkt kan kräva en viss skill-level.
create table if not exists public.purchase_requirements (
  shopify_product_id text not null,
  skill_id text not null references public.skills (id),
  min_level integer not null check (min_level between 1 and 50),
  created_by text,
  created_at timestamptz not null default now(),
  primary key (shopify_product_id, skill_id)
);

-- 4) Level-funktioner. Samma formel som xpConfig.ts. Heltalsjusteringen i slutet tar bort
--    flyttalsfel precis vid gränserna (t.ex. exakt 1000 XP = level 5).
create or replace function public.xp_for_level(p_level integer)
returns bigint
language sql
immutable
as $$
  select 50::bigint * p_level * (p_level - 1)
$$;

create or replace function public.level_for_xp(p_xp bigint, p_max integer default 50)
returns integer
language plpgsql
immutable
as $$
declare
  v bigint;
  l integer;
begin
  if p_xp is null or p_xp < 0 then
    return 1;
  end if;
  v := least(p_xp, public.xp_for_level(p_max));
  l := greatest(1, floor((1 + sqrt(1 + 4 * v / 50.0)) / 2)::integer);
  while l > 1 and public.xp_for_level(l) > v loop
    l := l - 1;
  end loop;
  while l < p_max and public.xp_for_level(l + 1) <= v loop
    l := l + 1;
  end loop;
  return least(l, p_max);
end;
$$;

-- 5) Vyer. security_invoker gör att RLS för den som frågar gäller även genom vyn
--    (annars körs vyn med ägarens rättigheter och visar allas rader).
--    XP per skill klipps vid 0 – returer kan inte ge negativ level.
create or replace view public.member_skill_xp
with (security_invoker = true) as
select e.member_id, e.skill_id, greatest(sum(e.xp), 0)::bigint as xp
from public.xp_events e
where e.skill_id is not null
group by e.member_id, e.skill_id;

-- Alla skills för varje medlem (0 XP / level 1 om inget är intjänat).
create or replace view public.member_skill_levels
with (security_invoker = true) as
select
  m.id as member_id,
  s.id as skill_id,
  s.name as skill_name,
  s.sort,
  coalesce(x.xp, 0)::bigint as xp,
  public.level_for_xp(coalesce(x.xp, 0)) as level
from public.members m
cross join public.skills s
left join public.member_skill_xp x on x.member_id = m.id and x.skill_id = s.id;

-- Total level = summan av alla skill-levels. Total XP = alla skills plus "övrigt".
create or replace view public.member_levels
with (security_invoker = true) as
select
  l.member_id,
  sum(l.level)::integer as total_level,
  (sum(l.xp) + coalesce(o.xp, 0))::bigint as total_xp
from public.member_skill_levels l
left join (
  select member_id, greatest(sum(xp), 0)::bigint as xp
  from public.xp_events
  where skill_id is null
  group by member_id
) o on o.member_id = l.member_id
group by l.member_id, o.xp;

alter table public.skills enable row level security;
alter table public.xp_events enable row level security;
alter table public.purchase_requirements enable row level security;
