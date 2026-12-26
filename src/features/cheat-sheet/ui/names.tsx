import { useState, useSyncExternalStore } from 'react'
import { Button, Tabs } from '@mantine/core'
import { Check, PencilLine, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { placeKeys, type PlaceKey } from '../content'
import { createNameDraw, notOn, type DrawnPerson } from '../domain/draw'
import { lengthOf, paperLimit, type Paper } from '../domain/paper'
import { sheetStore } from './store'
import { useWording } from './use-wording'

type Drawn = { place: PlaceKey; six: Partial<Record<PlaceKey, DrawnPerson[]>> }
/**
 * The names on the table while the app is open: closing the sheet to say one of them aloud and
 * opening it again finds the same six. Another campaign starts anew, and so does another account.
 */
type Table = { campaignId: string | null; draw: ReturnType<typeof createNameDraw>; drawn: Drawn }
const newTable = (campaignId: string | null = null): Table => ({
  campaignId,
  draw: createNameDraw(),
  drawn: { place: placeKeys[0]!, six: {} },
})
let table = newTable()
sheetStore.onReset(() => {
  table = newTable()
})
const textOf = (paper: Paper | null) => paper?.get().text ?? ''

function dealt(campaignId: string | null, place: PlaceKey, paper: Paper | null, anew: boolean) {
  if (table.campaignId !== campaignId) table = newTable(campaignId)
  const { six } = table.drawn
  const people = (!anew && six[place]) || table.draw(place, textOf(paper))
  table.drawn = { place, six: { ...six, [place]: people } }
  return table.drawn
}
const never = () => () => {}

/** Six people with a trade (D9), and a way to put one on the paper when there is one. */
export function Names({
  campaignId,
  paper = null,
}: {
  campaignId: string | null
  paper?: Paper | null
}) {
  const { t } = useTranslation()
  const { language } = useWording()
  const [{ place, six }, setDrawn] = useState(() =>
    dealt(
      campaignId,
      table.campaignId === campaignId ? table.drawn.place : placeKeys[0]!,
      paper,
      false,
    ),
  )
  const text = useSyncExternalStore(
    paper?.subscribe ?? never,
    () => textOf(paper),
    () => '',
  )
  const [full, setFull] = useState(false)
  const unwritten = notOn(text)
  const people = six[place] ?? []
  const go = (to: PlaceKey, anew: boolean) => {
    setFull(false)
    setDrawn(dealt(campaignId, to, paper, anew))
  }
  const write = ({ name, trade }: DrawnPerson) => {
    const line = `${name[language]}, ${trade[language]}.`
    const next = text === '' || text.endsWith('\n') ? text + line : `${text}\n${line}`
    const fits = lengthOf(next) <= paperLimit
    setFull(!fits)
    if (fits) paper?.write(next)
  }
  return (
    <section className="chs-section chs-names">
      <div className="chs-names-head">
        <h3 className="chs-section-title">{t('cheat.names.title')}</h3>
        <Button
          variant="subtle"
          leftSection={<RefreshCw size={16} aria-hidden="true" />}
          onClick={() => go(place, true)}
        >
          {t('cheat.names.more')}
        </Button>
      </div>
      <Tabs
        unstyled
        value={place}
        onChange={(to) => {
          const key = placeKeys.find((one) => one === to)
          if (key) go(key, false)
        }}
      >
        <Tabs.List className="chs-places" aria-label={t('cheat.names.from')}>
          {placeKeys.map((key) => (
            <Tabs.Tab key={key} value={key} className="chs-place">
              {t(`cheat.names.${key}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value={place} aria-live="polite">
          <ul className="chs-people">
            {people.map((person) => {
              const { name, trade, g } = person
              const known = { name: name[language] }
              const free = unwritten(name)
              return (
                <li key={name.es}>
                  <span className="chs-person">
                    <b>{known.name}</b> <span>{trade[language]}</span>
                  </span>
                  {paper && (
                    <Button
                      variant="subtle"
                      data-written={free ? undefined : ''}
                      aria-disabled={!free}
                      aria-label={
                        free
                          ? t('cheat.names.writeNamed', known)
                          : t(`cheat.names.writtenNamed.${g}`, known)
                      }
                      leftSection={
                        free ? (
                          <PencilLine size={16} aria-hidden="true" />
                        ) : (
                          <Check size={16} strokeWidth={3} aria-hidden="true" />
                        )
                      }
                      onClick={() => free && write(person)}
                    >
                      {free ? t('cheat.names.write') : t(`cheat.names.written.${g}`)}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
          {people.length === 0 && <p className="chs-away">{t('cheat.names.none')}</p>}
        </Tabs.Panel>
      </Tabs>
      {full && (
        <p className="chs-away" data-trouble="" role="alert">
          {t('cheat.names.full')}
        </p>
      )}
    </section>
  )
}
