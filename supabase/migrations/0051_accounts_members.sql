-- Konton: ett konto är gratis och samlar XP. Det betalda medlemskapet (tier + expiry_date) är en
-- förmån ovanpå och är därför valfritt. Alla ändringar är additiva – befintliga medlemmar behåller
-- sina värden och blir status 'active'.
--
-- Befintliga constraints (kontrollerade mot 0001/0003/0012/0013):
--  - members_tier_check (tier in 'litet','stort') släpper igenom NULL, så det räcker att ta bort NOT NULL.
--  - qr_token är redan unique/not null med default och rörs inte.
--  - email saknade unikt index. Det läggs till nedan (0 dubbletter vid kontrollen), eftersom kopplingen
--    mellan inloggning och medlem sker på e-post och måste ge högst en träff.

alter table public.members
  add column if not exists auth_user_id uuid unique references auth.users (id) on delete set null,
  add column if not exists consent_at timestamptz,
  add column if not exists terms_version text,
  add column if not exists marketing_opt_in boolean not null default false,
  add column if not exists birth_year integer check (birth_year is null or birth_year between 1900 and 2100),
  add column if not exists status text not null default 'active' check (status in ('pending', 'active'));

alter table public.members alter column tier drop not null;

-- E-post lagras alltid i gemener (se webhook, admin och inloggning), men indexet är skiftlägesokänsligt ändå.
create unique index if not exists members_email_lower_key
  on public.members (lower(email))
  where email is not null;

create index if not exists members_phone_idx on public.members (phone) where phone is not null;
