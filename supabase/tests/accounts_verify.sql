-- Körs i Supabase SQL-editorn efter migrationerna 0051–0053. Ändrar ingenting (bara select).
-- Förväntat resultat står efter varje fråga.

-- 1) Levelgränser (xpConfig.ts: 50 * L * (L - 1)). Förväntat: 1, 1, 2, 4, 5, 7, 50
select x as xp, public.level_for_xp(x) as level
from unnest(array[0, 99, 100, 999, 1000, 2450, 2000000000]::bigint[]) as x;

-- 2) Skills. Förväntat: 8 rader (magic … rollspel)
select id, name from public.skills order by sort;

-- 3) Befintliga medlemmar är oförändrade och aktiva. Förväntat: pending = 0, antalet = antalet medlemmar
select status, count(*) from public.members group by status;

-- 4) RLS påslaget på alla nya tabeller. Förväntat: true på alla rader
select relname, relrowsecurity
from pg_class
where relnamespace = 'public'::regnamespace
  and relname in ('members', 'skills', 'xp_events', 'purchase_requirements');

-- 5) Policyer. Förväntat: members_select_own, xp_events_select_own, skills_select_all + service_role_full_access
select tablename, policyname, roles
from pg_policies
where tablename in ('members', 'skills', 'xp_events', 'purchase_requirements')
order by tablename, policyname;

-- 6) Vyerna ärver RLS. Förväntat: security_invoker=true på alla tre
select c.relname, c.reloptions
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('member_skill_xp', 'member_skill_levels', 'member_levels');

-- 7) Efter migration 0054: level kommer från köp (skill null), skills från event.
--    Förväntat: kolumnerna member_id, level, level_xp, skills_xp, skills_level_sum
select * from public.member_levels limit 3;
