-- Fas 7: adminverktyg för konton.
--  1) Event-XP skrivs en gång per medlem och event (deltagande och vinst).
--  2) De åtta inbyggda spelen får nyckelord så att adminpanelen kan föreslå rätt spel utifrån ett eventnamn.
--  3) merge_members: slår ihop två medlemsrader (t.ex. ett gammalt medlemskap och ett nytt konto) i en transaktion.

-- 1) Samma medlem kan inte få deltagande- eller vinst-XP två gånger för samma event.
create unique index if not exists xp_events_event_ref_key
  on public.xp_events (member_id, event_ref)
  where source in ('event', 'bonus') and event_ref is not null;

-- 2) Nyckelord för de inbyggda spelen (bara där inga nyckelord är satta än).
update public.skills s set keywords = v.keywords
from (values
  ('magic', array['magic', 'mtg', 'magic the gathering', 'commander', 'friday night magic', 'fnm']),
  ('pokemon', array['pokemon', 'pokémon']),
  ('riftbound', array['riftbound', 'nexus night']),
  ('onepiece', array['one piece']),
  ('sorcery', array['sorcery']),
  ('warhammer', array['warhammer', 'kill team', 'age of sigmar', '40k', 'horus heresy']),
  ('bradspel', array['brädspel', 'sällskapsspel']),
  ('rollspel', array['rollspel', 'd&d', 'dungeons & dragons', 'pathfinder'])
) as v(id, keywords)
where s.id = v.id and cardinality(s.keywords) = 0;

-- 3) Slå ihop två medlemmar. Källan försvinner och allt den ägde flyttas till målet.
--    Målets egna värden vinner; saknas något tas det från källan. Medlemskapet (nivå och slutdatum) tas
--    från den av raderna som gäller längst. Målets QR-kod behålls.
create or replace function public.merge_members(p_source uuid, p_target uuid)
returns jsonb
language plpgsql
as $$
declare
  s public.members;
  t public.members;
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

  -- Dubbletter som annars bryter unika index: målets rader behålls, källans motsvarigheter tas bort.
  delete from public.member_achievements sa
  using public.member_achievements ta
  where sa.member_id = p_source and ta.member_id = p_target and sa.achievement_id = ta.achievement_id;

  delete from public.xp_events se
  using public.xp_events te
  where se.member_id = p_source and te.member_id = p_target
    and se.event_ref is not null and se.event_ref = te.event_ref and se.source = te.source
    and se.source in ('event', 'bonus', 'achievement');

  -- Flytta allt som hör till källan.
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

  -- Släpp källans unika värden (e-post, telefon-index, inloggning) innan målet får dem.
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
