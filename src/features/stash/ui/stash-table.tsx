import type { ReactNode, Ref } from 'react'
import { useTranslation } from 'react-i18next'
import '@/shared/ui/wood.css'
import './stash-table.css'

/** The dark wood the things of the group lie on, the same in every theme. */
export function StashTable({
  purse,
  titleRef,
  busy = false,
  children,
}: {
  purse?: ReactNode
  titleRef?: Ref<HTMLHeadingElement>
  busy?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <section
      className="stash-table wood"
      aria-labelledby="stash-title"
      aria-busy={busy || undefined}
    >
      <header className="stash-head">
        <h2 id="stash-title" className="stash-title" ref={titleRef} tabIndex={-1}>
          {t('stash.title')}
        </h2>
        {purse}
      </header>
      {children}
    </section>
  )
}

/** The table before its things: the same places, so nothing jumps when they come. */
export function TableWaiting() {
  const { t } = useTranslation()
  return (
    <StashTable busy>
      <span className="visually-hidden" role="status">
        {t('common.loading')}
      </span>
      <div className="stash-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, place) => (
          <span key={place} className="stash-place">
            <span />
            <span />
          </span>
        ))}
      </div>
    </StashTable>
  )
}
