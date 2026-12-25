import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { UnstyledButton } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'
import { coreSpans } from './core-spans'
import { RulesText } from '@/features/glossary'
import { signed } from '../domain/stats'
import { abilityKeys, detailKeys, type StatBlock } from '../domain/types'
import { resourceGlyphs } from '@/shared/ui/glyphs/resources'
import './bestiary.css'

type Level = 2 | 3 | 4

const playKinds = ['actions', 'bonusActions', 'reactions', 'traits', 'legendaryActions'] as const
const playRank = (kind: StatBlock['sections'][number]['kind']) => playKinds.indexOf(kind)
/** The number of a value, without what the book adds in brackets: "150 (20d10 + 40)" is 150. */
const leading = (value: string) => value.split(' (')[0]!.trim()

/** The nearest ancestor that scrolls vertically, or null when the page itself scrolls. */
function scrollBox(node: HTMLElement): HTMLElement | null {
  for (let at = node.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight)
      return at
  }
  return null
}

/**
 * RYT-226: whether the numbers strip has scrolled under the condensed head. The head sits in a
 * sticky holder of no height, so its holder's top is where it shows; it appears once the strip's
 * foot passes its own foot.
 */
function useStripGone(on: boolean) {
  const strip = useRef<HTMLDListElement>(null)
  const pin = useRef<HTMLDivElement>(null)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!on) return
    let frame = 0
    const check = () => {
      frame = 0
      const holder = pin.current
      const numbers = strip.current
      if (!holder || !numbers) return
      const head = holder.firstElementChild as HTMLElement | null
      const foot = holder.getBoundingClientRect().top + (head?.offsetHeight ?? 0)
      setGone(numbers.getBoundingClientRect().bottom < foot)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check)
    }
    // The pane and the phone sheet each scroll their own box: listen to every scroll.
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
    }
  }, [on])
  return { strip, pin, gone }
}

/**
 * A creature stat block (ADR 028), the same for SRD and homebrew creatures. The name heading is
 * the anchor (`headingId`); sections are headings one level below, so a screen reader can jump
 * between Traits, Actions and the rest. Rules terms and spells link to the glossary.
 */
export function StatBlockView({
  block,
  level = 2,
  headingId,
  media,
  badges,
  nameMark,
  footnote,
  hideName = false,
  playOrder = false,
  plate,
  plateButton,
  origin,
}: {
  block: StatBlock
  level?: Level
  headingId?: string
  /** Token or image beside the name. */
  media?: ReactNode
  /** Source and status badges under the name. */
  badges?: ReactNode
  /** A small mark beside the name (a favourite), outside the heading's own text. */
  nameMark?: ReactNode
  /** Attribution or provenance under the block. */
  footnote?: ReactNode
  hideName?: boolean
  /**
   * Table order: the numbers a fight uses first (the strip, then actions, bonus actions, reactions
   * and traits), the reference after them (abilities, saves, skills, senses, languages).
   */
  playOrder?: boolean
  /**
   * RYT-227: the picture as a plate across the head, with the name, kind, origin and challenge
   * over it; pressing it opens the picture (`media` is then left out).
   */
  plate?: {
    src: string
    label: string
    onOpen: () => void
    onError?: () => void
  }
  /** The plate's button, where focus returns from the picture's window. */
  plateButton?: Ref<HTMLButtonElement>
  /** RYT-227: where the creature comes from (its pack, or the campaign), under the name. */
  origin?: string
}) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const { strip, pin, gone } = useStripGone(playOrder)
  const Name = `h${level}` as const
  const Section = `h${Math.min(6, level + 1)}` as 'h3' | 'h4' | 'h5'
  const abilities = abilityKeys.filter((k) => block.abilities[k])
  // RYT-227: under the plate each tile shows its number large and what the book adds under it.
  const tiled = Boolean(playOrder && plate && !hideName)
  const spans = tiled ? null : coreSpans([block.ac, block.hp, block.initiative, block.speed])
  const value = (text: string) => {
    if (!text) return '—'
    if (!tiled) return text
    const lead = leading(text)
    const rest = text.slice(lead.length).trim()
    return rest ? (
      <>
        {lead}
        <small className="sb-core-more">{rest}</small>
      </>
    ) : (
      lead
    )
  }
  const core = (
    <dl ref={strip} className={spans ? 'sb-core is-stacked' : 'sb-core'}>
      <div className="sb-core-ac" data-span={spans?.[0]}>
        <dt>
          <resourceGlyphs.armorClass size={15} aria-hidden="true" className="sb-core-glyph" />
          {t('bestiary.ac')}
        </dt>
        <dd>{value(block.ac)}</dd>
      </div>
      <div className="sb-core-hp" data-span={spans?.[1]}>
        <dt>
          <resourceGlyphs.hitPoints size={15} aria-hidden="true" className="sb-core-glyph" />
          {t('bestiary.hp')}
        </dt>
        <dd>{value(block.hp)}</dd>
      </div>
      <div className="sb-core-init" data-span={spans?.[2]}>
        <dt>
          <resourceGlyphs.initiative size={15} aria-hidden="true" className="sb-core-glyph" />
          {t('bestiary.initiative')}
        </dt>
        <dd>{value(block.initiative)}</dd>
      </div>
      <div className="sb-core-wide" data-span={spans?.[3]}>
        <dt>
          <resourceGlyphs.speed size={15} aria-hidden="true" className="sb-core-glyph" />
          {t('bestiary.speed')}
        </dt>
        <dd>{block.speed || '—'}</dd>
      </div>
    </dl>
  )
  const abilityList = (place?: string) =>
    abilities.length > 0 && (
      <ul
        className={place ? `sb-abilities ${place}` : 'sb-abilities'}
        aria-label={t('bestiary.abilities')}
      >
        {abilities.map((key) => {
          const a = block.abilities[key]!
          return (
            <li key={key} className="sb-ability">
              <span className="sb-ability-key" aria-hidden="true">
                {t(`bestiary.abbr.${key}`)}
              </span>
              <span className="visually-hidden">
                {t('bestiary.abilityFull', {
                  name: t(`bestiary.ability.${key}`),
                  score: a.score,
                  mod: signed(a.mod),
                  save: signed(a.save),
                })}
              </span>
              <span className="sb-ability-score" aria-hidden="true">
                {a.score}
              </span>
              <span className="sb-ability-mods" aria-hidden="true">
                <span>{signed(a.mod)}</span>
                <span className={a.save !== a.mod ? 'sb-save is-proficient' : 'sb-save'}>
                  {t('bestiary.saveShort')} {signed(a.save)}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    )
  const details = (
    <dl className="sb-details">
      {detailKeys
        .filter((key) => block.details[key])
        .map((key) => (
          <div key={key}>
            <dt>{t(`bestiary.detail.${key}`)}</dt>
            <dd>
              <RulesText text={block.details[key]!} />
            </dd>
          </div>
        ))}
      {block.cr && !playOrder && (
        <div>
          <dt>{t('bestiary.cr')}</dt>
          <dd>
            {block.crEstimate ? (
              <>
                {t('bestiary.crEstimated', { cr: block.cr })}
                <span className="sb-cr-note">{block.crEstimate}</span>
              </>
            ) : (
              block.cr
            )}
          </dd>
        </div>
      )}
    </dl>
  )
  const ordered = playOrder
    ? [...block.sections].sort((a, b) => playRank(a.kind) - playRank(b.kind))
    : block.sections
  const anchor = (part: string) => (headingId ? `${headingId}-${part}` : undefined)
  const sections = ordered.map((section) => (
    <section key={section.kind} className="sb-section">
      <Section className="sb-section-title" id={anchor(section.kind)} tabIndex={-1}>
        {t(`bestiary.section.${section.kind}`)}
      </Section>
      {section.intro && (
        <p className="sb-intro">
          <RulesText text={section.intro} />
        </p>
      )}
      {section.entries.map((entry) => (
        <div key={entry.key} className="sb-entry" data-entry={entry.key}>
          {entry.text.length === 0 ? (
            <p>
              <strong className="sb-entry-name">{entry.name}.</strong>
            </p>
          ) : (
            entry.text.map((paragraph, index) => (
              <p key={index}>
                {index === 0 && <strong className="sb-entry-name">{entry.name}. </strong>}
                <RulesText text={paragraph} />
              </p>
            ))
          )}
        </div>
      ))}
    </section>
  ))
  const foot = footnote && <p className="sb-footnote">{footnote}</p>
  const hasReference = abilities.length > 0 || detailKeys.some((key) => block.details[key])
  // RYT-226: the parts of a long stat block, as links that bring each heading to the top.
  const parts = [
    ...ordered.map((section) => ({
      id: anchor(section.kind),
      label: t(`bestiary.section.${section.kind}`),
    })),
    ...(hasReference ? [{ id: anchor('reference'), label: t('bestiary.section.reference') }] : []),
  ]
  const go = (id: string | undefined) => {
    const heading = id ? document.getElementById(id) : null
    if (!heading) return
    // Only the box that scrolls the stat block moves: scrollIntoView would also shift the phone
    // sheet, whose overflow is hidden, and leave a gap under its bar.
    const box = scrollBox(heading)
    // Clear the sticky bar and the condensed head, whose height grows when large text wraps it.
    const head = pin.current?.firstElementChild as HTMLElement | null
    const above = getComputedStyle(heading)
    const px = (name: string) => parseFloat(above.getPropertyValue(name)) || 0
    const margin =
      (box ? 0 : px('--head-h') + px('--notices-h')) +
      px('--sb-sticky-top') +
      (head?.offsetHeight ?? 0) +
      12
    const top = box
      ? heading.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
      : heading.getBoundingClientRect().top + window.scrollY
    const behavior = reduceMotion ? 'auto' : 'smooth'
    ;(box ?? window).scrollTo({ top: Math.max(0, top - margin), behavior })
    heading.focus({ preventScroll: true })
  }
  const index = playOrder && headingId && parts.length > 1 && (
    <nav className="sb-index" aria-label={t('bestiary.sectionIndex')}>
      {parts.map((part) => (
        <UnstyledButton key={part.id} className="sb-index-link" onClick={() => go(part.id)}>
          {part.label}
        </UnstyledButton>
      ))}
    </nav>
  )
  // The name and the numbers a turn needs, kept at the top once the strip has scrolled away. The
  // strip itself stays the source for assistive technology.
  const condensed = playOrder && (
    <div ref={pin} className="sb-pin" aria-hidden="true">
      <div className="sb-condensed" data-shown={gone || undefined}>
        <span className="sb-condensed-name">{block.name}</span>
        <span className="sb-condensed-stats">
          <span>
            <b>{t('bestiary.ac')}</b> {leading(block.ac) || '—'}
          </span>
          <span>
            <b>{t('bestiary.hp')}</b> {leading(block.hp) || '—'}
          </span>
          <span>
            <b>{t('bestiary.initiativeShort')}</b> {leading(block.initiative) || '—'}
          </span>
        </span>
      </div>
    </div>
  )
  const reference = (
    <section className="sb-section sb-reference">
      <Section className="sb-section-title" id={anchor('reference')} tabIndex={-1}>
        {t('bestiary.section.reference')}
      </Section>
      {abilityList()}
      {details}
    </section>
  )
  const head = !hideName && (
    <header className="sb-head">
      {media}
      <div className="sb-title">
        {nameMark ? (
          <div className="sb-name-row">
            <Name id={headingId} className="sb-name" tabIndex={-1}>
              {block.name}
            </Name>
            {nameMark}
          </div>
        ) : (
          <Name id={headingId} className="sb-name" tabIndex={-1}>
            {block.name}
          </Name>
        )}
        {block.meta && (
          <p className="sb-meta">
            {playOrder && block.cr
              ? `${block.meta} · ${t(block.crEstimate ? 'bestiary.crEstimated' : 'bestiary.crShort', { cr: block.cr })}`
              : block.meta}
          </p>
        )}
        {origin && <p className="sb-origin">{origin}</p>}
        {playOrder && block.crEstimate && <p className="sb-cr-note">{block.crEstimate}</p>}
        {badges && <div className="sb-badges">{badges}</div>}
      </div>
    </header>
  )
  const nameHeading = (
    <Name id={headingId} className="sb-name" tabIndex={-1}>
      {block.name}
    </Name>
  )
  const crLead = leading(block.cr)
  const crRest = block.cr
    .slice(crLead.length)
    .trim()
    .replace(/^\((.*)\)$/, '$1')
  // The plate: the whole picture across the head, the words under it.
  const plated = playOrder && plate && !hideName && (
    <header className="sb-plate">
      <UnstyledButton
        ref={plateButton}
        className="sb-plate-picture"
        aria-haspopup="dialog"
        aria-label={plate.label}
        onClick={plate.onOpen}
      >
        <img className="sb-plate-backdrop" src={plate.src} alt="" />
        <img src={plate.src} alt="" onError={plate.onError} />
      </UnstyledButton>
      <div className="sb-plate-words">
        <div className="sb-plate-title">
          <div className="sb-name-row">
            {nameHeading}
            {nameMark}
          </div>
          {block.meta && <p className="sb-plate-meta">{block.meta}</p>}
          {origin && <p className="sb-origin">{origin}</p>}
        </div>
        {crLead && (
          <p className="sb-plate-cr">
            <b>
              {t(block.crEstimate ? 'bestiary.crEstimated' : 'bestiary.crShort', { cr: crLead })}
            </b>
            {crRest && <span>{crRest}</span>}
          </p>
        )}
      </div>
    </header>
  )
  return (
    <article
      className={['sb', playOrder && 'is-play', plated && 'has-plate'].filter(Boolean).join(' ')}
      aria-labelledby={hideName ? undefined : headingId}
    >
      {condensed}
      {plated ? (
        <>
          {plated}
          {core}
          {block.crEstimate && <p className="sb-cr-note">{block.crEstimate}</p>}
          {badges && <div className="sb-badges">{badges}</div>}
          {index}
        </>
      ) : (
        <>
          {head}
          {index}
          {core}
        </>
      )}
      {playOrder ? (
        <>
          {sections}
          {hasReference && reference}
        </>
      ) : (
        <>
          {abilityList()}
          {details}
          {sections}
        </>
      )}
      {foot}
    </article>
  )
}
