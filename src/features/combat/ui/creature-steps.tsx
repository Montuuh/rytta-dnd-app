import { useTranslation } from 'react-i18next'
import type { CreatureListItem } from '@/features/bestiary'
import { ListSteps } from '@/shared/ui/list-steps'

/**
 * RYT-227: the creature window's steps. Arrows with the names of the creature before and after in
 * the list as it is filtered and sorted, and where this one sits ("3 of 330"). The left and right
 * arrow keys and a sideways swipe on the window step too, unless a field, a menu or a dialog over
 * the window has them. A creature the filters leave out shows no steps.
 */
export function CreatureSteps({
  items,
  current,
  go,
  blocked,
}: {
  items: readonly CreatureListItem[]
  current: string
  go: (key: string) => void
  /** A dialog or viewer is open over the window. */
  blocked: boolean
}) {
  const { t } = useTranslation()
  return (
    <ListSteps
      items={items}
      current={current}
      go={go}
      blocked={blocked}
      scope=".bst-window"
      prefix="bst-steps"
      noSwipe=".sb-index, table, [data-scroll-x]"
      labels={{
        previous: (name) => t('bestiary.steps.previous', { name }),
        next: (name) => t('bestiary.steps.next', { name }),
        first: t('bestiary.steps.first'),
        last: t('bestiary.steps.last'),
        count: (at, total) => t('bestiary.steps.count', { at, total }),
        where: (name, at, total) => t('bestiary.steps.where', { name, at, total }),
      }}
    />
  )
}
