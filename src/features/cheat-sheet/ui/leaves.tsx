import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useReducedMotion } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'
import {
  combatSections,
  conditionLines,
  damageByLevel,
  innPrices,
  objectArmor,
  objectHitPoints,
  roadSections,
  sortedByName,
} from '../content'
import { leafKeys, type LeafKey } from '../domain/leaves'
import { LeafMine } from './leaf-mine'
import { Lines, LineSection } from './line'
import { Now } from './now'
import { panelId, tabId } from './panel-ids'
import { Party } from './party'
import { useSheetPlace } from './place'
import { Hinges } from './sheet-parts'
import { sheetStore, useSheetStore, type OpenRule } from './store'
import { Difficulties, PaceSection, PairsSection, TableSection } from './tables'
import { useWording } from './use-wording'
import { WholeRule } from './whole-rule'
import './leaves.css'

type LeafProps = { active: boolean; scroller: RefObject<HTMLElement | null> }

function CombatLeaf({ scroller }: LeafProps) {
  const { language } = useWording()
  const { userId, campaignId } = useSheetPlace()
  return (
    <>
      {Now && userId && campaignId && (
        <Now userId={userId} campaignId={campaignId} scroller={scroller} />
      )}
      {combatSections.map((section) => (
        <LineSection
          key={section.id}
          section={
            section.id === 'actions'
              ? { ...section, lines: sortedByName(section.lines, language) }
              : section
          }
        />
      ))}
    </>
  )
}

function ConditionsLeaf() {
  const { language } = useWording()
  return <Lines lines={sortedByName(conditionLines, language)} />
}

function ChecksLeaf({ active }: LeafProps) {
  const place = useSheetPlace()
  return (
    <>
      {Party ? <Party {...place} active={active} /> : <Difficulties />}
      <PairsSection table={objectArmor} />
      <TableSection table={objectHitPoints} />
      <TableSection table={damageByLevel} />
    </>
  )
}

function RoadLeaf() {
  return (
    <>
      <PaceSection />
      {roadSections.map((section) => (
        <LineSection key={section.id} section={section} />
      ))}
      <TableSection table={innPrices} />
    </>
  )
}

function MineLeaf({ active }: LeafProps) {
  const place = useSheetPlace()
  return LeafMine && <LeafMine {...place} active={active} />
}

const inside: Record<LeafKey, (props: LeafProps) => ReactNode> = {
  combat: CombatLeaf,
  conditions: ConditionsLeaf,
  checks: ChecksLeaf,
  road: RoadLeaf,
  mine: MineLeaf,
}

/** One leaf, with its own scrolling, so it keeps its place while the others are read. */
export function Leaf({ leaf, active }: { leaf: LeafKey; active: boolean }) {
  const { t } = useTranslation()
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = sheetStore.placeOf(leaf)
  }, [leaf])
  const Inside = inside[leaf]
  return (
    <div className="chs-leaf" inert={!active}>
      <div
        ref={scroller}
        className="chs-scroll"
        role="tabpanel"
        id={panelId(leaf)}
        aria-labelledby={tabId(leaf)}
        // The arrows scroll the leaf, tables without a control included.
        tabIndex={0}
        onScroll={({ currentTarget }) => sheetStore.keepPlace(leaf, currentTarget.scrollTop)}
      >
        <Inside active={active} scroller={scroller} />
        {leaf !== 'mine' && (
          <p className="chs-source">
            {leaf === 'checks'
              ? t('cheat.sourceChecks', { page: damageByLevel.source?.page.en ?? '' })
              : t('cheat.source')}
          </p>
        )}
      </div>
      <Hinges />
    </div>
  )
}

const settles = typeof window !== 'undefined' && 'onscrollend' in window

/**
 * The leaves side by side. The browser swipes them and stops at each one (scroll snapping), so its
 * own edge gesture and the vertical scrolling of each leaf keep working; a leaf is the open one
 * when the strip has come to rest on it.
 */
function Strip({ leaf, covered }: { leaf: LeafKey; covered: boolean }) {
  const strip = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  /** Where the strip was last sent, or came to rest. */
  const at = useRef<LeafKey | null>(null)
  const goTo = (key: LeafKey, behavior: ScrollBehavior) => {
    const el = strip.current
    const target = el?.children[leafKeys.indexOf(key)]
    if (el && target instanceof HTMLElement) el.scrollTo({ left: target.offsetLeft, behavior })
  }
  useLayoutEffect(() => {
    if (at.current === leaf) return
    goTo(leaf, at.current === null || still ? 'instant' : 'smooth')
    at.current = leaf
  }, [leaf, still])
  // Another width (the tablet turned) leaves the strip between two leaves.
  useEffect(() => {
    const el = strip.current
    if (!el) return
    const observer = new ResizeObserver(() => at.current && goTo(at.current, 'instant'))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const settle = () => {
    const el = strip.current
    if (!el?.clientWidth) return
    const key = leafKeys[Math.round(el.scrollLeft / el.clientWidth)]
    if (!key || key === sheetStore.get().leaf) return
    at.current = key
    sheetStore.show(key)
  }
  return (
    <div
      ref={strip}
      className="chs-strip"
      inert={covered}
      onScroll={(event) => {
        if (settles || event.target !== event.currentTarget) return
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(settle, 120)
      }}
      onScrollEnd={(event) => {
        if (event.target === event.currentTarget) settle()
      }}
    >
      {leafKeys.map((key) => (
        <Leaf key={key} leaf={key} active={key === leaf} />
      ))}
    </div>
  )
}

/** The leaves, or a rule of theirs read whole over them: they stay where they are under it. */
export function Leaves() {
  const { leaf, rule } = useSheetStore()
  const last = useRef<OpenRule | null>(null)
  useLayoutEffect(() => {
    const from = last.current
    last.current = rule
    // The rule took the focus with it, unless the reader left it by the name of a leaf.
    if (!from || rule || !sheetStore.get().open) return
    if (document.activeElement && document.activeElement !== document.body) return
    document
      .getElementById(panelId(leaf))
      ?.querySelector<HTMLElement>(`[data-line="${from.line}"]`)
      ?.focus({ preventScroll: true })
  }, [rule, leaf])
  return (
    <>
      <Strip leaf={leaf} covered={rule !== null} />
      {rule && <WholeRule key={rule.entry} rule={rule} leaf={leaf} />}
    </>
  )
}
