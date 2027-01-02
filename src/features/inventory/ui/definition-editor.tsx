import { useRef, useState } from 'react'
import { Alert, Button, Loader, Stack, Text } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { rosterQuery, useInventoryAction } from '../api'
import {
  attachItemImage,
  discardItemUpload,
  loadDefinitionImpact,
  uploadItemImage,
  type DefinitionImpact,
} from '../data/repository'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import type { DefinitionDraft, ItemDefinition } from '../domain/item'
import { Forge, type EditorStart, type ForgeExtra } from './forge'
import { ItemThing } from './item-thing'
import { useHowSeen } from './use-how-seen'
import { CharacterPortrait } from './portrait'
import { PriceSyncDialog } from './price-sync'
import { newRequestId } from '@/shared/lib/request-id'
import { useItemImage } from './item-image'
import { ItemImageField } from './item-image-field'

export type GiveOutcome = {
  given: string[]
  failed: string[]
  /** RYT-293: it is in the storeroom and nobody was given it, as the DM preferred when asked. */
  kept?: boolean
}
type PendingSync = {
  item: ItemDefinition
  outcome?: GiveOutcome
  listings: DefinitionImpact['listings']
}

/** One editor, independent of any character. Save the definition once before media work. */
export function DefinitionEditor({
  campaignId,
  definition,
  onSaved,
  onClose,
  allowGive = false,
  initialGive,
  title,
  initialName,
  start,
  returnFocusToOpener = true,
}: {
  campaignId: string
  definition: ItemDefinition | null
  /** `outcome` lists the character names that received (or failed to receive) the new item;
   * `repriced` counts shop listings moved to a changed value (RYT-032). */
  onSaved: (item: ItemDefinition, outcome?: GiveOutcome, repriced?: number) => void
  onClose: () => void
  /** Offer "Give to" roster chips so a new item can be created for characters (RYT-027). */
  allowGive?: boolean
  initialGive?: string[]
  /** Drawer title override, e.g. "New item for Arin". */
  title?: string
  /** Name of a new item, e.g. the text searched without results. */
  initialName?: string
  /** RYT-206: how a new item starts; without it the editor asks. */
  start?: EditorStart
  /** Set to false when the caller returns focus itself (e.g. editors opened from a link). */
  returnFocusToOpener?: boolean
}) {
  const { t } = useTranslation()
  const { state, controller } = useAuth()
  const userId = state.user!.id
  const cache = useQueryClient()
  const action = useInventoryAction(campaignId)
  const roster = useQuery({
    ...rosterQuery(userId, campaignId),
    enabled: allowGive && !definition,
  })
  const pendingGive = useRef<{ characterIds: string[]; amount: number }>({
    characterIds: [],
    amount: 1,
  })
  const grantRequests = useRef(new Map<string, string>())
  const secret = useHowSeen(campaignId, t('store.give'))
  const givenAs = useRef<ItemDefinition | null>(null)
  // RYT-192 (P1 A): a new item can start from a Forge draft, which fills the form.
  const ForgePanel = useAiTools()?.ForgePanel
  const [seed, setSeed] = useState<{ draft: DefinitionDraft; serial: number } | null>(null)
  // A Forge draft on screen, being written or opened in the form asks before closing.
  const [forgePending, setForgePending] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<ItemDefinition | null>(null)
  const [sync, setSync] = useState<PendingSync | null>(null)
  const picture = useItemImage(() => setError(t('catalogue.imageInvalid')))
  const { image, preview } = picture
  const busy = saving || picture.converting
  const setBusy = setSaving
  const opener = useRef(document.activeElement as HTMLElement | null)
  const restoreFocus = () =>
    requestAnimationFrame(() => {
      if (returnFocusToOpener && opener.current?.isConnected) opener.current.focus()
    })
  const { ofFace } = useClassEmblemsFor(state.user?.id)
  const upload = useRef<string | null>(null)
  const requestId = useRef(newRequestId())
  const definitionRequest = useRef({ payload: '', id: newRequestId() })
  const message = (failure: unknown) =>
    failure instanceof Error && failure.message === 'stale'
      ? t('inventory.error.stale')
      : failure instanceof Error && failure.message === 'cents'
        ? t('inventory.error.cents')
        : failure instanceof Error && failure.message === 'storageQuota'
          ? t('common.storageQuota')
          : t('catalogue.saveError')
  const finish = async (item: ItemDefinition) => {
    if (!navigator.onLine || controller?.getSnapshot().user?.id !== userId)
      throw new Error('unavailable')
    let path = item.image_path ?? null
    if (image !== undefined) {
      if (image && !upload.current)
        upload.current = await uploadItemImage(campaignId, item.id, image)
      path = image ? upload.current : null
      await attachItemImage(campaignId, item.id, item.revision, path, requestId.current)
    }
    // Grants run after the definition exists; each target keeps a stable idempotency key so a
    // retry after a partial failure never doubles an already granted stack.
    const outcome: GiveOutcome = { given: [], failed: [] }
    // RYT-293 (D1): what has a secret is given as what it seems, and that is asked before anybody has it.
    const gives = pendingGive.current.characterIds.length > 0
    const made = gives ? (givenAs.current ?? (await secret.ask(item))) : null
    givenAs.current = made
    const nameOf = (id: string) => roster.data?.find((c) => c.id === id)?.name ?? id
    for (const characterId of made ? pendingGive.current.characterIds : []) {
      const key = `${made!.id}:${characterId}`
      if (!grantRequests.current.has(key)) grantRequests.current.set(key, newRequestId())
      try {
        await action.mutateAsync({
          kind: 'grant',
          characterId,
          definitionId: made!.id,
          amount: pendingGive.current.amount,
          requestId: grantRequests.current.get(key),
        })
        outcome.given.push(nameOf(characterId))
      } catch {
        outcome.failed.push(nameOf(characterId))
      }
    }
    pendingGive.current = { characterIds: [], amount: 1 }
    await cache.invalidateQueries({ queryKey: ['private', userId, 'campaign', campaignId] })
    const final = {
      ...item,
      image_path: path,
      revision: item.revision + (image !== undefined ? 1 : 0),
    }
    // Asked how it would be seen, they thought better of giving it.
    if (gives && !made) outcome.kept = true
    const given =
      outcome.given.length || outcome.failed.length || outcome.kept ? outcome : undefined
    // A changed value offers to reprice the shops that still sell the item (RYT-032). A failed
    // check never blocks the save that already happened.
    if (definition && final.value_gp !== null && final.value_gp !== definition.value_gp) {
      try {
        const impact = await loadDefinitionImpact(campaignId, final.id)
        const listings = impact.listings.filter((l) => l.price !== final.value_gp)
        if (listings.length) {
          setSync({ item: final, outcome: given, listings })
          return
        }
      } catch {
        /* Keep the prices; the DM can still edit listings in Shops. */
      }
    }
    onSaved(final, given)
    restoreFocus()
  }
  const save = async (draft: DefinitionDraft, give: ForgeExtra) => {
    pendingGive.current = definition
      ? { characterIds: [], amount: 1 }
      : { characterIds: give.characterIds, amount: give.amount }
    setError(null)
    setBusy(true)
    try {
      const payload = JSON.stringify(draft)
      if (definitionRequest.current.payload !== payload)
        definitionRequest.current = { payload, id: newRequestId() }
      const result = await action.mutateAsync({
        kind: 'define',
        requestId: definitionRequest.current.id,
        definitionId: definition?.id ?? null,
        expectedRevision: definition?.revision ?? null,
        draft,
      })
      if (!('definitionId' in result)) throw new Error('unavailable')
      const item: ItemDefinition = {
        ...draft,
        weight_tenths: Math.round(draft.weight_lb * 10),
        id: result.definitionId,
        campaign_id: campaignId,
        origin: definition?.origin ?? draft.origin ?? 'dm',
        archived: false,
        created_by: definition?.created_by ?? userId,
        revision: definition ? definition.revision + 1 : 0,
        image_path: definition?.image_path ?? null,
        basic_key: definition?.basic_key ?? null,
        is_template: definition?.is_template ?? false,
      }
      setSaved(item)
      await finish(item)
    } catch (failure) {
      setError(message(failure))
    } finally {
      setBusy(false)
    }
  }
  const close = async () => {
    if (busy) return
    if (upload.current) {
      try {
        await discardItemUpload(campaignId, upload.current)
      } catch {
        setError(t('catalogue.cleanupError'))
        return
      }
    }
    onClose()
    restoreFocus()
  }
  if (sync)
    return (
      <PriceSyncDialog
        campaignId={campaignId}
        definitionId={sync.item.id}
        name={sync.item.name}
        price={sync.item.value_gp ?? 0}
        listings={sync.listings}
        onDone={(repriced) => {
          onSaved(sync.item, sync.outcome, repriced)
          restoreFocus()
        }}
      />
    )
  // What is asked about it stands alone: under it there is nothing left to do.
  if (saved && secret.dialog) return secret.dialog
  if (saved)
    return (
      <Drawer
        returnFocus={false}
        opened
        onClose={() => void close()}
        title={t('catalogue.saved')}
        closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
      >
        <Stack>
          <Text>{t('catalogue.mediaPending')}</Text>
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          <Button
            aria-disabled={busy || undefined}
            aria-busy={busy}
            leftSection={busy ? <Loader size={16} /> : undefined}
            onClick={async () => {
              if (busy) return
              setBusy(true)
              setError(null)
              try {
                await finish(saved)
              } catch (failure) {
                setError(message(failure))
              } finally {
                setBusy(false)
              }
            }}
          >
            {t('common.retry')}
          </Button>
          <Button variant="subtle" disabled={busy} onClick={() => void close()}>
            {t('common.close')}
          </Button>
        </Stack>
      </Drawer>
    )
  return (
    <Forge
      key={seed?.serial ?? 0}
      initial={seed?.draft}
      unsaved={forgePending || seed !== null}
      start={start}
      lead={
        !definition && ForgePanel && !seed ? (
          <section className="forge-describe" aria-label={t('aiForge.title')}>
            <ForgePanel
              kind="item"
              embedded
              onPending={setForgePending}
              onDraft={(forged) => {
                if (forged.kind === 'item')
                  setSeed({ draft: forged.draft as DefinitionDraft, serial: Date.now() })
              }}
            />
          </section>
        ) : undefined
      }
      campaignId={campaignId}
      definition={definition}
      mode="dm"
      targets={
        allowGive && !definition
          ? (roster.data ?? []).map((c) => ({
              id: c.id,
              name: c.name,
              portrait: (
                <CharacterPortrait
                  campaignId={campaignId}
                  characterId={c.id}
                  name={c.name}
                  path={c.portraitPath}
                  size={40}
                  emblem={ofFace(c.classKey)}
                />
              ),
            }))
          : []
      }
      initialGive={initialGive}
      initialName={initialName}
      title={title}
      pending={busy}
      error={error}
      onSave={(draft, give) => void save(draft, give)}
      onClose={() => void close()}
      image={image === null ? null : preview}
      media={
        <ItemImageField
          id={campaignId}
          busy={busy}
          preview={preview}
          removed={image === null}
          stored={definition?.image_path ? <ItemThing item={definition} size={64} print /> : null}
          onPick={(file) => {
            setError(null)
            void picture.pick(file)
          }}
          onRemove={() => {
            setError(null)
            picture.remove()
          }}
        />
      }
    />
  )
}
