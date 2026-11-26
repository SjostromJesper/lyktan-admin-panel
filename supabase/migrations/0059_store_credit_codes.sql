-- Store credit kopplat till medlemmar, och koder som medlemmen skapar själv i sin profil.
-- Saldot ligger kvar i store_credit_accounts (samma kassabok som den gamla adminsidan använder);
-- kontot får bara en koppling till medlemmen. Koden är en engångsrabattkod i Shopify (gäller bara i webbshopen).
-- All saldohantering sker i funktioner som låser kontoraden, så att två samtidiga anrop aldrig kan spendera
-- samma saldo två gånger.

-- 1) Koppling mellan saldo och medlem (ett konto per medlem), och mer information i historiken.
alter table public.store_credit_accounts
  add column if not exists member_id uuid unique references public.members (id) on delete set null;

-- 2) Koder som medlemmar skapar av sitt saldo.
create table if not exists public.store_credit_codes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  account_id uuid not null references public.store_credit_accounts (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9-]{8,40}$'),
  amount_kr numeric(10, 2) not null check (amount_kr > 0),
  -- creating = saldot är draget men koden är inte skapad i Shopify än; active = giltig; used = inlöst;
  -- cancelled = avbruten av kunden eller personal (saldot återfört); expired = gick ut oanvänd (saldot återfört)
  status text not null default 'creating' check (status in ('creating', 'active', 'used', 'cancelled', 'expired')),
  shopify_discount_id text,
  expires_at timestamptz not null,
  used_at timestamptz,
  refunded boolean not null default false,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists store_credit_codes_member_idx on public.store_credit_codes (member_id, created_at desc);
create index if not exists store_credit_codes_open_idx on public.store_credit_codes (status) where status in ('creating', 'active');

alter table public.store_credit_transactions
  add column if not exists kind text not null default 'manual' check (kind in ('manual', 'code', 'refund')),
  add column if not exists created_by text,
  add column if not exists code_id uuid references public.store_credit_codes (id) on delete set null;

-- 3) Justera en medlems saldo (personalen). Skapar kontot första gången. Aldrig under 0.
create or replace function public.credit_adjust(p_member uuid, p_delta numeric, p_note text, p_by text)
returns numeric
language plpgsql
as $$
declare
  m public.members;
  a public.store_credit_accounts;
  new_balance numeric;
begin
  if p_delta is null or p_delta = 0 then
    raise exception 'Ange ett belopp som inte är 0';
  end if;

  select * into m from public.members where id = p_member;
  if m.id is null then
    raise exception 'Medlemmen finns inte';
  end if;

  select * into a from public.store_credit_accounts where member_id = p_member for update;
  if a.id is null then
    insert into public.store_credit_accounts (customer_name, balance_kr, member_id)
    values (coalesce(nullif(trim(m.first_name || ' ' || m.last_name), ''), m.email, 'Okänd'), 0, p_member)
    returning * into a;
  end if;

  new_balance := a.balance_kr + p_delta;
  if new_balance < 0 then
    raise exception 'Beloppet överstiger saldot';
  end if;

  update public.store_credit_accounts set balance_kr = new_balance, updated_at = now() where id = a.id;
  insert into public.store_credit_transactions (account_id, amount_kr, note, kind, created_by)
  values (a.id, p_delta, nullif(trim(p_note), ''), 'manual', p_by);

  return new_balance;
end;
$$;

-- 4) Skapa en kod: drar saldot och sparar koden som 'creating'. Anroparen skapar sedan rabattkoden i Shopify
--    och anropar credit_activate_code (eller credit_close_code om Shopify misslyckas, som återför saldot).
create or replace function public.credit_create_code(
  p_member uuid, p_amount numeric, p_code text, p_expires timestamptz,
  p_min numeric, p_daily_cap numeric, p_max_active integer
)
returns jsonb
language plpgsql
as $$
declare
  a public.store_credit_accounts;
  spent_24h numeric;
  open_codes integer;
  new_balance numeric;
  new_id uuid;
begin
  if p_amount is null or p_amount < p_min then
    raise exception 'Minsta belopp är % kr', p_min;
  end if;

  select * into a from public.store_credit_accounts where member_id = p_member for update;
  if a.id is null or a.balance_kr < p_amount then
    raise exception 'Beloppet överstiger ditt saldo';
  end if;

  select coalesce(sum(amount_kr), 0) into spent_24h from public.store_credit_codes
  where member_id = p_member and created_at > now() - interval '24 hours' and status in ('creating', 'active', 'used', 'expired');
  if spent_24h + p_amount > p_daily_cap then
    raise exception 'Du kan skapa koder för högst % kr per dygn', p_daily_cap;
  end if;

  select count(*) into open_codes from public.store_credit_codes where member_id = p_member and status in ('creating', 'active');
  if open_codes >= p_max_active then
    raise exception 'Du har redan % aktiva koder. Använd eller avbryt någon först.', p_max_active;
  end if;

  new_balance := a.balance_kr - p_amount;
  update public.store_credit_accounts set balance_kr = new_balance, updated_at = now() where id = a.id;

  insert into public.store_credit_codes (member_id, account_id, code, amount_kr, expires_at, created_by)
  values (p_member, a.id, p_code, p_amount, p_expires, 'konto')
  returning id into new_id;

  insert into public.store_credit_transactions (account_id, amount_kr, note, kind, code_id, created_by)
  values (a.id, -p_amount, 'Kod ' || p_code, 'code', new_id, 'konto');

  return jsonb_build_object('id', new_id, 'balance', new_balance);
end;
$$;

create or replace function public.credit_activate_code(p_code uuid, p_discount text)
returns void
language sql
as $$
  update public.store_credit_codes set status = 'active', shopify_discount_id = p_discount where id = p_code and status = 'creating'
$$;

-- 5) Stäng en kod: used (inlöst, inget återförs), cancelled eller expired (saldot återförs). Idempotent:
--    en kod som redan är stängd ändras inte och återförs aldrig två gånger.
create or replace function public.credit_close_code(p_code uuid, p_status text, p_refund boolean, p_note text, p_by text)
returns jsonb
language plpgsql
as $$
declare
  c public.store_credit_codes;
  new_balance numeric;
  did_refund boolean := false;
begin
  if p_status not in ('used', 'cancelled', 'expired') then
    raise exception 'Ogiltig status';
  end if;

  select * into c from public.store_credit_codes where id = p_code for update;
  if c.id is null then
    raise exception 'Koden finns inte';
  end if;

  if c.status not in ('creating', 'active') then
    return jsonb_build_object('changed', false, 'status', c.status);
  end if;

  update public.store_credit_codes
  set status = p_status, used_at = case when p_status = 'used' then now() else used_at end
  where id = p_code;

  if p_refund and not c.refunded then
    update public.store_credit_accounts set balance_kr = balance_kr + c.amount_kr, updated_at = now()
    where id = c.account_id returning balance_kr into new_balance;
    update public.store_credit_codes set refunded = true where id = p_code;
    insert into public.store_credit_transactions (account_id, amount_kr, note, kind, code_id, created_by)
    values (c.account_id, c.amount_kr, coalesce(p_note, 'Återförd kod ' || c.code), 'refund', p_code, p_by);
    did_refund := true;
  end if;

  return jsonb_build_object('changed', true, 'status', p_status, 'refunded', did_refund, 'balance', new_balance);
end;
$$;

revoke execute on function public.credit_adjust(uuid, numeric, text, text) from public, anon, authenticated;
revoke execute on function public.credit_create_code(uuid, numeric, text, timestamptz, numeric, numeric, integer) from public, anon, authenticated;
revoke execute on function public.credit_activate_code(uuid, text) from public, anon, authenticated;
revoke execute on function public.credit_close_code(uuid, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.credit_adjust(uuid, numeric, text, text) to service_role;
grant execute on function public.credit_create_code(uuid, numeric, text, timestamptz, numeric, numeric, integer) to service_role;
grant execute on function public.credit_activate_code(uuid, text) to service_role;
grant execute on function public.credit_close_code(uuid, text, boolean, text, text) to service_role;

-- 6) RLS: bara servern skriver. En kund får läsa sina egna koder.
alter table public.store_credit_codes enable row level security;
revoke all on public.store_credit_codes from anon;
revoke insert, update, delete, truncate on public.store_credit_codes from authenticated;

create policy "store_credit_codes_select_own" on public.store_credit_codes
  for select to authenticated
  using (member_id in (select id from public.members where auth_user_id = (select auth.uid())));

create policy "service_role_full_access" on public.store_credit_codes
  for all to service_role using (true) with check (true);

-- 7) Sammanslagning av medlemmar (migration 0058) flyttar nu även store credit: saldo, historik och koder.
--    Har båda ett saldo läggs källans saldo till målets, och historik och koder följer med.
create or replace function public.merge_members(p_source uuid, p_target uuid)
returns jsonb
language plpgsql
as $$
declare
  s public.members;
  t public.members;
  sa public.store_credit_accounts;
  ta public.store_credit_accounts;
  n integer;
  moved jsonb := '{}'::jsonb;
  use_source_membership boolean;
begin
  if p_source = p_target then
    raise exception 'Samma medlem valdes två gånger';
  end if;

  select * into s from public.members where id = p_source for update;
  select * into t from public.members where id = p_target for update;

  if s.id is null or t.id is null then
    raise exception 'Medlemmen finns inte';
  end if;

  if s.auth_user_id is not null and t.auth_user_id is not null then
    raise exception 'Båda medlemmarna har en inloggning och kan inte slås ihop';
  end if;

  delete from public.member_achievements sa2
  using public.member_achievements ta2
  where sa2.member_id = p_source and ta2.member_id = p_target and sa2.achievement_id = ta2.achievement_id;

  delete from public.xp_events se
  using public.xp_events te
  where se.member_id = p_source and te.member_id = p_target
    and se.event_ref is not null and se.event_ref = te.event_ref and se.source = te.source
    and se.source in ('event', 'bonus', 'achievement');

  update public.membership_renewals set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('renewals', n);

  update public.bookings set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('bookings', n);

  update public.xp_events set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('xp_events', n);

  update public.member_achievements set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('achievements', n);

  update public.purchase_lines set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('purchases', n);

  update public.member_scans set member_id = p_target where member_id = p_source;
  get diagnostics n = row_count; moved := moved || jsonb_build_object('scans', n);

  -- Store credit.
  update public.store_credit_codes set member_id = p_target where member_id = p_source;
  select * into sa from public.store_credit_accounts where member_id = p_source for update;
  select * into ta from public.store_credit_accounts where member_id = p_target for update;
  if sa.id is not null then
    if ta.id is null then
      update public.store_credit_accounts set member_id = p_target where id = sa.id;
    else
      update public.store_credit_transactions set account_id = ta.id where account_id = sa.id;
      update public.store_credit_codes set account_id = ta.id where account_id = sa.id;
      update public.store_credit_accounts set balance_kr = balance_kr + sa.balance_kr, updated_at = now() where id = ta.id;
      delete from public.store_credit_accounts where id = sa.id;
    end if;
    moved := moved || jsonb_build_object('store_credit_kr', sa.balance_kr);
  end if;

  update public.members set email = null, auth_user_id = null where id = p_source;

  use_source_membership := s.expiry_date is not null and (t.expiry_date is null or s.expiry_date > t.expiry_date);

  update public.members set
    auth_user_id = coalesce(t.auth_user_id, s.auth_user_id),
    first_name = case when coalesce(t.first_name, '') = '' then s.first_name else t.first_name end,
    last_name = case when coalesce(t.last_name, '') = '' then s.last_name else t.last_name end,
    email = coalesce(t.email, s.email),
    phone = coalesce(t.phone, s.phone),
    age = coalesce(t.age, s.age),
    birth_year = coalesce(t.birth_year, s.birth_year),
    consent_at = coalesce(t.consent_at, s.consent_at),
    terms_version = coalesce(t.terms_version, s.terms_version),
    marketing_opt_in = t.marketing_opt_in or s.marketing_opt_in,
    status = case when t.status = 'active' or s.status = 'active' then 'active' else 'pending' end,
    tier = case when use_source_membership then s.tier else t.tier end,
    expiry_date = case when use_source_membership then s.expiry_date else t.expiry_date end,
    renewed_at = case when use_source_membership then s.renewed_at else t.renewed_at end
  where id = p_target;

  delete from public.members where id = p_source;

  return moved || jsonb_build_object('membership_from_source', use_source_membership);
end;
$$;

revoke execute on function public.merge_members(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_members(uuid, uuid) to service_role;
