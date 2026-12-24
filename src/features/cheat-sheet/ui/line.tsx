import { useContext } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Line as SheetLine, Section } from '../content'
import { AtAGlance } from './at-a-glance'
import { readRule } from './open-sheet'
import { useWording } from './use-wording'

/** What the campaign plays otherwise is said where the rule is. */
export function HouseMark({ entry }: { entry: string | null }) {
  const { t } = useTranslation()
  const { isHouse } = useWording()
  return isHouse(entry) ? <em className="chs-house"> {t('cheat.house')}</em> : null
}

/** A rule in one line: its name in the margin, what it does on the page. Touched, it opens whole. */
export function Line({ line }: { line: SheetLine }) {
  const { write } = useWording()
  const { id, entry, glance } = line
  const { name = line.name, text } = (useContext(AtAGlance) && glance) || line
  const words = (
    <>
      <span className="chs-name">{write(name)}</span>{' '}
      <span className="chs-text">
        {write(text)}
        <HouseMark entry={entry} />
      </span>
    </>
  )
  if (entry === null) return <div className="chs-line">{words}</div>
  return (
    <button
      type="button"
      className="chs-line"
      data-line={id}
      onClick={() => readRule({ entry, line: id })}
    >
      {words}
    </button>
  )
}

export function Lines({ lines }: { lines: readonly SheetLine[] }) {
  return (
    <ul className="chs-lines">
      {lines.map((line) => (
        <li key={line.id}>
          <Line line={line} />
        </li>
      ))}
    </ul>
  )
}

export function SectionTitle({
  title,
  rule,
}: {
  title: string
  /** The rule the section is part of, when the section has no lines to touch. */
  rule?: { entry: string; line: string }
}) {
  const under = useContext(AtAGlance)
  const words = rule ? (
    <button type="button" data-line={rule.line} onClick={() => readRule(rule)}>
      <span>{title}</span>
      <ChevronRight size={16} aria-hidden="true" />
      <HouseMark entry={rule.entry} />
    </button>
  ) : (
    title
  )
  return under ? (
    <h4 className="chs-section-title">{words}</h4>
  ) : (
    <h3 className="chs-section-title">{words}</h3>
  )
}

export function LineSection({ section }: { section: Section }) {
  const { write } = useWording()
  const title = (useContext(AtAGlance) && section.glance) || section.title
  return (
    <section className="chs-section">
      {title && <SectionTitle title={write(title)} />}
      <Lines lines={section.lines} />
    </section>
  )
}
