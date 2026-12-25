import { useId, useRef, useState } from 'react'
import { Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { newRequestId } from '@/shared/lib/request-id'
import { useProposeChange, useProposeItem } from '../api'
import {
  definitionToDraft,
  type DefinitionDraft,
  type ItemDefinition,
  type ItemStack,
} from '../domain/item'
import { Forge, type ForgeExtra } from './forge'
import { ItemThing } from './item-thing'
import { useItemImage } from './item-image'
import { ItemImageField } from './item-image-field'

const blank = (name: string): DefinitionDraft => ({
  name,
  category: 'gear',
  icon: 'package',
  rarity: 'common',
  weight_lb: 0,
  value_gp: null,
  description: '',
  translations: null,
  slot_kind: 'none',
  properties: {},
})

/** The item as it is now, without its price: a Player never sees or sets it. */
const fromItem = (definition: ItemDefinition): DefinitionDraft => ({
  ...definitionToDraft(definition),
  value_gp: null,
})

const errorKeys = {
  tooMany: 'items.propose.tooMany',
  changePending: 'items.change.pending',
  gone: 'items.change.gone',
  forbidden: 'inventory.error.forbidden',
  cents: 'inventory.error.cents',
} as const

/**
 * A Player's proposal to the DM: a new item (RYT-105), or a change to one a character carries
 * (RYT-224), with an optional picture and its art prompt (RYT-220).
 */
export function ProposalForm({
  campaignId,
  character,
  initialName = '',
  change,
  onSent,
  onClose,
}: {
  campaignId: string
  character: { id: string; name: string }
  initialName?: string
  change?: { stack: ItemStack; definition: ItemDefinition }
  /** The message for the page: sent, or sent without the picture. */
  onSent: (message: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const proposeNew = useProposeItem(campaignId)
  const proposeChange = useProposeChange(campaignId)
  const pending = proposeNew.isPending || proposeChange.isPending
  const [error, setError] = useState<string | null>(null)
  const picture = useItemImage(() => setError(t('catalogue.imageInvalid')))
  const request = useRef({ payload: '', id: newRequestId(), image: newRequestId() })
  const busy = pending || picture.converting
  // RYT-221 (P3 B): the Forge fills a new proposal, or revises the item for a change, and writes
  // the DM a balance note.
  const ProposalForge = useAiTools()?.ProposalForge
  const [seed, setSeed] = useState<{ draft: DefinitionDraft; serial: number } | null>(null)
  const [forgePending, setForgePending] = useState(false)
  const [balance, setBalance] = useState('')

  const send = (draft: DefinitionDraft, extra: ForgeExtra) => {
    const payload = {
      name: draft.name,
      description: draft.description,
      ...(draft.translations ? { translations: draft.translations } : {}),
      category: draft.category,
      icon: draft.icon,
      rarity: draft.rarity,
      slot_kind: draft.slot_kind,
      properties: draft.properties,
      weight_lb: draft.weight_lb,
      ...(extra.suggestedGp === null ? {} : { suggested_value_gp: extra.suggestedGp }),
      ...(balance.trim() ? { balance_note: balance.trim() } : {}),
    }
    const key = JSON.stringify([payload, change ? change.stack.id : extra.amount])
    if (request.current.payload !== key)
      request.current = { payload: key, id: newRequestId(), image: newRequestId() }
    const image = picture.image instanceof Blob ? picture.image : undefined
    const done = {
      onError: (failure: Error) =>
        setError(
          t(errorKeys[failure.message as keyof typeof errorKeys] ?? 'inventory.error.unavailable'),
        ),
      onSuccess: (sent: { pictureFailed: boolean }) => {
        const name = draft.name
        onSent(
          sent.pictureFailed
            ? t('items.propose.sentWithoutPicture', { name })
            : t(change ? 'items.change.sent' : 'items.propose.sent', { name }),
        )
      },
    }
    setError(null)
    if (change)
      proposeChange.mutate(
        {
          itemId: change.stack.id,
          draft: payload,
          requestId: request.current.id,
          image,
          imageRequestId: request.current.image,
        },
        done,
      )
    else
      proposeNew.mutate(
        {
          draft: payload,
          characterId: character.id,
          quantity: extra.amount,
          requestId: request.current.id,
          image,
          imageRequestId: request.current.image,
        },
        done,
      )
  }

  // The item's own picture, its pack picture or its painting: what it shows now (RYT-224).
  const stored = change ? <ItemThing item={change.definition} size={64} print /> : null

  return (
    <Forge
      key={seed?.serial ?? 0}
      campaignId={campaignId}
      definition={null}
      storedPicture={
        change && {
          image_path: change.definition.image_path ?? null,
          basic_key: change.definition.basic_key ?? null,
        }
      }
      initial={seed?.draft ?? (change ? fromItem(change.definition) : blank(initialName))}
      mode={change ? 'change' : 'proposal'}
      title={
        change
          ? t('items.change.titleFor', { name: change.definition.name })
          : t('items.propose.titleFor', { name: character.name })
      }
      targets={[]}
      pending={busy}
      error={error}
      unsaved={
        picture.image instanceof Blob || forgePending || seed !== null || balance.trim() !== ''
      }
      lead={
        ProposalForge && !seed ? (
          <section className="forge-describe" aria-label={t('aiForge.title')}>
            <ProposalForge
              embedded
              base={change ? fromItem(change.definition) : undefined}
              onPending={setForgePending}
              onDraft={(forged) => {
                if (forged.kind !== 'item') return
                setSeed({ draft: forged.draft as DefinitionDraft, serial: Date.now() })
                if (forged.balanceNote) setBalance(forged.balanceNote)
              }}
            />
          </section>
        ) : undefined
      }
      image={picture.image === null ? null : picture.preview}
      media={
        <ItemImageField
          id={id}
          busy={busy}
          preview={picture.preview}
          removed={picture.image === null}
          stored={stored}
          keepStored={Boolean(change)}
          onPick={(file) => {
            setError(null)
            void picture.pick(file)
          }}
          onRemove={() => {
            setError(null)
            if (change) void picture.pick(null)
            else picture.remove()
          }}
        />
      }
      note={
        <Textarea
          label={t('items.propose.balance')}
          autosize
          minRows={2}
          maxLength={1000}
          value={balance}
          onChange={(event) => setBalance(event.currentTarget.value)}
        />
      }
      onSave={send}
      onClose={() => {
        if (pending) return
        onClose()
      }}
    />
  )
}
