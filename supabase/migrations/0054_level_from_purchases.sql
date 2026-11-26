-- Två XP-spår:
--  * KÖP ger kontots level. Köp-XP skrivs utan skill (skill_id null) och räknas i level_xp.
--  * EVENT (deltagande och vinst) ger XP i spelets skill (skill_id satt) och styr skill-levels.
-- Vyn member_levels byts därför från "summa av skill-levels" till kontots level + skill-sammanfattning.
-- Inget data ändras. Befintliga xp_events och vyerna member_skill_xp / member_skill_levels är oförändrade.

drop view if exists public.member_levels;

create view public.member_levels
with (security_invoker = true) as
select
  m.id as member_id,
  public.level_for_xp(coalesce(p.xp, 0)) as level,
  coalesce(p.xp, 0)::bigint as level_xp,
  coalesce(s.xp, 0)::bigint as skills_xp,
  coalesce(s.level_sum, 0)::integer as skills_level_sum
from public.members m
left join (
  select member_id, greatest(sum(xp), 0)::bigint as xp
  from public.xp_events
  where skill_id is null
  group by member_id
) p on p.member_id = m.id
left join (
  select member_id, sum(xp)::bigint as xp, sum(level)::integer as level_sum
  from public.member_skill_levels
  group by member_id
) s on s.member_id = m.id;
