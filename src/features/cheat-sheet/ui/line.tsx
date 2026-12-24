import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Line as SheetLine, Section } from '../content'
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
  const { id, entry } = line
  const words = (
    <>
      <span className="chs-name">{write(line.name)}</span>{' '}
      <span className="chs-text">
        {write(line.text)}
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
  if (!rule) return <h3 className="chs-section-title">{title}</h3>
  return (
    <h3 className="chs-section-title">
      <button type="button" data-line={rule.line} onClick={() => readRule(rule)}>
        <span>{title}</span>
        <ChevronRight size={16} aria-hidden="true" />
        <HouseMark entry={rule.entry} />
      </button>
    </h3>
  )
}

export function LineSection({ section }: { section: Section }) {
  const { write } = useWording()
  return (
    <section className="chs-section">
      {section.title && <SectionTitle title={write(section.title)} />}
      <Lines lines={section.lines} />
    </section>
  )
}
