import { Text } from '@mantine/core'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ItemProposal } from '../domain/catalogue'
import { ItemThing } from './item-thing'
import { useItemDiff, type DiffLine } from './item-diff'

/** Diff lines as a list: each field with its value before, an arrow, and its value after. */
export function DiffList({
  lines,
  before,
  after,
}: {
  lines: readonly DiffLine[]
  /** Spoken before each side, for readers that do not see the arrow. */
  before: string
  after: string
}) {
  return (
    <dl className="change-diff-list">
      {lines.map((line) => (
        <div key={line.key} className="change-diff-line">
          <dt>{line.label}</dt>
          <dd>
            <span className="change-diff-before user-copy preserve-lines">
              <span className="visually-hidden">{before} </span>
              {line.before}
            </span>
            <ArrowRight size={16} aria-hidden="true" className="change-diff-arrow" />
            <span className="change-diff-after user-copy preserve-lines">
              <span className="visually-hidden">{after} </span>
              {line.after}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * RYT-224: what a change proposal changes, field by field, the item as it is now beside the
 * item as the Player proposes it. Fields left alone are not listed.
 */
export function ChangeDiff({ proposal }: { proposal: ItemProposal }) {
  const { t } = useTranslation()
  const diff = useItemDiff()
  const now = proposal.current
  if (!now) return null
  const next = proposal.draft
  const lines = diff(now, next)
  if (proposal.image_path)
    lines.push({
      key: 'picture',
      label: t('catalogue.image'),
      // A pack item shows its pack picture or painting: it has one even without an upload.
      before:
        now.image_path || now.basic_key ? (
          <ItemThing item={now} size={72} print />
        ) : (
          t('items.change.noPicture')
        ),
      after: (
        <ItemThing
          item={{ ...next, basic_key: null, image_path: proposal.image_path }}
          size={72}
          print
        />
      ),
    })

  return (
    <section className="change-diff" aria-labelledby={`${proposal.id}-diff`}>
      <Text fw={600} size="sm" id={`${proposal.id}-diff`}>
        {lines.length > 0 ? t('items.change.what') : t('items.change.nothing')}
      </Text>
      {lines.length > 0 && (
        <DiffList lines={lines} before={t('items.change.before')} after={t('items.change.after')} />
      )}
    </section>
  )
}
