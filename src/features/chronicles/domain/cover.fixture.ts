/**
 * Which chapter "La última vez" reads, case by case. `lastTold` and the server's
 * `private.chronicle_last_told` answer the same over these: `told` is the index of the chapter.
 * No imports: the database tests read this file too.
 */
type Tellable = { episode: number | null; position: number; summary: string }
const chapter = (episode: number | null, position: number, summary = 'Told.'): Tellable => ({
  episode,
  position,
  summary,
})
export const lastToldCases: { name: string; chapters: Tellable[]; told: number | null }[] = [
  { name: 'an empty book', chapters: [], told: null },
  { name: 'no summary yet', chapters: [chapter(1, 1, ''), chapter(2, 2, '')], told: null },
  { name: 'a summary of spaces', chapters: [chapter(1, 1), chapter(2, 2, '  \n ')], told: 0 },
  { name: 'one summary', chapters: [chapter(1, 1)], told: 0 },
  { name: 'the highest episode', chapters: [chapter(1, 1), chapter(3, 2), chapter(2, 3)], told: 1 },
  { name: 'the last episode untold', chapters: [chapter(2, 1), chapter(3, 2, '')], told: 0 },
  { name: 'two chapters of one episode', chapters: [chapter(3, 5), chapter(3, 4)], told: 0 },
  { name: 'a chapter with no episode after', chapters: [chapter(1, 1), chapter(null, 9)], told: 0 },
  {
    name: 'only chapters with no episode',
    chapters: [chapter(null, 2), chapter(null, 7)],
    told: 1,
  },
  {
    name: 'a second chapter of the episode with no summary',
    chapters: [chapter(4, 1), chapter(4, 2, ''), chapter(null, 3)],
    told: 0,
  },
]
