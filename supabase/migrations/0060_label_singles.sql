-- Portal 2.0 → Etiketter: kort som läggs upp i webbshoppen direkt från etikettsidan.

-- Vilka kortspel som är giltiga avgörs i appen (shared/utils/cardGames.ts), så nya spel kräver ingen migration.
-- (Referensregistret tcg_cards har fortfarande bara Magic och Pokémon.)
alter table public.scan_items drop constraint if exists scan_items_game_check;

alter table public.scan_items
  -- Sorteringstaggen på etiketten, t.ex. "Orange 3-044": var kortet ligger. Visas vid plockning.
  add column if not exists sort_tag text,
  -- Streckkoden på etiketten (EAN-8).
  add column if not exists label_code text;
