import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { ChevronRight, EyeOff, History, Package, Store, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { campaignModules, dmPanelIcons } from '@/features/campaigns'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import type { SearchDocs } from '../data/types'
import { answerOf, glossOf, type SearchAnswer } from '../domain/answer'
import { markLabel } from '../domain/text'
import type { SearchEntry, SearchEntryOf, SearchKind } from '../domain/types'
import { nameParts } from './hits'
import type { SearchBlock, SearchOption } from './screen'
import { useSearchText } from './use-search-text'

type Shared = {
  query: string
  answer: SearchDocs['answer']
  catalog: SearchDocs['idle']['catalog']
  /** The text of the rules could not load: their names stand alone. */
  textFailed: boolean
}

const iconOf = (module: string): LucideIcon =>
  campaignModules.find(({ key }) => key === module)?.icon ?? Package
const kindIcons: Partial<Record<SearchKind, LucideIcon>> = {
  item: iconOf('inventory'),
  store: dmPanelIcons.items,
  quest: iconOf('quests'),
  shop: Store,
}

/** Rules have no picture; people and creatures wear their initial, things the icon of their place. */
function Lead({ entry }: { entry: SearchEntry }) {
  if (entry.kind === 'rule' || entry.kind === 'house') return null
  const Icon = entry.kind === 'go' ? entry.source.icon : kindIcons[entry.kind]
  return (
    <span className="sx-lead" aria-hidden="true" data-face={Icon ? undefined : ''}>
      {Icon ? <Icon size={18} /> : [...entry.name.trim()][0]?.toLocaleUpperCase()}
    </span>
  )
}

function Name({ name, query }: { name: string; query: string }) {
  return nameParts(name, query).map(({ text, hit }, at) =>
    hit ? (
      <span key={at} className="sx-hit">
        {text}
      </span>
    ) : (
      text
    ),
  )
}

function Mark({ entry }: { entry: SearchEntry }) {
  const say = useSearchText()
  if (!entry.mark) return null
  return (
    <span className="sx-mark" data-mark={entry.mark}>
      {entry.mark === 'hidden' && <EyeOff size={14} aria-hidden="true" />}
      {say(markLabel(entry.mark))}
    </span>
  )
}

/**
 * The text of an answer, readable where it stands. A rule whose text is still on its way keeps the
 * room of the longest one from the start, so what is below does not move when it lands.
 */
function Answer({
  answer,
  spell,
  failed,
}: {
  answer: SearchAnswer
  spell: boolean
  failed: boolean
}) {
  const say = useSearchText()
  const [reserved] = useState(answer.partial && !failed)
  const { text, lines } = (reserved && answer.late) || answer
  return (
    <div
      className="sx-answer"
      data-reserved={reserved || undefined}
      data-spell={spell || undefined}
      style={answer.room ? ({ '--sx-room': answer.room } as CSSProperties) : undefined}
      data-failed={(answer.partial && failed) || undefined}
    >
      {answer.partial ? (
        failed ? null : (
          <div className="sx-loading" aria-hidden="true">
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        )
      ) : (
        <>
          {text && (
            <p
              className="sx-text user-copy"
              style={lines ? { WebkitLineClamp: lines, lineClamp: lines } : undefined}
            >
              {say(text)}
            </p>
          )}
          {answer.facts.map((fact, at) => (
            <p key={at} className="sx-fact" data-wide={fact.wide}>
              <span className="sx-margin">{say(fact.label)}</span>
              <span className="user-copy">{say(fact.value)}</span>
            </p>
          ))}
        </>
      )}
    </div>
  )
}

const ruleEntry = (entry: SearchEntryOf<'rule'>['source']['entry']): SearchEntryOf<'rule'> => ({
  id: entry.id,
  kind: 'rule',
  name: entry.name,
  also: [],
  words: '',
  text: '',
  source: { kind: 'rule', entry },
})

function Condition({
  option,
  shared,
  first,
}: {
  option: Extract<SearchOption, { type: 'condition' }>
  shared: Shared
  first: boolean
}) {
  const { t } = useTranslation()
  const { id, name, level } = option.condition
  const say = useSearchText()
  const rule = first ? shared.catalog?.byId.get(id) : undefined
  const answer = rule ? answerOf(ruleEntry(rule), shared.answer) : null
  // A text still missing when the name was drawn stays out: it would push what is below.
  const [late] = useState(answer?.partial ?? false)
  return (
    <>
      <span className={first ? 'sx-headword' : 'sx-name'}>{name}</span>
      {level !== null && <span className="sx-gloss">{t('search.idle.level', { level })}</span>}
      {answer?.text && !late && <span className="sx-text">{say(answer.text)}</span>}
    </>
  )
}

function Best({ entry, shared }: { entry: SearchEntry; shared: Shared }) {
  const say = useSearchText()
  const answer = answerOf(entry, shared.answer)
  return (
    <>
      <span className="sx-margin sx-kind">{say(answer.label)}</span>
      <span className="sx-headword user-copy">
        <Name name={answer.headword} query={shared.query} />
      </span>
      <Mark entry={entry} />
      <Answer
        answer={answer}
        spell={entry.kind === 'rule' && Boolean(entry.source.entry.spell)}
        failed={shared.textFailed}
      />
    </>
  )
}

function Row({ entry, shared }: { entry: SearchEntry; shared: Shared }) {
  const say = useSearchText()
  const gloss = glossOf(entry, shared.answer.language)
  return (
    <>
      <Lead entry={entry} />
      <span className="sx-lines">
        <span className="sx-name user-copy">
          <Name name={entry.name} query={shared.query} />
        </span>
        {(gloss || entry.mark) && (
          <span className="sx-gloss">
            <Mark entry={entry} />
            {gloss && <span className="sx-gloss-text">{say(gloss)}</span>}
          </span>
        )}
      </span>
    </>
  )
}

function OptionBody({
  option,
  block,
  first,
  shared,
}: {
  option: SearchOption
  block: SearchBlock
  first: boolean
  shared: Shared
}): ReactNode {
  const { t } = useTranslation()
  switch (option.type) {
    case 'entry':
      return block.part === 'best' ? (
        <Best key={`${shared.query}:${option.id}`} entry={option.entry} shared={shared} />
      ) : block.part === 'places' ? (
        <span className="sx-name">{option.entry.name}</span>
      ) : (
        <Row entry={option.entry} shared={shared} />
      )
    case 'condition':
      return <Condition option={option} shared={shared} first={first} />
    case 'action':
      return <span className="sx-name">{shared.catalog?.byId.get(option.ruleId)?.name}</span>
    case 'category':
      return (
        <span className="sx-name">
          {t(`glossary.tab.${option.category}` as 'glossary.tab.rule')}
        </span>
      )
    case 'recent':
      return (
        <>
          <History size={16} aria-hidden="true" />
          <span className="sx-name user-copy">{option.query}</span>
        </>
      )
    case 'more':
    case 'all-actions':
      return (
        <>
          {option.type === 'more'
            ? t('search.more', { total: option.total })
            : t('search.idle.allActions', { count: option.total })}
          <ChevronRight size={16} aria-hidden="true" />
        </>
      )
  }
}

export type SearchListProps = Shared & {
  /** Prefix of every id in the list. */
  uid: string
  blocks: readonly SearchBlock[]
  activeId: string | null
  onPick: (option: SearchOption) => void
  onChoose: (option: SearchOption) => void
}

/** The options, driven from the field: focus never enters the list. */
export function SearchList({
  uid,
  blocks,
  activeId,
  onPick,
  onChoose,
  ...shared
}: SearchListProps) {
  const { t } = useTranslation()
  const say = useSearchText()
  const keepFocus = (event: MouseEvent) => event.preventDefault()
  return (
    <div
      id={`${uid}-list`}
      role="listbox"
      aria-label={t(shared.query.trim() ? 'search.results' : 'search.suggestions')}
      className="sx-list"
    >
      {blocks.map((block) => {
        const labelId = `${uid}-block-${block.id}`
        const options = block.options.map((option, at) => (
          <div
            key={option.id}
            id={`${uid}-${option.id}`}
            role="option"
            aria-selected={option.id === activeId}
            data-active={option.id === activeId || undefined}
            className="sx-option"
            data-type={option.type}
            data-readable={
              block.part === 'best' || (option.type === 'condition' && at === 0) || undefined
            }
            onMouseDown={keepFocus}
            onPointerMove={(event) => {
              // A mouse at rest also "moves" when a sheet above it closes: that picks nothing.
              const moved = event.movementX !== 0 || event.movementY !== 0
              if (event.pointerType === 'mouse' && moved && option.id !== activeId) onPick(option)
            }}
            onClick={() => onChoose(option)}
          >
            <OptionBody option={option} block={block} first={at === 0} shared={shared} />
          </div>
        ))
        if (!block.label) return options
        return (
          <div
            key={block.id}
            role="group"
            aria-labelledby={labelId}
            className="sx-block"
            data-part={block.part}
          >
            <span id={labelId} className="sx-margin">
              {say(block.label)}
            </span>
            <div className="sx-page">{options}</div>
          </div>
        )
      })}
    </div>
  )
}
