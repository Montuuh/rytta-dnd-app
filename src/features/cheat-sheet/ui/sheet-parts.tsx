import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { titleSelector } from './open-sheet'

/** The leaves are hinged at their right edge, as the folding screen a DM stands on the table. */
export const Hinges = () => (
  <span className="chs-hinges" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
)

/** Lines on their way. */
export function Waiting() {
  const { t } = useTranslation()
  return (
    <>
      <div className="chs-waiting" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((line) => (
          <Skeleton key={line} />
        ))}
      </div>
      <div className="visually-hidden" role="status">
        {t('common.loading')}
      </div>
    </>
  )
}

export function Failure({
  text,
  action,
  onAction,
}: {
  text: string
  action: string
  onAction: () => void
}) {
  return (
    <div className="chs-failure" role="alert">
      <span>{text}</span>
      <Button
        variant="subtle"
        onClick={() => {
          // The button leaves with the failure: focus never drops to the page underneath.
          document.querySelector<HTMLElement>(titleSelector)?.focus({ preventScroll: true })
          onAction()
        }}
      >
        {action}
      </Button>
    </div>
  )
}
