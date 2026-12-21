import type { Page } from '@playwright/test'
import { fact, person, picture, chronicleServer } from './chronicles.ts'
import { bookServer, dm, p, player, text, vera } from './chronicles-book.ts'
import { mapServer } from './chronicles-map.ts'

// RYT-258: whole campaigns for the cover of Crónicas, on the chronicle, book and map servers. The
// story, its people and its places are invented for these tests.
const uuid = (prefix: string, n: number) =>
  `${prefix}000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const coverChapterId = (episode: number) => uuid('75', 100 + episode)
export const coverPictureId = (episode: number) => uuid('73', 100 + episode)
export const coverPersonId = (n: number) => uuid('70', 100 + n)
export const coverPartIds = [uuid('76', 101), uuid('76', 102)] as const

/** Title, date and summary of each episode, in the order they were played. */
export const nineEpisodes: readonly (readonly [string, string, string])[] = [
  [
    'La posada sin puerta',
    '2026-08-07',
    'Llegamos a una posada con ventanas y sin puerta. Dentro cenaban seis viajeros que llevaban allí un invierno entero, convencidos de haber entrado esa misma tarde.',
  ],
  [
    'El relojero sordo',
    '2026-08-21',
    'El relojero del valle repara relojes que no oye. Uno de ellos atrasaba la aldea entera, y lo cambiamos por el de la torre antes del amanecer.',
  ],
  [
    'Nieve en julio',
    '2026-09-04',
    'Nevó sobre el trigo y nadie se extrañó. Seguimos el frío hasta un pozo cegado con campanas, y al sacar la primera volvió el verano a medio valle.',
  ],
  [
    'La feria de los nombres',
    '2026-09-18',
    'En la feria se compran nombres usados. Vendimos uno que no era nuestro y ahora su dueño nos escribe cartas muy corteses.',
  ],
  [
    'Bajo el molino',
    '2026-10-02',
    'El molino molía de noche sin grano. Debajo había una biblioteca y una bibliotecaria de piedra que presta libros a cambio de recuerdos.',
  ],
  [
    'Doce faroles',
    '2026-10-16',
    'Encendimos once faroles en el puente. El duodécimo ya estaba encendido, y quien lo sostenía nos llamó por el nombre que vendimos en la feria.',
  ],
  [
    'La carta del norte',
    '2026-10-30',
    'La última carta traía un mapa y una disculpa. El mapa termina donde empieza nuestra posada, y la disculpa está fechada dentro de tres años.',
  ],
  [
    'El invierno prestado',
    '2026-11-13',
    'Devolvimos el invierno a su sitio y faltaban dos semanas. Alguien las gasta poco a poco en una habitación cerrada de la posada.',
  ],
  [
    'La puerta que faltaba',
    '2026-11-27',
    'La puerta de la posada estaba en el fondo del pozo, con la llave puesta. Al abrirla vimos el comedor vacío y, sobre la mesa, seis platos todavía calientes y uno más con nuestro nombre.',
  ],
]

const lands = ['El valle', 'La posada', 'La feria', 'El norte', 'El molino', 'El puente']
const firstNames =
  'Aldara Benzo Cira Dovel Elmo Fara Gildo Hebra Irune Jacobo Katia Lomo Mirta Nuño Odela Pardo Quela'.split(
    ' ',
  )
const byNames = ['de la Vela', 'Trescampanas', 'el Tejo']

/** 51 people in six places: 48 in sight, two of the DM alone and one archived. */
const people = firstNames.flatMap((name, i) =>
  byNames.map((by, j) => {
    const n = i * byNames.length + j
    return person(coverPersonId(n), `${name} ${by}`, {
      place: lands[n % lands.length]!,
      faction: n % 4 ? '' : 'Los del puente',
      role: n % 5 ? '' : 'Viajera del invierno',
      first_episode: 1 + (n % 9),
      dm_only: n === 7 || n === 23,
      archived: n === 40,
    })
  }),
)
const day = (date: string, hour = 23) => `${date}T${hour}:00:00Z`

const pictures = nineEpisodes.flatMap(([title, date], i) =>
  // Two episodes keep no picture, so the thread is seen with and without one.
  i === 3 || i === 6
    ? []
    : [
        picture(coverPictureId(i + 1), {
          episode: i + 1,
          caption: title,
          people: [coverPersonId(i)],
          created_at: day(date, 22),
          updated_at: day(date, 22),
        }),
      ],
)
const tellers = [player, vera, dm]
const chapters = nineEpisodes.map(([title, date, summary], i) => ({
  id: coverChapterId(i + 1),
  // Part one opens the book, part two starts with episode 5.
  position: i < 4 ? i + 2 : i + 3,
  episode: i + 1,
  title,
  summary,
  cover_id: pictures.some((x) => x.id === coverPictureId(i + 1)) ? coverPictureId(i + 1) : null,
  body: { type: 'doc' as const, content: [p(`cover00${i + 1}`, text(`${summary} Y así fue.`))] },
  revision: 2,
  authors: i % 2 ? [tellers[i % 3]!, dm] : [tellers[i % 3]!],
  updated_by: tellers[i % 3]!,
  created_at: day(date),
  updated_at: day(date),
}))
const parts = [
  { id: coverPartIds[0], title: 'El valle', position: 1 },
  { id: coverPartIds[1], title: 'El puente', position: 6 },
]
const episodeRow = (number: number, title: string, played_on: string | null) => ({
  id: uuid('74', 100 + number),
  number,
  title,
  played_on,
  revision: 1,
})

/** `count` episodes told in one summary each, without a chapter's text (a hundred, for the fold). */
const summariesOnly = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const [title, , summary] = nineEpisodes[i % nineEpisodes.length]!
    const date = new Date(Date.UTC(2023, 0, 6 + i * 14)).toISOString().slice(0, 10)
    return { number: i + 1, title: i < 9 ? title : `${title}, ${i + 1}`, summary, date }
  })

export type CoverCampaign =
  | 'nine' // nine written episodes in two parts, 51 people, pictures and threads
  | 'new' // nothing yet
  | { summaries: number } // that many episodes, told by their summary alone

/**
 * Installs one campaign's chronicle, book and map on a page (call `identityFixture` first) and
 * returns the servers. `install` puts the same campaign on a second page, for what one person sees
 * after another one writes.
 */
export async function coverCampaign(
  page: Page,
  options: {
    campaign?: CoverCampaign
    dm?: boolean
    /** By default nine episodes were there before the cover, and the others grow. */
    shelf?: 'existing' | 'grows' | 'missing'
    recap?: { text: string; newer?: boolean }
    /** Crónicas is off for this reader. */
    outside?: boolean
  } = {},
) {
  const { campaign = 'nine', dm: isDm = false, recap, outside } = options
  const nine = campaign === 'nine'
  const told = typeof campaign === 'object' ? summariesOnly(campaign.summaries) : []
  const map = mapServer({ dm: isDm, empty: true })
  Object.assign(map.data, { stickies: [], zones: [], plots: [], threads: nine ? threads(map) : [] })
  const chronicle: ReturnType<typeof chronicleServer> = chronicleServer({
    dm: isDm,
    shelf: options.shelf ?? (nine ? 'existing' : 'grows'),
    book: () => book.told(),
    threads: () => map.data.threads.length,
    campaign: nine
      ? {
          people,
          facts: people.map((who) => fact(who.id, { dm_only: who.dm_only })),
          pictures,
          episodes: nineEpisodes.map(([title, date], i) => episodeRow(i + 1, title, date)),
        }
      : { episodes: told.map((e) => episodeRow(e.number, e.title, e.date)) },
  })
  const book: ReturnType<typeof bookServer> = bookServer({
    dm: isDm,
    recap,
    outside,
    pictures: () => chronicle.pictures(),
    onEpisode: chronicle.nameEpisode,
    playedOn: (episode) =>
      chronicle.episodes().find((e) => e.number === episode)?.played_on ?? null,
    book: nine
      ? { chapters, parts }
      : {
          chapters: told.map((e) => ({
            id: coverChapterId(e.number),
            position: e.number,
            episode: e.number,
            title: e.title,
            summary: e.summary,
            authors: [tellers[e.number % 3]!],
            created_at: day(e.date),
            updated_at: day(e.date),
          })),
        },
  })
  const install = async (target: Page) => {
    await chronicle.install(target)
    await book.install(target)
    await map.install(target)
  }
  await install(page)
  return { chronicle, book, map, install }
}

/** Thirty threads between people everyone sees. */
function threads(map: ReturnType<typeof mapServer>) {
  const [sample] = map.data.threads
  const seen = people.filter((who) => !who.dm_only && !who.archived)
  return Array.from({ length: 30 }, (_, i) => ({
    ...sample!,
    id: uuid('77', 100 + i),
    from_person: seen[i]!.id,
    to_person: seen[(i * 7 + 11) % seen.length]!.id,
    kind_id: map.data.kinds[i % map.data.kinds.length]!.id,
    motive: '',
    from_episode: 1 + (i % 9),
    until_episode: null,
  })).filter((line) => line.from_person !== line.to_person)
}
