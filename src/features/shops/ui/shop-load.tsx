import { QueryFeedback } from '@/features/campaigns'
import { LoadError } from '@/shared/ui/load-error'

/** What stands where a read of the shops is not here yet, or did not come. */
export function ShopLoad({
  pending,
  failed,
  error,
  onRetry,
}: {
  pending: boolean
  failed: boolean
  error: unknown
  onRetry: () => void
}) {
  if (pending) return <QueryFeedback pending error={false} retry={onRetry} />
  return failed ? <LoadError error={error} onRetry={onRetry} /> : null
}
