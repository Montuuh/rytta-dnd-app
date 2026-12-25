import type { DmShowsAnswer, MyShowRow, ShownRow } from '@/shared/api/show-functions'
import { dmShowsSchema, myShowsSchema, shownPageSchema, type DmShows } from './shows'

/** Invented rows as the database answers them, read through the same schemas as the app. */
const uuid = (tail: number) => `0f5e3f0e-4a57-4b0a-9a4e-${String(tail).padStart(12, '0')}`
export const campaignId = uuid(1)
export const otherCampaignId = uuid(2)
export const bruna = uuid(11)
export const ilse = uuid(12)
export const tomas = uuid(13)
export const showId = uuid(21)

export const file = {
  full_path: `public/${campaignId}/${uuid(31)}/full.webp`,
  thumb_path: `public/${campaignId}/${uuid(31)}/thumb.webp`,
  width: 1024,
  height: 768,
}

export const myRow = (change: Partial<MyShowRow> = {}): MyShowRow => ({
  id: showId,
  campaign_id: campaignId,
  campaign: 'La Puerta de Sal',
  by: 'Olga',
  kind: 'note',
  content: { body: 'No bajéis por la escalera.' },
  picture: null,
  for_all: false,
  others: [],
  more: 0,
  shown_at: '2026-12-23T20:40:00+00:00',
  until: '2026-12-24T00:40:00+00:00',
  opened: false,
  closed: false,
  ...change,
})
export const myShows = (...rows: unknown[]) =>
  myShowsSchema.parse({ now: '2026-12-23T20:41:00+00:00', shows: rows })

export const player = (user_id: string, name: string | null, change = {}) => ({
  user_id,
  name: null,
  character:
    name === null ? null : { id: user_id.replace('4b0a', '4b0b'), name, class_key: 'wizard' },
  absent: false,
  ...change,
})
export const table = [player(bruna, 'Bruna'), player(ilse, 'Ilse'), player(tomas, 'Tomás')]

export const liveRow = (
  change: Partial<DmShowsAnswer['live'][number]> = {},
): DmShowsAnswer['live'][number] => ({
  id: showId,
  kind: 'picture',
  label: 'Ahogado',
  content: { title: '', alt: '' },
  picture: file,
  for_all: true,
  keep: true,
  shown_at: '2026-12-23T20:40:00+00:00',
  people: [
    { user_id: bruna, state: 'open' },
    { user_id: ilse, state: 'waiting' },
  ],
  ...change,
})
export const dmShows = (live: unknown[], players: unknown[] = table): DmShows =>
  dmShowsSchema.parse({ now: '2026-12-23T20:41:00+00:00', live, players })

export const shownRow = (change: Partial<ShownRow> = {}): ShownRow => ({
  id: showId,
  kind: 'letter',
  content: { greeting: '', body: 'El faro llevará tres noches a oscuras.', signature: '' },
  picture: null,
  by: 'Olga',
  for_all: true,
  keep: true,
  shown_at: '2026-12-23T20:40:00+00:00',
  episode: null,
  others: [],
  more: 0,
  ...change,
})
export const shownItems = (...rows: unknown[]) =>
  shownPageSchema.parse({ items: rows, next_before: null }).items
