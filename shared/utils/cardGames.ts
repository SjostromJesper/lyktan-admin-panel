// The card games singles can be sold for. Add a game here — no database change is needed.
export const CARD_GAMES = [
  { id: 'mtg', label: 'Magic', shopName: 'Magic: The Gathering', tag: 'magic' },
  { id: 'pokemon', label: 'Pokémon', shopName: 'Pokémon', tag: 'pokemon' },
  { id: 'onepiece', label: 'One Piece', shopName: 'One Piece', tag: 'one-piece' },
  { id: 'riftbound', label: 'Riftbound', shopName: 'Riftbound', tag: 'riftbound' },
  { id: 'cyberpunk', label: 'Cyberpunk', shopName: 'Cyberpunk', tag: 'cyberpunk' }
]

export const CARD_GAME_IDS: string[] = CARD_GAMES.map((g) => g.id)
export const CARD_GAME_LABELS: Record<string, string> = Object.fromEntries(CARD_GAMES.map((g) => [g.id, g.label]))
