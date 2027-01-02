import { EyeClosed, Skull } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GlossaryText } from '@/features/glossary'
import { localizedDescription } from '@/shared/lib/translations'
import type { ItemDefinition } from '../domain/item'
import { curseText, keepsOf } from '../domain/secrets'
import './seal.css'

/** RYT-293: the mark of something that nobody has identified. Its owner says it in words. */
export const Seal = ({ alone }: { alone?: boolean }) => (
  <span className="item-seal" data-alone={alone || undefined} aria-hidden="true">
    <EyeClosed strokeWidth={2.2} />
  </span>
)
export const BrokenSeal = () => (
  <span className="seal-broken" aria-hidden="true">
    <Seal />
    <Seal />
  </span>
)

/** What the curse of an item does and what it keeps from doing, once it is told. */
export function CurseNote({ item, titled = true }: { item: ItemDefinition; titled?: boolean }) {
  const { t, i18n } = useTranslation()
  const { curse } = item.properties
  if (!curse) return null
  const text = curseText(localizedDescription(item, i18n.language))
  return (
    <div className="curse-note" data-plain={!titled || undefined}>
      {titled && <Skull size={20} aria-hidden="true" />}
      <div>
        {titled && <strong>{t('secret.curse')}</strong>}
        {keepsOf(item).length > 0 && (
          <p className="curse-keeps">
            {keepsOf(item)
              .map((keep) => t(`secret.keeps.${keep}`))
              .join('. ')}
          </p>
        )}
        {text && (
          <p className="user-copy preserve-lines">
            <GlossaryText text={text} />
          </p>
        )}
      </div>
    </div>
  )
}
