import { useId, type ReactNode } from 'react'
import { artUrl } from './art-url'
import { PagePainting } from './page-painting'

/**
 * RYT-269: a page with nothing in it yet: a painting, what is missing, one sentence and what the
 * page lets the reader do about it. Every empty page uses this one.
 */
export function EmptyPage({
  painting,
  title,
  level = 2,
  text,
  children,
}: {
  /** Path under `public/art` without extension; empty-page.css crops each one. */
  painting: string
  title: ReactNode
  /** The heading's level: under the title of the page, or under a section of it. */
  level?: 2 | 3
  text?: ReactNode
  /** The actions of the page. */
  children?: ReactNode
}) {
  const id = useId()
  const Heading = `h${level}` as const
  return (
    <section className="empty-page" data-painting={painting.split('/').pop()} aria-labelledby={id}>
      <PagePainting src={artUrl(painting)} />
      <div className="painted-words empty-page-words">
        <Heading id={id}>{title}</Heading>
        {text && <p>{text}</p>}
        {children && <div className="empty-page-actions">{children}</div>}
      </div>
    </section>
  )
}
