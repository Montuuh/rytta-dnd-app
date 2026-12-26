import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { parseInline } from '../domain/inline'
import type { Linker } from '../domain/linker'
import { useGlossary } from './glossary-context'

/**
 * An inline glossary reference. It opens the definition in place (bottom sheet on phones,
 * side sheet on tablets). Without a glossary layer, or for an unknown id, it is plain text.
 */
export function GlossaryTerm({
  id,
  children,
  className,
  before = '',
  after = '',
}: {
  id: string
  children: ReactNode
  className?: string
  /** The punctuation that touches the term: a button lets a line break beside it, and a full stop
   * would start the next line alone. */
  before?: string
  after?: string
}) {
  const glossary = useGlossary()
  const { t } = useTranslation()
  if (!glossary || (glossary.catalog && !glossary.catalog.byId.has(id)))
    return (
      <>
        {before}
        <span className={className}>{children}</span>
        {after}
      </>
    )
  const label =
    typeof children === 'string' || typeof children === 'number'
      ? t('glossary.termHint', { name: String(children) })
      : undefined
  const term = (
    <button
      type="button"
      className={['glossary-term', className].filter(Boolean).join(' ')}
      aria-haspopup="dialog"
      aria-label={label}
      data-glossary-id={id}
      onClick={(event) => {
        event.stopPropagation()
        glossary.open(id)
      }}
      onPointerEnter={glossary.requestBodies}
      onFocus={glossary.requestBodies}
    >
      {children}
    </button>
  )
  if (!before && !after) return term
  return (
    <span className="glossary-held">
      {before}
      {term}
      {after}
    </span>
  )
}

const opening = /[([{«“‘¿¡"]+$/
const closing = /^[.,;:!?…)\]}»”’%"]+/

function linked(
  text: string,
  linker: Linker | null | undefined,
  seen: Set<string>,
  selfId: string | undefined,
  key: string,
): ReactNode[] {
  if (!linker) return [text]
  const nodes: ReactNode[] = []
  const segments = linker.link(text, { selfId, seen })
  let before = ''
  let taken = 0
  segments.forEach((segment, index) => {
    if (segment.id) {
      const next = segments[index + 1]
      const after = next && !next.id ? (closing.exec(next.text)?.[0] ?? '') : ''
      nodes.push(
        <GlossaryTerm key={`${key}-${index}`} id={segment.id} before={before} after={after}>
          {segment.text}
        </GlossaryTerm>,
      )
      before = ''
      taken = after.length
      return
    }
    const rest = segment.text.slice(taken)
    before = segments[index + 1]?.id ? (opening.exec(rest)?.[0] ?? '') : ''
    taken = 0
    nodes.push(
      <Fragment key={`${key}-${index}`}>{rest.slice(0, rest.length - before.length)}</Fragment>,
    )
  })
  return nodes
}

/**
 * Plain user text with automatic links to glossary terms (each term once per block; an entry
 * never links to itself). Linking is computed within this render, so it stays pure.
 * Never renders HTML.
 */
export function GlossaryText({ text, selfId }: { text: string; selfId?: string }) {
  const glossary = useGlossary()
  return <>{linked(text, glossary?.linker, new Set(), selfId, 't')}</>
}

function ruled(text: string, linker: Linker | null | undefined, selfId: string | undefined) {
  const seen = new Set<string>()
  const nodes: ReactNode[] = []
  const segments = parseInline(text)
  // What a whole linked name took of the text that follows it.
  let taken = 0
  segments.forEach((segment, index) => {
    if (segment.kind === 'text') {
      const rest = segment.text.slice(taken)
      taken = 0
      nodes.push(<Fragment key={index}>{linked(rest, linker, seen, selfId, `x${index}`)}</Fragment>)
      return
    }
    if (segment.kind === 'strong') {
      nodes.push(
        <strong key={index}>{linked(segment.text, linker, seen, selfId, `s${index}`)}</strong>,
      )
      return
    }
    const id = linker?.lookup(segment.text)
    if (!id || id === selfId || seen.has(id)) {
      nodes.push(<em key={index}>{segment.text}</em>)
      return
    }
    seen.add(id)
    const next = segments[index + 1]
    const after = next?.kind === 'text' ? (closing.exec(next.text)?.[0] ?? '') : ''
    taken = after.length
    nodes.push(
      <em key={index}>
        <GlossaryTerm id={id} after={after}>
          {segment.text}
        </GlossaryTerm>
      </em>,
    )
  })
  return nodes
}

/** Bundled SRD text: inline emphasis plus links. An emphasized exact name (a spell) links whole. */
export function RulesText({ text, selfId }: { text: string; selfId?: string }) {
  const glossary = useGlossary()
  return <>{ruled(text, glossary?.linker, selfId)}</>
}

/**
 * For user-named things (a spell written on a sheet): when the name matches a bundled entry,
 * show a link to its definition (of whichever pack it comes from). Renders nothing otherwise.
 */
export function GlossaryNameLink({ name }: { name: string }) {
  const glossary = useGlossary()
  const { t } = useTranslation()
  const id = glossary?.linker?.lookup(name)
  const entry = id ? glossary?.catalog?.byId.get(id) : undefined
  if (!entry || entry.source !== 'srd') return null
  return (
    <p className="gl-name-link">
      {t('glossary.definition')} <GlossaryTerm id={entry.id}>{entry.name}</GlossaryTerm>
    </p>
  )
}
