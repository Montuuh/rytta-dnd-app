import { useEffect, useRef, useState } from 'react'
import { ActionIcon, Alert, Button, Group, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { lootBatchesQuery, useDeleteLootBatch, type LootAllocation } from '@/features/inventory'
import { newRequestId } from '@/shared/lib/request-id'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LoadError } from '@/shared/ui/load-error'
import '@/shared/ui/rows.css'

export type Deleting = { id: string; name: string; requestId: string }

/** The batches saved before; one of them joins what is in the cart. */
export function BatchPicker({
  campaignId,
  deleting,
  onDeleting: setDeleting,
  onPick,
}: {
  campaignId: string
  /** The one whose deletion is being asked: a step the way back goes through. */
  deleting: Deleting | null
  onDeleting: (next: Deleting | null) => void
  onPick: (allocations: LootAllocation[]) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const remove = useDeleteLootBatch(campaignId)
  const place = useRef<HTMLDivElement>(null)
  // Whichever step comes, the keyboard goes with it: to the question, or back to the list.
  const asked = useRef(deleting !== null)
  useEffect(() => {
    if (asked.current === (deleting !== null)) return
    asked.current = deleting !== null
    focusWhenReady(
      () => place.current?.querySelector<HTMLElement>(deleting ? '[data-ask]' : '.rows-press, p'),
      { leaving: null },
    )
  }, [deleting])
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const batches = useQuery(lootBatchesQuery(state.user!.id, campaignId, cursors.at(-1) ?? null))
  if (deleting)
    return (
      <Stack ref={place}>
        <Title order={3} tabIndex={-1} data-ask>
          {t('loot.delete', { name: deleting.name })}
        </Title>
        <Text>{t('loot.deleteHint')}</Text>
        {remove.isError && <Alert role="alert">{t('query.error')}</Alert>}
        <Group>
          <Button variant="subtle" disabled={remove.isPending} onClick={() => setDeleting(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            color="red"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(deleting, {
                onSuccess: () => {
                  setDeleting(null)
                  setCursors([null])
                },
              })
            }
          >
            {t('store.delete')}
          </Button>
        </Group>
      </Stack>
    )
  return (
    <Stack gap="xs" ref={place}>
      {batches.isPending && <Text role="status">{t('common.loading')}</Text>}
      {batches.isError && (
        <LoadError look="line" error={batches.error} onRetry={() => void batches.refetch()} />
      )}
      {batches.data?.length === 0 && <Text tabIndex={-1}>{t('loot.noBatches')}</Text>}
      {batches.data && batches.data.length > 0 && (
        <div className="rows">
          {batches.data.map((batch) => (
            <div key={batch.id} className="rows-line">
              <UnstyledButton className="rows-press" onClick={() => onPick(batch.allocations)}>
                <span className="rows-name user-copy">{batch.name}</span>
              </UnstyledButton>
              <ActionIcon
                variant="subtle"
                size={44}
                aria-label={t('loot.delete', { name: batch.name })}
                onClick={() => {
                  remove.reset()
                  setDeleting({ id: batch.id, name: batch.name, requestId: newRequestId() })
                }}
              >
                <Trash2 size={18} />
              </ActionIcon>
            </div>
          ))}
        </div>
      )}
      <Group>
        {cursors.length > 1 && (
          <Button variant="subtle" onClick={() => setCursors(cursors.slice(0, -1))}>
            {t('loot.previous')}
          </Button>
        )}
        {batches.data?.length === 20 && (
          <Button
            variant="subtle"
            onClick={() => setCursors([...cursors, batches.data!.at(-1)!.name])}
          >
            {t('loot.next')}
          </Button>
        )}
      </Group>
    </Stack>
  )
}
