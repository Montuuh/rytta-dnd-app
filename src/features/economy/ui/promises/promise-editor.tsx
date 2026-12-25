import { useRef, useState } from 'react'
import { Alert, Button, Group, NativeSelect, Stack, TextInput, Textarea } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Ban } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { GpInput } from '@/features/inventory'
import { questsQuery } from '@/features/quests'
import { newRequestId } from '@/shared/lib/request-id'
import { Modal } from '@/shared/ui/overlays'
import { goldError } from '../../data/gold-repository'
import type { RewardPromise } from '../../domain/gold'
import { useSavePromise, useSetPromiseStatus } from '../../gold-api'
import '../sheet.css'
import './promises.css'

/**
 * The promise form: what was promised (gold, items or a favour) and who promised it. Only an open
 * promise is edited. On a quest the link is fixed; elsewhere the DM may tie it to a quest.
 */
export function PromiseEditor({
  campaignId,
  promise,
  questId,
  encounterId,
  initialItems = '',
  onClose,
  onSaved,
}: {
  campaignId: string
  promise: RewardPromise | null
  /** Fixed by the quest being edited; otherwise the DM picks one (or none). */
  questId?: string | null
  encounterId?: string | null
  initialItems?: string
  onClose: () => void
  onSaved?: (saved: RewardPromise) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const save = useSavePromise(campaignId)
  const status = useSetPromiseStatus(campaignId)
  const quests = useQuery({ ...questsQuery(userId, campaignId), enabled: questId === undefined })
  const [gold, setGold] = useState<number | null>(promise?.gold ?? null)
  const [items, setItems] = useState(promise?.items_note ?? initialItems)
  const [by, setBy] = useState(promise?.promised_by ?? '')
  const [quest, setQuest] = useState(promise?.quest_id ?? '')
  const [attempted, setAttempted] = useState(false)
  // A new promise keeps its id across retries, so a lost answer cannot create it twice.
  const id = useRef(promise?.id ?? newRequestId())
  const request = useRef({ key: '', id: '' })
  const failure = useRef<HTMLDivElement>(null)
  const valid = (gold ?? 0) > 0 || items.trim() !== ''
  const linked = questId === undefined ? quest || null : questId
  const code = save.error ? goldError(save.error.message) : null

  const submit = () => {
    setAttempted(true)
    if (!valid || save.isPending) return
    const input = {
      questId: linked,
      encounterId: promise ? (promise.encounter_id ?? null) : (encounterId ?? null),
      gold: gold && gold > 0 ? gold : null,
      itemsNote: items,
      promisedBy: by,
    }
    const key = JSON.stringify(input)
    if (request.current.key !== key) request.current = { key, id: newRequestId() }
    save.mutate(
      { id: id.current, revision: promise?.revision ?? 0, input, requestId: request.current.id },
      {
        onSuccess: (saved) => {
          onSaved?.(saved)
          onClose()
        },
        onError: () => requestAnimationFrame(() => failure.current?.focus()),
      },
    )
  }

  return (
    <Modal
      opened
      onClose={() => !save.isPending && onClose()}
      closeOnEscape={!save.isPending}
      title={t(promise ? 'promises.editor.edit' : 'promises.editor.new')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      returnFocus
    >
      <form
        noValidate
        onSubmit={(event) => {
          // This form sits inside other forms of the React tree (the quest editor): it must not submit them.
          event.preventDefault()
          event.stopPropagation()
          submit()
        }}
      >
        <Stack gap="md">
          <GpInput
            data-autofocus
            label={t('promises.editor.gold')}
            description={t('promises.editor.goldHint')}
            value={gold}
            onChange={setGold}
            readOnly={save.isPending}
          />
          <Textarea
            label={t('promises.editor.items')}
            maxLength={2000}
            autosize
            minRows={2}
            maxRows={6}
            value={items}
            readOnly={save.isPending}
            onChange={(event) => setItems(event.currentTarget.value)}
            error={attempted && !valid ? t('promises.editor.needs') : undefined}
          />
          <TextInput
            label={t('promises.editor.by')}
            maxLength={80}
            value={by}
            readOnly={save.isPending}
            onChange={(event) => setBy(event.currentTarget.value)}
          />
          {questId === undefined && (quests.data?.quests.length ?? 0) > 0 && (
            <NativeSelect
              label={t('promises.editor.quest')}
              value={quest}
              disabled={save.isPending}
              onChange={(event) => setQuest(event.currentTarget.value)}
              data={[
                { value: '', label: t('promises.editor.noQuest') },
                ...quests.data!.quests.map((entry) => ({ value: entry.id, label: entry.title })),
              ]}
            />
          )}
          {code && (
            <Alert ref={failure} tabIndex={-1} color="red" role="alert">
              {t(
                code === 'stale'
                  ? 'promises.error.stale'
                  : code === 'quota'
                    ? 'promises.error.quota'
                    : code === 'state'
                      ? 'promises.error.state'
                      : 'promises.error.other',
              )}
            </Alert>
          )}
          {status.isError && (
            <Alert color="red" role="alert">
              {t('promises.error.status')}
            </Alert>
          )}
          <Group justify={promise?.status === 'open' ? 'space-between' : 'flex-end'} gap="xs">
            {promise?.status === 'open' && (
              <Button
                variant="subtle"
                color="red"
                leftSection={<Ban size={18} aria-hidden="true" />}
                aria-label={t('promises.voidAria', {
                  what: promise.gold ? `${promise.gold}` : (promise.items_note ?? ''),
                })}
                loading={status.isPending}
                disabled={save.isPending}
                onClick={() => status.mutate({ promise, status: 'void' }, { onSuccess: onClose })}
              >
                {t('promises.void')}
              </Button>
            )}
            <Button type="submit" loading={save.isPending} disabled={status.isPending}>
              {t(save.isError ? 'common.retry' : 'promises.editor.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
