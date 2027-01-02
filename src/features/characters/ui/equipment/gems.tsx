import { useTranslation } from 'react-i18next'
import { maxAttuned } from '@/features/inventory'
import './gems.css'

/** One attunement: lit, waiting for a rest, or free. It is decoration: its owner says it in words. */
export const Gem = ({ state }: { state: 'attuned' | 'pending' | 'free' | 'twin' }) => (
  <span className="gem" data-state={state} aria-hidden="true" />
)

/** RYT-291: the three attunements of a character, as gems in their setting. */
export function Gems({
  attuned,
  pending,
  named,
}: {
  attuned: number
  pending: boolean
  named?: boolean
}) {
  const { t } = useTranslation()
  return (
    <span
      className="gems"
      role="img"
      aria-label={t(pending ? 'worn.attune.countWaiting' : 'worn.attune.count', {
        count: attuned,
        max: maxAttuned,
      })}
    >
      {named && <span aria-hidden="true">{t('worn.attune.name')}</span>}
      {/* The three together, under the word when they do not fit beside it. */}
      <span className="gems-row">
        {Array.from({ length: maxAttuned }, (_, at) => (
          <Gem
            key={at}
            state={at < attuned ? 'attuned' : at === attuned && pending ? 'pending' : 'free'}
          />
        ))}
      </span>
    </span>
  )
}
