import { useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import {
  ItemThing,
  keepsOf,
  layersOf,
  useArmed,
  useInventoryAction,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { NumberChange } from '../../domain/equipment-numbers'
import { Changes } from './changes'

export type HiddenThing = { stack: ItemStack; definition: ItemDefinition }

/**
 * RYT-293 (D2): what a character carries without knowing what it is, with both faces, and the next thing to be known
 * told from here with two presses: once its Player has seen it there is no way back.
 */
export function PartyHidden({
  campaignId,
  who,
  things,
  definitions,
  changes,
}: {
  campaignId: string
  who: string
  things: HiddenThing[]
  definitions: ReadonlyMap<string, ItemDefinition>
  /** The numbers of the character if what is hidden counted (I2). */
  changes: NumberChange[]
}) {
  const { t, i18n } = useTranslation()
  const action = useInventoryAction(campaignId)
  const { armed: sure, setArmed: setSure, props: armed } = useArmed<string>()
  const [notice, setNotice] = useState('')
  const said = useRef<HTMLParagraphElement>(null)
  const name = (item: ItemDefinition) => localizedName(item, i18n.language)
  const tell = ({ stack }: HiddenThing, next: ItemDefinition) => {
    if (action.isPending) return
    if (sure !== stack.id) return setSure(stack.id)
    setSure(null)
    setNotice('')
    action.mutate(
      { kind: 'unveil', itemId: stack.id, expectedRevision: stack.revision, step: 'tell' },
      {
        onSuccess: () => {
          setNotice(t('secret.dm.told', { name: name(next) }))
          // The button goes with what it told.
          focusWhenReady(() => said.current)
        },
      },
    )
  }
  return (
    <div className="party-hidden">
      <ul className="rows" aria-label={t('secret.party.of', { name: who })}>
        {things.map((thing) => {
          const { stack, definition } = thing
          const [, next, ...after] = layersOf(definition, definitions)
          if (!next) return null
          const curse = [next, ...after].find((layer) => layer.properties.curse)
          const identity = definition.hidden?.layer === 'identity'
          return (
            <li key={stack.id} className="rows-line">
              <span className="rows-face">
                <ItemThing item={definition} size={44} />
              </span>
              <span className="rows-words">
                <span className="rows-name user-copy">{name(definition)}</span>
                {identity && (
                  <span className="rows-note user-copy">
                    {t('secret.party.is', { name: name(next) })}
                  </span>
                )}
                {curse && (
                  <span className="rows-note party-hidden-curse user-copy">
                    {[
                      t('secret.curse'),
                      ...keepsOf(curse).map((keep) => t(`secret.party.keep.${keep}`)),
                    ].join(' · ')}
                  </span>
                )}
                {sure === stack.id && (
                  <span className="rows-note" role="status">
                    {t('secret.dm.noWayBack')}
                  </span>
                )}
              </span>
              <span className="rows-act">
                <Button
                  variant={sure === stack.id ? 'filled' : 'default'}
                  aria-disabled={action.isPending || undefined}
                  aria-label={t(sure === stack.id ? 'secret.party.tellSure' : 'secret.party.tell', {
                    name: name(definition),
                    who,
                  })}
                  {...armed(stack.id)}
                  onClick={() => tell(thing, next)}
                >
                  {t(sure === stack.id ? 'secret.dm.tellSure' : 'secret.dm.tell')}
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      {changes.length > 0 && (
        <p className="party-notice">
          {t('secret.dm.withHidden')} <Changes changes={changes} />
        </p>
      )}
      <p ref={said} tabIndex={-1} aria-live="polite" className="party-notice">
        {action.isError ? t('inventory.error.unavailable') : notice}
      </p>
    </div>
  )
}
