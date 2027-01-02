import { Suspense, useState } from 'react'
import { Button, Switch } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { lazyPart } from '@/shared/lib/failed-parts'
import { useCampaignItemCatalogue, useDisguise } from '../api'
import type { ItemDefinition } from '../domain/item'
import { mayHide, proposedFace, type Face } from '../domain/secrets'
import { CurseTold } from './curse-told'
import { TwoFaces } from './two-faces'
import { useFocusBack } from './use-focus-back'
import './secret.css'

const FaceEditor = lazyPart(() =>
  import('./face-editor').then((module) => ({ default: module.FaceEditor })),
)

/**
 * RYT-293 (D1): as the DM gives something, whether it goes unidentified, with both faces in sight. `resolve` answers
 * the definition to give: the item itself, or what it seems. The caller renders `node`; nothing when the item has
 * nothing to hide.
 */
export function useSecretChoice(campaignId: string, item: ItemDefinition | null, hide = false) {
  const { t, i18n } = useTranslation()
  const disguise = useDisguise(campaignId)
  const able = Boolean(item && !item.hidden && mayHide(item))
  const packs = useCampaignItemCatalogue(campaignId, able)
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const basics = packs.data?.items ?? []
  // What was written here belongs to the item that it was written for.
  const [written, setWritten] = useState<{ id: string; face: Face } | null>(null)
  const [editing, setEditing] = useState(false)
  const focus = useFocusBack()
  const faceOf = (one: ItemDefinition) =>
    written && written.id === item?.id
      ? written.face
      : { ...proposedFace(one, basics, language), ...(hide && { hidden: true }) }
  const face = item && able ? faceOf(item) : null
  const set = (next: Face) => item && setWritten({ id: item.id, face: next })
  const resolve = async (made: ItemDefinition): Promise<ItemDefinition> => {
    if (!item || !able) return made
    // A magic weapon that has just been given its type is proposed as that type.
    const own = faceOf(item)
    const proposed = proposedFace(made, basics, language)
    const last =
      made.id !== item.id && own.name === proposedFace(item, basics, language).name && !item.face
        ? { ...proposed, hidden: own.hidden, curse: own.curse }
        : own
    if (!last.hidden && !(made.properties.curse && last.curse !== 'told')) return made
    return disguise(made, last)
  }
  const node = item && face && (
    <div className="secret-choice">
      <Switch
        size="md"
        label={t('secret.unidentified')}
        checked={face.hidden}
        onChange={(event) => set({ ...face, hidden: event.currentTarget.checked })}
      />
      {face.hidden && (
        <>
          <TwoFaces item={item} face={face} />
          <Button
            variant="subtle"
            onClick={() => {
              focus.keep()
              setEditing(true)
            }}
          >
            {t('secret.change')}
          </Button>
        </>
      )}
      {item.properties.curse && (
        <CurseTold value={face.curse} onChange={(curse) => set({ ...face, curse })} />
      )}
      {editing && (
        <Suspense fallback={null}>
          <FaceEditor
            campaignId={campaignId}
            item={item}
            face={face}
            save={t('common.save')}
            onSave={(next) => {
              set(next)
              setEditing(false)
              focus.giveBack()
            }}
            onClose={() => {
              setEditing(false)
              focus.giveBack()
            }}
          />
        </Suspense>
      )}
    </div>
  )
  return { node, resolve, face }
}
