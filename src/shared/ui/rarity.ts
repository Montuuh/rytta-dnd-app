export const rarityOrder = [
  'common',
  'uncommon',
  'rare',
  'very_rare',
  'legendary',
  'artifact',
] as const
export type RarityKey = (typeof rarityOrder)[number]

/**
 * The cut of each stone on a 16-unit square: its outline, then the edges of its table. Every rarity
 * has another outline, from a pebble to a star, so the six are told apart without their colours.
 */
export const gemCuts: Record<RarityKey, { outline: string; facets: string; light: string }> = {
  common: {
    outline: 'M8 2.6a5.4 5.4 0 1 1 0 10.8 5.4 5.4 0 0 1 0-10.8Z',
    facets: '',
    light: 'M3 7.4A5.1 5.1 0 0 1 13 7.4Z',
  },
  uncommon: {
    outline: 'M8 1.4 15 13.8H1Z',
    facets: 'M8 6.6 10.6 11.2H5.4ZM8 1.4v5.2M15 13.8l-4.4-2.6M1 13.8l4.4-2.6',
    light: 'M8 1.4 15 13.8 10.6 11.2 8 6.6 5.4 11.2 1 13.8Z',
  },
  rare: {
    outline: 'M8 .9 15.1 8 8 15.1.9 8Z',
    facets: 'M.9 8h14.2M8 .9 5.2 8 8 15.1 10.8 8Z',
    light: 'M8 .9 15.1 8H.9Z',
  },
  very_rare: {
    outline: 'M5 1h6l4 4v6l-4 4H5l-4-4V5Z',
    facets: 'M6.4 4.4h3.2l2 2v3.2l-2 2H6.4l-2-2V6.4Z',
    light: 'M5 1h6l4 4v3H1V5Z',
  },
  legendary: {
    outline: 'M4 1.6h8L15.4 6 8 15.2.6 6Z',
    facets: 'M.6 6h14.8M4 1.6 5.4 6 8 15.2 10.6 6 12 1.6M5.4 6 8 1.6 10.6 6',
    light: 'M4 1.6h8L15.4 6H.6Z',
  },
  artifact: {
    outline: 'M8 0l2 5.1 4.9-2-2 4.9 2 4.9-4.9-2L8 16l-2-5.1-4.9 2 2-4.9-2-4.9 4.9 2Z',
    facets: 'M8 5.4 10.6 8 8 10.6 5.4 8Z',
    light: 'M8 0l2 5.1 4.9-2-2 4.9H3.1l-2-4.9 4.9 2Z',
  },
}
