-- Achievements, spel (skills) och belöningar som data som personalen hanterar i Portal 2.0.
-- Allt är additivt. De sju befintliga achievements läggs in som automatiska regler så att kontosidan
-- beter sig som förut tills något ändras i admin.

-- 1) Spel = skills. Utseende och nyckelord ligger i databasen så att nya spel kan läggas till utan kod.
alter table public.skills
  add column if not exists abbr text not null default '',
  add column if not exists bg text not null default '#F5F3EF',
  add column if not exists fg text not null default '#3E4454',
  -- Ord som pekar ut spelet på produkter och event (taggar matchas helt, titel/tillverkare som delsträng).
  add column if not exists keywords text[] not null default '{}',
  add column if not exists active boolean not null default true;

update public.skills s set abbr = v.abbr, bg = v.bg, fg = v.fg
from (values
  ('magic', 'MTG', '#FDE3D6', '#9A2F00'),
  ('pokemon', 'PKM', '#FFF1C2', '#7A5A00'),
  ('riftbound', 'RB', '#E8DDFB', '#5B2DB0'),
  ('onepiece', 'OP', '#FBDADF', '#9B1C31'),
  ('sorcery', 'SOR', '#DDEFF2', '#185E6B'),
  ('warhammer', 'WH', '#DCE6FB', '#1E4FB8'),
  ('bradspel', 'BRÄ', '#D6F0DF', '#1D5E36'),
  ('rollspel', 'RPG', '#EADCF7', '#6A2FA8')
) as v(id, abbr, bg, fg)
where s.id = v.id and s.abbr = '';

-- 2) Achievements. kind: auto = delas ut av en regel, manual = bara personal delar ut, qr = hämtas via QR-kod.
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  key text unique, -- stabil nyckel för de inbyggda; tom för egna
  name text not null,
  description text not null default '',
  kind text not null default 'auto' check (kind in ('auto', 'manual', 'qr')),
  rule_type text check (rule_type in ('account', 'purchases', 'events', 'event_skills', 'wins', 'level', 'skill_level', 'membership_years')),
  rule_threshold integer check (rule_threshold is null or rule_threshold >= 1),
  rule_skill_id text references public.skills (id) on delete set null,
  -- XP när den delas ut: skill_id null = kontots level.
  reward_xp integer not null default 0 check (reward_xp >= 0),
  reward_skill_id text references public.skills (id) on delete set null,
  hidden boolean not null default false,
  -- Tillfällig: går bara att få inom fönstret (gäller alla sätt att få den).
  available_from timestamptz,
  available_until timestamptz,
  max_awards integer check (max_awards is null or max_awards >= 1),
  active boolean not null default true,
  sort integer not null default 100,
  created_by text,
  created_at timestamptz not null default now(),
  constraint achievements_rule_required check (kind <> 'auto' or rule_type is not null),
  constraint achievements_window_order check (available_until is null or available_from is null or available_until >= available_from)
);

-- 3) QR-koder som delar ut en achievement. Flera koder per achievement (t.ex. en per eventkväll).
create table if not exists public.achievement_codes (
  id uuid primary key default gen_random_uuid(),
  achievement_id uuid not null references public.achievements (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Za-z0-9]{8,32}$'),
  label text not null default '',
  valid_from timestamptz,
  valid_until timestamptz,
  max_uses integer check (max_uses is null or max_uses >= 1),
  uses integer not null default 0,
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists achievement_codes_achievement_idx on public.achievement_codes (achievement_id);

-- 4) Utdelade achievements. En per medlem och achievement.
create table if not exists public.member_achievements (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  achievement_id uuid not null references public.achievements (id) on delete cascade,
  source text not null check (source in ('auto', 'manual', 'qr')),
  code_id uuid references public.achievement_codes (id) on delete set null,
  awarded_by text,
  note text,
  awarded_at timestamptz not null default now(),
  unique (member_id, achievement_id)
);

create index if not exists member_achievements_achievement_idx on public.member_achievements (achievement_id);

-- Belöns-XP för en achievement skrivs en gång per medlem.
create unique index if not exists xp_events_achievement_key
  on public.xp_events (member_id, event_ref)
  where source = 'achievement' and event_ref is not null;

-- 5) Belöningar (upplåsningar). skill_id null = belöning för kontots level (köp).
create table if not exists public.rewards (
  id uuid primary key default gen_random_uuid(),
  skill_id text references public.skills (id) on delete cascade,
  min_level integer not null check (min_level between 1 and 50),
  name text not null,
  description text not null default '',
  -- Valfri koppling till en produkt (köpspärr aktiveras när den delen byggs).
  shopify_product_id text,
  shopify_product_title text,
  active boolean not null default true,
  sort integer not null default 100,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists rewards_skill_idx on public.rewards (skill_id, min_level);

-- 6) De sju befintliga achievements som automatiska regler (samma villkor som tidigare).
insert into public.achievements (key, name, description, kind, rule_type, rule_threshold, sort) values
  ('first_step', 'Första steget', 'Skapa ett konto', 'auto', 'account', null, 10),
  ('first_purchase', 'Första köpet', 'Handla för första gången', 'auto', 'purchases', 1, 20),
  ('regular', 'Stammis', '10 spelkvällar', 'auto', 'events', 10, 30),
  ('winner', 'Vinnare', 'Vinn en turnering', 'auto', 'wins', 1, 40),
  ('collector', 'Samlare', '25 köp', 'auto', 'purchases', 25, 50),
  ('omnivore', 'Allätare', 'Event i 4 olika spel', 'auto', 'event_skills', 4, 60),
  ('veteran', 'Veteran', 'Medlem i ett år', 'auto', 'membership_years', 1, 70)
on conflict (key) do nothing;

alter table public.achievements enable row level security;
alter table public.achievement_codes enable row level security;
alter table public.member_achievements enable row level security;
alter table public.rewards enable row level security;

revoke all on public.achievements, public.achievement_codes, public.rewards from anon, authenticated;
revoke all on public.member_achievements from anon;
revoke insert, update, delete, truncate on public.member_achievements from authenticated;

-- En inloggad kund får bara se sina egna utdelade achievements.
create policy "member_achievements_select_own" on public.member_achievements
  for select to authenticated
  using (member_id in (select id from public.members where auth_user_id = (select auth.uid())));

create policy "service_role_full_access" on public.achievements
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.achievement_codes
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.member_achievements
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.rewards
  for all to service_role using (true) with check (true);
