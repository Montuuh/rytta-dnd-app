import type { ReactNode, RefObject } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { SummaryText } from '../domain/summary-draft'
import { PictureImage } from './picture-thumb'
import { ShareCheck } from './summary-box'

/** RYT-258: someone saved first, or is writing: both texts, and the writer chooses. */
export function SummaryConflict({
  title,
  headingRef,
  notice,
  theirs,
  mine,
  busy,
  canKeepMine,
  outcome,
  onShare,
  onKeepMine,
  onKeepTheirs,
  onCopyMine,
}: {
  title: string
  headingRef: RefObject<HTMLHeadingElement | null>
  /** Who holds the pen, with the turn to ask for. */
  notice: ReactNode
  /** Null once their chapter is gone. */
  theirs: SummaryText | null
  /** What "Guardar el mío" would leave. */
  mine: SummaryText
  busy: boolean
  canKeepMine: boolean
  /** What else either choice does (the close ends the session). */
  outcome?: string
  onShare: (share: boolean) => void
  onKeepMine: () => void
  onKeepTheirs: () => void
  onCopyMine: () => void
}) {
  const { t } = useTranslation()
  return (
    <section className="sum-clash" aria-labelledby="sum-clash-title">
      <h2 id="sum-clash-title" ref={headingRef} tabIndex={-1} className="user-copy">
        {title}
      </h2>
      {notice}
      <div className="sum-versions">
        {theirs && <Version label={t('cover.conflict.theirs')} text={theirs} />}
        <Version label={t('cover.conflict.mine')} text={mine}>
          <Button variant="subtle" px={4} mih={44} onClick={onCopyMine}>
            {t('cover.conflict.copyMine')}
          </Button>
        </Version>
      </div>
      {mine.share !== null && <ShareCheck checked={mine.share} busy={busy} onChange={onShare} />}
      {outcome && <p className="sum-outcome">{outcome}</p>}
      <div className="sum-choice">
        {theirs && (
          <Button
            variant="default"
            mih={44}
            aria-disabled={busy || undefined}
            onClick={onKeepTheirs}
          >
            {t('cover.conflict.keepTheirs')}
          </Button>
        )}
        <Button
          mih={44}
          className="sum-save"
          aria-disabled={!canKeepMine || undefined}
          aria-busy={busy || undefined}
          onClick={onKeepMine}
        >
          {t(busy ? 'book.saving' : theirs ? 'cover.conflict.keepMine' : 'cover.write.save')}
        </Button>
      </div>
    </section>
  )
}

function Version({
  label,
  text,
  children,
}: {
  label: string
  text: SummaryText
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const cover = text.cover && !text.cover.removed_at ? text.cover : null
  return (
    <article className="sum-version" aria-label={label}>
      <h3>{label}</h3>
      <p className={`sum-version-title user-copy${text.title.trim() ? '' : ' is-untitled'}`}>
        {text.title.trim() || t('book.untitled')}
      </p>
      {cover && (
        <span className="sum-thumb">
          <PictureImage path={cover.thumb_path} alt={cover.alt || cover.caption} eager />
        </span>
      )}
      <p className="sum-version-text user-copy">{text.summary}</p>
      {children}
    </article>
  )
}
