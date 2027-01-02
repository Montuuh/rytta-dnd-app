import { Suspense, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { Eye, EyeClosed } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { useCampaignItemCatalogue } from '../api'
import type { ItemDefinition } from '../domain/item'
import {
  layersOf,
  mayHide,
  proposedFace,
  truthOf,
  withoutCurse,
  type Face,
} from '../domain/secrets'
import { useItemText } from './item-text'
import { CurseNote } from './seal'
import { useArmed } from './use-armed'
import { useFocusBack } from './use-focus-back'
import './secret.css'

const FaceEditor = lazyPart(() =>
  import('./face-editor').then((module) => ({ default: module.FaceEditor })),
)
type Step = 'tell' | 'lift'

/**
 * RYT-293: for the DM, each layer of something that a character carries, told or not, and the next one told with two
 * presses: once its Player has seen it there is no way back. Under it, the curse lifted and what it seems.
 */
export function SecretLayers({
  campaignId,
  definition,
  definitions,
  attuned,
  worn,
  pending,
  error,
  onStep,
  onHide,
}: {
  campaignId: string
  definition: ItemDefinition
  definitions: ReadonlyMap<string, ItemDefinition>
  attuned: boolean
  worn: boolean
  pending: boolean
  error: string | null
  onStep: (step: Step) => void
  onHide: (face: Face, done: () => void) => void
}) {
  const { t, i18n } = useTranslation()
  const text = useItemText()
  const { armed: sure, setArmed: setSure, props: armed } = useArmed<string>()
  const [editing, setEditing] = useState(false)
  const id = useId()
  const focus = useFocusBack()
  // Each step makes it another item, and takes the button that was pressed: the keyboard stays here.
  const section = useRef<HTMLElement>(null)
  const shown = useRef(definition.id)
  useEffect(() => {
    if (shown.current === definition.id) return
    shown.current = definition.id
    focusWhenReady(() => section.current, { leaving: null })
  }, [definition.id])
  const layers = layersOf(definition, definitions)
  const truth = truthOf(definition, definitions)
  const hides = layers.length > 1
  const packs = useCampaignItemCatalogue(campaignId, editing)
  const cursed = Boolean(truth.properties.curse) && (attuned || worn)
  if (!hides && !cursed && !mayHide(definition)) return null
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const kind = (at: number) =>
    at === 0 && definition.hidden?.layer === 'identity'
      ? 'seems'
      : layers[at - 1]?.hidden?.layer === 'curse'
        ? 'curse'
        : 'is'
  return (
    <section
      ref={section}
      tabIndex={-1}
      className="secret-layers"
      aria-label={t('secret.dm.title')}
    >
      {hides && (
        <ol>
          {layers.map((layer, at) => {
            const which = kind(at)
            const words = localizedDescription(layer, i18n.language)
            return (
              <li key={layer.id} data-told={at === 0 || undefined}>
                {at === 0 ? (
                  <Eye size={22} aria-hidden="true" />
                ) : (
                  <EyeClosed size={22} aria-hidden="true" />
                )}
                <div>
                  <small>
                    {t(`secret.dm.${which}`)}
                    {at === 0 && ` · ${t('secret.dm.knows')}`}
                  </small>
                  <b className="user-copy">{localizedName(layer, i18n.language)}</b>
                  {which === 'curse' ? (
                    <CurseNote item={layer} />
                  ) : (
                    <span className="secret-words user-copy">
                      {(which === 'is' ? text.facts(layer).join(' · ') : '') || withoutCurse(words)}
                    </span>
                  )}
                  {at === 1 &&
                    definition.hidden?.layer === 'identity' &&
                    !definition.hidden.by_rest && (
                      <span className="secret-words">{t('secret.dm.notByRest')}</span>
                    )}
                  {which === 'curse' && layers[at - 1]?.hidden?.acts === false && (
                    <span className="secret-words">{t('secret.dm.keptCurse')}</span>
                  )}
                  {/* Beside its button: a long curse would push it out of sight. */}
                  <p id={`${id}-${layer.id}`} className="secret-warns" aria-live="polite">
                    {sure === layer.id && t('secret.dm.noWayBack')}
                  </p>
                </div>
                {at === 1 && (
                  <Button
                    variant={sure === layer.id ? 'filled' : 'default'}
                    aria-disabled={pending || undefined}
                    aria-describedby={`${id}-${layer.id}`}
                    {...armed(layer.id)}
                    onClick={() => {
                      if (pending) return
                      if (sure !== layer.id) return setSure(layer.id)
                      setSure(null)
                      onStep('tell')
                    }}
                  >
                    {t(sure === layer.id ? 'secret.dm.tellSure' : 'secret.dm.tell')}
                  </Button>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {cursed && hides && (
        <p id={`${id}-lift`} className="secret-warns" aria-live="polite">
          {sure === 'lift' && t('secret.dm.liftTells')}
        </p>
      )}
      <div className="secret-acts">
        {cursed && (
          <Button
            variant={sure === 'lift' ? 'filled' : 'default'}
            aria-disabled={pending || undefined}
            aria-describedby={hides ? `${id}-lift` : undefined}
            {...armed('lift')}
            onClick={() => {
              if (pending) return
              // While something is hidden, lifting the curse tells all of it.
              if (hides && sure !== 'lift') return setSure('lift')
              setSure(null)
              onStep('lift')
            }}
          >
            {t(sure === 'lift' ? 'secret.dm.liftSure' : 'secret.dm.lift')}
          </Button>
        )}
        {(definition.hidden?.layer === 'identity' || !hides) && (
          <Button
            variant="subtle"
            aria-disabled={pending || undefined}
            onClick={() => {
              if (pending) return
              focus.keep()
              setEditing(true)
            }}
          >
            {t(hides ? 'secret.change' : 'secret.dm.hide')}
          </Button>
        )}
      </div>
      {editing && packs.data && (
        <Suspense fallback={null}>
          <FaceEditor
            campaignId={campaignId}
            item={truth}
            // What it seems now is what is written again, not what the storeroom proposes for the next one.
            face={
              hides
                ? {
                    ...proposedFace(truth, packs.data.items, language),
                    name: definition.name,
                    description: definition.description,
                    translations: definition.translations ?? null,
                    looks: definition.properties.looks ?? null,
                    sealed: definition.properties.unidentified === true,
                    by_rest: definition.hidden?.by_rest ?? true,
                  }
                : proposedFace(truth, packs.data.items, language)
            }
            warning={hides ? undefined : t('secret.dm.seenAlready')}
            save={t(hides ? 'common.save' : 'secret.dm.hide')}
            pending={pending}
            error={error}
            onSave={(face) => onHide(face, () => setEditing(false))}
            onClose={() => {
              setEditing(false)
              focus.giveBack()
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
