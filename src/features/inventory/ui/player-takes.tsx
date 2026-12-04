import { useRef, useState } from 'react'
import { Alert, Button, CloseButton, Group, Loader, Stack, Switch, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { PackagePlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { newRequestId } from '@/shared/lib/request-id'
import {
  takeablePackItemsQuery,
  useBasicImport,
  useCampaignItemCatalogue,
  useSetPlayersTakePackItems,
} from '../api'
import { importBatches, toImportItem } from '../domain/catalogue'
import { itemCategories, type ItemDefinition } from '../domain/item'
import './catalogue.css'

/**
 * RYT-222 (P6 A): the DM's switch letting Players take common items of the campaign's packs on
 * their own. Off by default; off, Players take only the basic items already in the storeroom.
 */
export function TakePackItemsSwitch({
  campaignId,
  onChanged,
}: {
  campaignId: string
  onChanged?: () => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const setting = useQuery(takeablePackItemsQuery(state.user!.id, campaignId, ''))
  const save = useSetPlayersTakePackItems(campaignId)
  const enabled = save.isPending ? save.variables === true : setting.data?.enabled === true
  return (
    <Stack gap={4}>
      <Switch
        className="take-switch"
        size="md"
        checked={enabled}
        disabled={!setting.data}
        aria-busy={save.isPending || undefined}
        label={t('items.take.switch')}
        description={t(enabled ? 'items.take.switchOn' : 'items.take.switchOff')}
        onChange={(event) => {
          if (save.isPending) return
          onChanged?.()
          save.mutate(event.currentTarget.checked)
        }}
      />
      {save.isError && (
        <Text size="sm" c="red" role="alert">
          {t('items.take.switchError')}
        </Text>
      )}
    </Stack>
  )
}

/**
 * RYT-222 (P5 C): what Players can take on their own, said where the DM keeps the storeroom when
 * the answer is "nothing yet", with the common items of the campaign's packs one tap away.
 */
export function PlayerTakesNotice({
  campaignId,
  definitions,
  onChoose,
  onDone,
  onHide,
}: {
  campaignId: string
  /** Every storeroom item, archived ones too. */
  definitions: readonly ItemDefinition[]
  /** Opens the full import to pick categories and packs; focus returns to the trigger. */
  onChoose: (trigger: HTMLElement) => void
  onDone: (message: string) => void
  /** The DM hid the notice: focus goes back to the storeroom. */
  onHide: () => void
}) {
  const hiddenKey = `rytta-takes-notice-hidden:${campaignId}`
  const [hidden, setHidden] = useState(() => localStorage.getItem(hiddenKey) === '1')
  // Players already have something to take: nothing to say, and nothing to read from the packs.
  if (hidden || definitions.some((d) => d.basic_key && !d.archived)) return null
  return (
    <TakesNotice
      campaignId={campaignId}
      definitions={definitions}
      onChoose={onChoose}
      onDone={onDone}
      onHide={() => {
        localStorage.setItem(hiddenKey, '1')
        setHidden(true)
        onHide()
      }}
    />
  )
}

function TakesNotice({
  campaignId,
  definitions,
  onChoose,
  onDone,
  onHide,
}: {
  campaignId: string
  definitions: readonly ItemDefinition[]
  onChoose: (trigger: HTMLElement) => void
  onDone: (message: string) => void
  onHide: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const setting = useQuery(takeablePackItemsQuery(state.user!.id, campaignId, ''))
  // Turned on here, the notice stays to say so (and to turn it back off); already on, it has
  // nothing to say.
  const [changedHere, setChangedHere] = useState(false)
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const catalogue = useCampaignItemCatalogue(campaignId)
  const importer = useBasicImport(campaignId)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const requests = useRef(new Map<string, string>())
  const imported = new Set(definitions.flatMap((d) => (d.basic_key ? [d.basic_key] : [])))
  const common = (catalogue.data?.items ?? []).filter(
    (item) => (item.rarity ?? 'common') === 'common',
  )
  const batches = importBatches(common, new Set(itemCategories), imported)
  const count = batches.reduce((sum, batch) => sum + batch.length, 0)
  const bring = async () => {
    if (!catalogue.data || busy || count === 0) return
    setBusy(true)
    setFailed(false)
    let created = 0
    try {
      for (const batch of batches) {
        const items = batch.map((item) => toImportItem(item, language, catalogue.data.descriptions))
        const key = JSON.stringify(items)
        if (!requests.current.has(key)) requests.current.set(key, newRequestId())
        const result = await importer.mutateAsync({ items, requestId: requests.current.get(key)! })
        created += result.created_count
      }
      onDone(t('items.take.brought', { count: created }))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  if (!setting.data || (setting.data.enabled && !changedHere)) return null
  const on = setting.data.enabled
  return (
    <section className="takes-notice" aria-labelledby="takes-notice-title">
      <div className="takes-notice-head">
        <Text fw={600} id="takes-notice-title">
          {t(on ? 'items.take.noticeTitleOn' : 'items.take.noticeTitle')}
        </Text>
        <CloseButton size="lg" aria-label={t('items.take.hide')} onClick={onHide} />
      </div>
      {!on && <Text size="sm">{t('items.take.noticeBody')}</Text>}
      {failed && (
        <Alert color="red" role="alert">
          {t('items.import.error')}
        </Alert>
      )}
      <Group gap="xs">
        {/* The storeroom keeps New item as its one filled action. */}
        <Button
          variant="outline"
          leftSection={busy ? <Loader size={16} /> : <PackagePlus size={18} aria-hidden="true" />}
          aria-busy={busy}
          aria-disabled={busy || !catalogue.data || count === 0 || undefined}
          onClick={() => void bring()}
        >
          {catalogue.data && count > 0
            ? t('items.take.bring', { count })
            : t('items.take.bringNone')}
        </Button>
        <Button variant="subtle" onClick={(event) => onChoose(event.currentTarget)} disabled={busy}>
          {t('items.take.choose')}
        </Button>
      </Group>
      <TakePackItemsSwitch campaignId={campaignId} onChanged={() => setChangedHere(true)} />
    </section>
  )
}
