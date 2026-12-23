import { describe, expect, it } from 'vitest'
import {
  dmShows,
  file,
  liveRow,
  myRow,
  myShows,
  otherCampaignId,
  shownItems,
  shownRow,
} from './shows.fixture'
import { showReason, tableShowSchema } from './shows'

describe('what the database answers', () => {
  it('joins the kind and its words, and fills the words it does not send', () => {
    const [note, poster] = myShows(
      myRow(),
      myRow({ id: otherCampaignId, kind: 'poster', content: { title: 'Se busca' } }),
    )
    expect(note!.content).toEqual({ kind: 'note', body: 'No bajéis por la escalera.' })
    expect(poster!.content).toEqual({
      kind: 'poster',
      title: 'Se busca',
      who: '',
      body: '',
      reward: '',
      reward_for: '',
      signature: '',
    })
  })
  it('leaves out alone what it cannot read', () => {
    expect(
      myShows(
        myRow({ kind: 'riddle' as never }),
        myRow({ kind: 'picture', content: { title: '' }, picture: null }),
        { id: 'x' },
        null,
        myRow(),
      ),
    ).toHaveLength(1)
    expect(dmShows([liveRow(), liveRow({ picture: null })]).live).toHaveLength(1)
    expect(shownItems(shownRow(), shownRow({ content: 7 as never }))).toHaveLength(1)
  })
  it('reads a table screen with something and with nothing', () => {
    const { id, content, shown_at, until } = myRow()
    const row = { id, kind: 'card', content: { title: 'La cala', ...(content as object) } }
    expect(tableShowSchema.parse(null)).toBeNull()
    expect(
      tableShowSchema.parse({ ...row, picture: file, shown_at, until })?.content,
    ).toMatchObject({ kind: 'card', title: 'La cala' })
  })
  it('names each refusal', () => {
    expect(
      [
        'Forbidden',
        'People changed',
        'Unavailable',
        'Quota exceeded',
        'Too many requests',
        'Request mismatch',
        'Failed to fetch',
      ].map(showReason),
    ).toEqual(['forbidden', 'people', 'gone', 'quota', 'rate', 'unavailable', 'unavailable'])
  })
})
