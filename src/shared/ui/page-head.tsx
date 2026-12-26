import type { ReactNode, Ref } from 'react'
import { Text, Title } from '@mantine/core'
import { NoteSlot } from './note-slot'

/** The one page heading: an h1 with a short lede, plus primary actions and the refresh
 * control on the same band. Phones keep the band compact so content starts above the fold.
 * Beside the title goes "Nota" while the campaign's notes are at hand (RYT-262). */
export function PageHead({
  title,
  description,
  eyebrow,
  actions,
  refresh,
  headingRef,
  titleClassName,
  compactOnPhone,
  note = true,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  titleClassName?: string
  /** Hide the lede on phones when the page's own controls (tabs) already explain it. */
  compactOnPhone?: boolean
  /** A focused task leaves "Nota" out of its header. */
  note?: boolean
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div className="page-head-main">
        {eyebrow && <Text className="eyebrow">{eyebrow}</Text>}
        <div className="page-head-title">
          <Title
            order={1}
            ref={headingRef}
            tabIndex={headingRef ? -1 : undefined}
            className={titleClassName}
          >
            {title}
          </Title>
          {note && <NoteSlot place="head" />}
        </div>
        {description && (
          <Text className={`page-head-lede${compactOnPhone ? ' is-wide-only' : ''}`}>
            {description}
          </Text>
        )}
        {children}
      </div>
      {(actions || refresh) && (
        <div className="page-head-actions">
          {actions}
          {refresh && <div className="page-head-refresh">{refresh}</div>}
        </div>
      )}
    </div>
  )
}
