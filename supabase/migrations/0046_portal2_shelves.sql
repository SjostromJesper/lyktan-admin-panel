-- Portal 2.0: etikettkod {hyllplan}-{batch}-{löpnummer} (t.ex. 3-044-017) och hyllfärg per bunt.
-- Löpnumret är kortets position i bunten, så bara hylla och buntnummer behöver sparas.

create sequence if not exists public.scan_batch_no_seq;

alter table public.scan_batches
  add column if not exists batch_no integer,
  add column if not exists shelf_color text
    check (shelf_color in ('Orange', 'Blå', 'Grön', 'Lila', 'Gul')),
  add column if not exists shelf_plan integer
    check (shelf_plan between 1 and 9);

-- Befintliga buntar numreras i den ordning de skapades.
with ordered as (
  select id, row_number() over (order by created_at, id) as n
  from public.scan_batches
  where batch_no is null
)
update public.scan_batches b
set batch_no = o.n
from ordered o
where b.id = o.id;

select setval('public.scan_batch_no_seq', coalesce((select max(batch_no) from public.scan_batches), 0) + 1, false);

alter table public.scan_batches
  alter column batch_no set default nextval('public.scan_batch_no_seq');

create unique index if not exists scan_batches_batch_no_idx on public.scan_batches (batch_no);
