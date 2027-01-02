import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import type { ItemDefinition } from '../domain/item'
import type { Face } from '../domain/secrets'
import { ItemThing } from './item-thing'
import './secret.css'

/** RYT-293: what its Player will see beside what it is. */
export function TwoFaces({ item, face }: { item: ItemDefinition; face: Face }) {
  const { t, i18n } = useTranslation()
  return (
    <div className="two-faces">
      <div>
        <small>{t('secret.willSee')}</small>
        <ItemThing
          item={{
            icon: item.icon,
            category: item.category,
            slot_kind: item.slot_kind,
            basic_key: null,
            image_path: null,
            properties: { unidentified: face.sealed, looks: face.looks ?? undefined },
          }}
          size={72}
        />
        <b className="user-copy">{localizedName(face, i18n.language)}</b>
      </div>
      <div>
        <small>{t('secret.itIs')}</small>
        <ItemThing item={item} size={72} />
        <b className="user-copy">{localizedName(item, i18n.language)}</b>
      </div>
    </div>
  )
}
