import { useMemo, useRef, useState } from 'react'
import { Alert, Button, Loader, Stack, Text, TextInput } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { catalogueQuery, useInventoryAction } from '../api'
import type { ItemDefinition } from '../domain/item'
import { DefinitionEditor, type GiveOutcome } from './definition-editor'
import { PickList } from './pick-list'
import { useBaseChoice } from './use-base-choice'
import { useSecretChoice } from './use-secret-choice'
import { WayRow, WayRows } from './way-rows'
import { Stepper } from './stepper'
import { newRequestId } from '@/shared/lib/request-id'
import { localizedName } from '@/shared/lib/translations'
import { AnvilGlyph } from '@/shared/ui/glyphs/drawings/anvil'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { LoadError } from '@/shared/ui/load-error'
import '@/shared/ui/pick-dock.css'

type Step = 'choose' | 'existing' | 'create'

/** DM "Add item" on a character's satchel: give an existing storeroom item, or forge a new one
 * that lands in this satchel (RYT-032). Each pick and amount keeps its own idempotency key. */
export function AddItemChooser({
  campaignId,
  character,
  onClose,
  onDone,
}: {
  campaignId: string
  character: { id: string; name: string }
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const phone = usePhone()
  const [step, setStep] = useState<Step>('choose')
  const catalogue = useQuery({
    ...catalogueQuery(state.user!.id, campaignId),
    enabled: step === 'existing',
  })
  const action = useInventoryAction(campaignId)
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [amount, setAmount] = useState<number | null>(1)
  const [failed, setFailed] = useState<'addItem.error' | 'secret.error.curseText' | null>(null)
  const requests = useRef(new Map<string, string>())
  const items = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase()
    return (catalogue.data ?? [])
      .filter(
        (item) =>
          !item.archived &&
          !item.hidden &&
          [item.name, localizedName(item, i18n.language)].some((name) =>
            name.toLocaleLowerCase().includes(needle),
          ),
      )
      .sort((a, b) =>
        localizedName(a, i18n.language).localeCompare(
          localizedName(b, i18n.language),
          i18n.language,
        ),
      )
  }, [catalogue.data, search, i18n.language])
  const item = catalogue.data?.find((d) => d.id === picked && !d.archived) ?? null
  const base = useBaseChoice(campaignId)
  const secret = useSecretChoice(campaignId, item)
  // What the last press made to be given: a retry gives the same.
  const ready = useRef<{ from: string; face: string; made: ItemDefinition } | null>(null)
  const give = async () => {
    if (!item || action.isPending) return
    const whole = await base.resolve(item)
    if (!whole) return
    setFailed(null)
    const face = JSON.stringify(secret.face)
    let made = ready.current?.made
    if (!made || ready.current?.from !== whole.id || ready.current.face !== face)
      try {
        made = await secret.resolve(whole)
      } catch (error) {
        return setFailed(
          (error as Error).message === 'curseText' ? 'secret.error.curseText' : 'addItem.error',
        )
      }
    ready.current = { from: whole.id, face, made }
    const quantity = amount ?? 1
    const key = `${made.id}:${quantity}`
    if (!requests.current.has(key)) requests.current.set(key, newRequestId())
    try {
      await action.mutateAsync({
        kind: 'grant',
        characterId: character.id,
        definitionId: made.id,
        amount: quantity,
        requestId: requests.current.get(key),
      })
      onDone(
        t('addItem.given', {
          item: localizedName(made, i18n.language),
          amount: quantity,
          name: character.name,
        }),
      )
    } catch {
      setFailed('addItem.error')
    }
  }
  if (step === 'create')
    return (
      <DefinitionEditor
        campaignId={campaignId}
        definition={null}
        allowGive
        initialGive={[character.id]}
        title={t('store.createFor', { name: character.name })}
        returnFocusToOpener={false}
        onClose={onClose}
        onSaved={(saved: ItemDefinition, outcome?: GiveOutcome) =>
          onDone(
            outcome?.failed.length
              ? t('store.givePartial', { name: saved.name, names: outcome.failed.join(', ') })
              : outcome?.given.length
                ? t('store.createdFor', { name: saved.name, names: outcome.given.join(', ') })
                : t('catalogue.savedName', { name: saved.name }),
          )
        }
      />
    )
  return (
    <Drawer
      opened
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? (step === 'choose' ? 'auto' : '92%') : 480}
      title={t('addItem.title', { name: character.name })}
      onClose={() => !action.isPending && onClose()}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      className="add-item-drawer"
    >
      {base.dialog}
      {step === 'choose' && (
        <WayRows label={t('addItem.title', { name: character.name })}>
          <WayRow
            autoFocus
            icon={<ChestGlyph size={26} aria-hidden="true" />}
            title={t('addItem.existing')}
            hint={t('addItem.existingHint')}
            onClick={() => setStep('existing')}
          />
          <WayRow
            icon={<AnvilGlyph size={26} aria-hidden="true" />}
            title={t('addItem.create')}
            hint={t('addItem.createHint', { name: character.name })}
            onClick={() => setStep('create')}
          />
        </WayRows>
      )}
      {step === 'existing' && (
        <Stack gap="md">
          <Button
            variant="subtle"
            w="fit-content"
            leftSection={<ArrowLeft size={16} aria-hidden="true" />}
            disabled={action.isPending}
            onClick={() => setStep('choose')}
          >
            {t('common.back')}
          </Button>
          <TextInput
            label={t('addItem.search')}
            leftSection={<Search size={16} aria-hidden="true" />}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            data-autofocus
          />
          {catalogue.isPending && <Text role="status">{t('common.loading')}</Text>}
          {catalogue.isError && (
            <LoadError error={catalogue.error} onRetry={() => void catalogue.refetch()} />
          )}
          {catalogue.data && catalogue.data.every((d) => d.archived) && (
            <Stack gap="xs" align="flex-start">
              <Text>{t('addItem.empty')}</Text>
              <Button
                variant="light"
                leftSection={<AnvilGlyph size={18} aria-hidden="true" />}
                onClick={() => setStep('create')}
              >
                {t('addItem.create')}
              </Button>
            </Stack>
          )}
          {catalogue.data && items.length === 0 && search.trim() && (
            <Text c="dimmed">{t('store.noMatch')}</Text>
          )}
          {items.length > 0 && (
            <PickList
              label={t('addItem.pickGroup')}
              selected={picked}
              disabled={action.isPending}
              onPick={(id) => {
                setPicked(id)
                setFailed(null)
              }}
              entries={items.map((entry) => ({
                id: entry.id,
                name: localizedName(entry, i18n.language),
                meta: [t(`inventory.category.${entry.category}`)],
                item: entry,
              }))}
            />
          )}
          <div className="pick-dock">
            {item && (
              <Stepper
                label={t('inventory.card.amount')}
                min={1}
                max={1000}
                value={amount}
                onChange={setAmount}
                disabled={action.isPending}
              />
            )}
            {secret.node}
            {failed && (
              <Alert color="red" role="alert" my="xs">
                {t(failed)}
              </Alert>
            )}
            <Button
              size="lg"
              fullWidth
              mt="xs"
              aria-busy={action.isPending}
              aria-disabled={action.isPending || !item || undefined}
              disabled={!item && !action.isPending}
              leftSection={action.isPending ? <Loader size={16} /> : undefined}
              onClick={() => void give()}
            >
              {item
                ? action.isPending
                  ? t('addItem.giving', { name: character.name })
                  : failed
                    ? t('common.retry')
                    : t('addItem.give', { amount: amount ?? 1, name: character.name })
                : t('addItem.pickFirst')}
            </Button>
          </div>
        </Stack>
      )}
    </Drawer>
  )
}
