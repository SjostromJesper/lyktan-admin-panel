-- RLS för konton. En inloggad användare (Supabase Auth) får bara läsa sin egen rad i members och
-- sina egna xp_events, via members.auth_user_id. Allt som skriver går via service role på servern.
-- Kundsajten pratar i praktiken aldrig direkt med Supabase från webbläsaren; policyerna är ett andra lås.

-- Skriv aldrig direkt från anon/authenticated, vilka privilegier tabellerna än fått som standard.
revoke insert, update, delete, truncate on public.members from anon, authenticated;
revoke all on public.xp_events from anon;
revoke insert, update, delete, truncate on public.xp_events from authenticated;
revoke all on public.purchase_requirements from anon, authenticated;
revoke insert, update, delete, truncate on public.skills from anon, authenticated;

create policy "members_select_own" on public.members
  for select to authenticated
  using (auth_user_id = (select auth.uid()));

create policy "xp_events_select_own" on public.xp_events
  for select to authenticated
  using (member_id in (select id from public.members where auth_user_id = (select auth.uid())));

-- Skills är publik information (namn på spelen).
create policy "skills_select_all" on public.skills
  for select to anon, authenticated
  using (true);

create policy "service_role_full_access" on public.skills
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.xp_events
  for all to service_role using (true) with check (true);
create policy "service_role_full_access" on public.purchase_requirements
  for all to service_role using (true) with check (true);
