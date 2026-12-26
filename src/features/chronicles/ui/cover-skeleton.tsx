import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'

/** The shape of the book's two pages while they load. */
export function CoverSkeleton() {
  const { t } = useTranslation()
  return (
    <div className="cov-body" role="status" aria-label={t('common.loading')}>
      <div className="cov-spread is-open">
        <div className="cov-page cov-loading">
          <Skeleton className="cov-loading-line" />
          <Skeleton className="cov-loading-title" />
          <Skeleton className="cov-loading-text" />
        </div>
        <div className="cov-page cov-loading">
          <Skeleton className="cov-loading-row" />
          <Skeleton className="cov-loading-row" />
          <Skeleton className="cov-loading-row" />
        </div>
      </div>
    </div>
  )
}
