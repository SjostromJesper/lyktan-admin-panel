-- Egen behörighet för Webshop-ordrar (tidigare delade den "Beställningar").

alter table public.staff
  add column if not exists webshop_orders_access text not null default 'none'
    check (webshop_orders_access in ('none', 'view', 'edit'));

-- Den som redan kunde se/hantera Beställningar behåller sin åtkomst till Webshop-ordrar.
update public.staff set webshop_orders_access = orders_access where webshop_orders_access = 'none' and orders_access <> 'none';
