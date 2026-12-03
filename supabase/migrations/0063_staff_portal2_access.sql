-- Portal 2.0 öppnas per person med en kryssruta under Personal (bara huvudadmin kan ändra den).
alter table public.staff add column if not exists portal2_access boolean not null default false;
