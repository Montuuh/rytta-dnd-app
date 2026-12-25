import { useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { creatureArtQuery, creatureArtUrl } from '@/features/bestiary'
import { combatStateQuery, Token } from '@/features/combat'
import { campaignPackImagesOptions, packImagesOf } from '@/shared/api/pack-images'
import { PackImagesContext } from '@/shared/ui/pack-images-context'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { combatSections, conditionLines, type Line } from '../content'
import { goingOn, type NowPerson } from '../domain/now'
import { AtAGlance } from './at-a-glance'
import { HouseMark, SectionTitle } from './line'
import { readRule } from './open-sheet'
import { useSheetStore } from './store'
import { useFightOnScreen } from './use-table-view'
import { useWording } from './use-wording'
import './now.css'

export type NowProps = {
  userId: string
  campaignId: string
  /** The leaf that scrolls: what grows above the reader is taken back from it. */
  scroller: RefObject<HTMLElement | null>
}

/** More than these are kept behind a button, so that the actions stay near. */
const most = 5
const ruleOf = new Map(
  [...conditionLines, ...combatSections.flatMap(({ lines }) => lines)].map((line) => [
    line.id,
    line,
  ]),
)

/** What is going on in the fight (D7), over the actions. Without a fight it is not there. */
export function Now({ userId, campaignId, scroller }: NowProps) {
  const { leaf, shape } = useSheetStore()
  const { fight, tableView } = useFightOnScreen(userId, campaignId)
  const { data } = useQuery({
    // On the fight's own page this is the very reading of the page.
    ...combatStateQuery(userId, campaignId, fight),
    enabled: shape === 'whole' || leaf === 'combat',
  })
  const people = goingOn(data, { tableView })
  const frame = useRef<HTMLDivElement>(null)
  useStillLeaf(frame, scroller)
  useKeptFocus(frame, scroller)
  return (
    <div ref={frame}>
      {people.length > 0 && (
        <People
          key={data?.encounter?.id}
          people={people}
          campaignId={campaignId}
          userId={userId}
          tableView={tableView}
        />
      )}
    </div>
  )
}

/**
 * Whoever has read past it, or past most of it, goes on reading the same line when it grows or shrinks. The browser's own
 * anchoring is turned off here: Safari has none, and where there is one the leaf would move twice.
 */
function useStillLeaf(
  frame: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
) {
  // Not in the layout phase: the leaf is around this, and is not known yet there.
  useEffect(() => {
    const [el, leaf] = [frame.current, scroller.current]
    if (!el || !leaf) return
    leaf.style.overflowAnchor = 'none'
    let was = el.offsetHeight
    const observer = new ResizeObserver(() => {
      const height = el.offsetHeight
      if (leaf.scrollTop > 0 && leaf.scrollTop >= was / 2) leaf.scrollTop += height - was
      was = height
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      leaf.style.overflowAnchor = ''
    }
  }, [frame, scroller])
}

/** A condition that ends while it has the focus leaves it in the leaf, not at the top of the page. */
function useKeptFocus(
  frame: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
) {
  const held = useRef<Element | null>(null)
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const follow = () => {
      held.current = el.contains(document.activeElement) ? document.activeElement : null
    }
    document.addEventListener('focusin', follow)
    return () => document.removeEventListener('focusin', follow)
  }, [frame])
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return
    held.current = null
    if (document.activeElement === document.body) scroller.current?.focus({ preventScroll: true })
  })
}

type PeopleProps = {
  people: readonly NowPerson[]
  campaignId: string
  userId: string
  tableView: boolean
}
/** The sheet lies outside the campaign: the pictures of its packs come with it. */
function People({ campaignId, userId, tableView, people }: PeopleProps) {
  const packs = useQuery({ ...campaignPackImagesOptions(userId, campaignId), enabled: !tableView })
  return (
    <PackImagesContext value={packImagesOf(packs)}>
      <PeopleList people={people} />
    </PackImagesContext>
  )
}

function PeopleList({ people }: Pick<PeopleProps, 'people'>) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const art = useQuery({
    ...creatureArtQuery(),
    enabled: people.some(({ face }) => face.srd_id !== undefined),
  })
  const packs = useContext(PackImagesContext)
  const { ofClass } = useClassEmblemsFor(useAuth().state.user?.id)
  const picture = ({ face }: NowPerson) => {
    const { srd_id: srd } = face
    return {
      path: face.image_path ?? (srd && packs.creature.get(srd)) ?? null,
      art: srd && art.data?.[srd] ? creatureArtUrl(srd, 'thumb') : null,
    }
  }
  const shown = all ? people : people.slice(0, most)
  return (
    <section className="chs-now">
      <SectionTitle title={t('cheat.now.title')} />
      <ul ref={list}>
        {shown.map((person) => {
          const { id, name, turn, hidden, face } = person
          return (
            <li key={id} className="chs-one">
              <Token
                name={name}
                side={face.kind === 'lair' ? 'lair' : face.side}
                imageKind={face.kind === 'character' ? 'character' : 'creature'}
                {...picture(person)}
                size={36}
                active={turn === 'now'}
                defeated={face.defeated}
                hidden={hidden}
                emblem={face.kind === 'character' ? (ofClass(face.class_key)?.thumb ?? null) : null}
              />
              <div className="chs-one-name">
                <b className="user-copy">{name}</b>
                {turn && <small>{t(turn === 'now' ? 'cheat.now.turn' : 'cheat.now.next')}</small>}
                {hidden && (
                  <small>
                    <EyeOff size={13} aria-hidden="true" /> {t('combat.hidden')}
                  </small>
                )}
              </div>
              <On person={person} />
            </li>
          )
        })}
      </ul>
      {shown.length < people.length && (
        <Button
          variant="subtle"
          className="chs-now-all"
          onClick={() => {
            setAll(true)
            requestAnimationFrame(() =>
              list.current?.children[most]
                ?.querySelector<HTMLElement>('button')
                ?.focus({ preventScroll: true }),
            )
          }}
        >
          {t('cheat.now.all', { count: people.length })}
        </Button>
      )}
    </section>
  )
}

/** What somebody has on them, in the words of Estados; touched, the rule opens whole. */
function On({ person }: { person: NowPerson }) {
  const { t } = useTranslation()
  const { write } = useWording()
  const atAGlance = useContext(AtAGlance)
  const { id, conditions, exhaustion, concentration } = person
  const has = (key: string, name?: (line: Line) => string) => {
    const line = ruleOf.get(key)
    return line ? [{ line, name: name ? name(line) : write(line.name) }] : []
  }
  const lines = [
    ...conditions.flatMap((key) => has(`condition.${key}`)),
    ...(exhaustion > 0
      ? has('condition.exhaustion', (line) => `${write(line.name)} ${exhaustion}`)
      : []),
    ...(concentration
      ? has('rule.concentration', () => t('combat.concentration.on', { spell: concentration }))
      : []),
  ]
  if (lines.length === 0) return null
  return (
    <ul className="chs-on" data-names={atAGlance || undefined}>
      {lines.map(({ line, name }) => {
        // Estados has a line of its own for the same rule, and focus comes back to this one.
        const at = `now.${id}.${line.id}`
        const { entry } = line
        return (
          <li key={line.id}>
            <button
              type="button"
              data-line={at}
              onClick={() => entry && readRule({ entry, line: at })}
            >
              {/* Whole, Estados stands beside it with what each one does. */}
              {atAGlance ? (
                <b>{name}</b>
              ) : (
                <>
                  <b>{name}.</b> {write(line.text)}
                  <HouseMark entry={entry} />
                </>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
