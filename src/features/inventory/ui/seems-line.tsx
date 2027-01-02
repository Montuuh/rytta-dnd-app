import { Suspense, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { localizedName } from '@/shared/lib/translations'
import { useCampaignItemCatalogue, useItemFace } from '../api'
import type { ItemDefinition } from '../domain/item'
import { mayHide, proposedFace, type Face } from '../domain/secrets'
import { useFocusBack } from './use-focus-back'
import './secret.css'

const FaceEditor = lazyPart(() =>
  import('./face-editor').then((module) => ({ default: module.FaceEditor })),
)

/** RYT-293 (D1): in the storeroom, what an item seems when it is given, prepared before the session. */
export function SeemsLine({ campaignId, item }: { campaignId: string; item: ItemDefinition }) {
  const { t, i18n } = useTranslation()
  const [editing, setEditing] = useState(false)
  const focus = useFocusBack()
  const open = useRef<HTMLButtonElement>(null)
  const packs = useCampaignItemCatalogue(campaignId, editing)
  const action = useItemFace(campaignId)
  if (!mayHide(item)) return null
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const given = item.face?.hidden ? item.face : null
  const keep = (face: Face | null) =>
    !action.isPending &&
    action.mutate(
      { definitionId: item.id, face },
      {
        onSuccess: () => {
          setEditing(false)
          // The button that forgets it goes with what it forgot.
          if (face) focus.giveBack()
          else focusWhenReady(() => open.current)
        },
      },
    )
  const error = action.isError ? t('inventory.error.unavailable') : null
  return (
    <div className="seems-line">
      {given && (
        <p className="secret-lead user-copy">
          {t('secret.store.given', {
            name: localizedName(
              { name: given.name, translations: given.translations },
              i18n.language,
            ),
          })}
        </p>
      )}
      <div className="secret-acts">
        <Button
          ref={open}
          variant="default"
          onClick={() => {
            focus.keep()
            setEditing(true)
          }}
        >
          {t(given ? 'secret.change' : 'secret.store.prepare')}
        </Button>
        {given && (
          <Button
            variant="subtle"
            aria-disabled={action.isPending || undefined}
            onClick={() => keep(null)}
          >
            {t('secret.store.forget')}
          </Button>
        )}
      </div>
      {error && !editing && (
        <p role="alert" className="secret-failed">
          {error}
        </p>
      )}
      {editing && packs.data && (
        <Suspense fallback={null}>
          <FaceEditor
            campaignId={campaignId}
            item={item}
            face={item.face ?? proposedFace(item, packs.data.items, language)}
            save={t('common.save')}
            pending={action.isPending}
            error={error}
            onSave={keep}
            onClose={() => {
              setEditing(false)
              focus.giveBack()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
