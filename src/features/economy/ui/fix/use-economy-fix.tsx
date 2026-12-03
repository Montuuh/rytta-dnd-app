import { useRef } from 'react'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { useFixMutation, useMergeMutation } from '../../api'
import type { FixAction } from '../../domain/fixes'
import { UndoNotice } from './undo-notice'

/** The one Undo notice on screen: a newer fix replaces it, so Undo never stacks. */
let openNotice: string | null = null

export type FixOutcome = { ok: true } | { ok: false; code: string }

/** A request id that survives a retry of the same batch (a lost answer is replayed, not doubled). */
function useRequestId() {
  const held = useRef<{ key: string; id: string } | null>(null)
  return {
    for: (key: string) => {
      if (held.current?.key !== key) held.current = { key, id: crypto.randomUUID() }
      return held.current.id
    },
    clear: () => {
      held.current = null
    },
  }
}

/**
 * Applies a batch of fixes and offers Undo: the notification re-sends the inverse actions the server
 * returned, under a new request id. A stale screen (someone changed a row) is refused by the
 * revision check, the snapshot refetches, and the notification says nothing was restored.
 */
export function useEconomyFix(campaignId: string) {
  const { t } = useTranslation()
  const fix = useFixMutation(campaignId)
  const merge = useMergeMutation(campaignId)
  const ids = useRequestId()

  const undo = async (actions: FixAction[], noticeId: string, focusBack?: () => void) => {
    try {
      await fix.mutateAsync({ actions, requestId: crypto.randomUUID() })
      // The same notice becomes the result, so no second toast shifts the targets around it.
      notifications.update({
        id: noticeId,
        message: t('fix.undone'),
        autoClose: 6000,
        withCloseButton: true,
      })
      // The button that held focus is gone: focus goes back to the row or slip the fix came from.
      requestAnimationFrame(() => requestAnimationFrame(() => focusBack?.()))
    } catch (error) {
      notifications.update({
        id: noticeId,
        color: 'red',
        message:
          error instanceof Error && error.message === 'stale'
            ? t('fix.undoStale')
            : t('fix.undoFailed'),
        autoClose: 12000,
        withCloseButton: true,
      })
    }
  }

  const apply = async (actions: FixAction[], focusBack?: () => void): Promise<FixOutcome> => {
    const requestId = ids.for(JSON.stringify(actions))
    try {
      const result = await fix.mutateAsync({ actions, requestId })
      ids.clear()
      const noticeId = `economy-fix-${requestId}`
      if (openNotice) notifications.hide(openNotice)
      openNotice = noticeId
      notifications.show({
        id: noticeId,
        message: (
          <UndoNotice
            text={t('fix.done', { count: result.applied.length })}
            onUndo={() => void undo(result.undo, noticeId, focusBack)}
          />
        ),
        // It stays until it is used or closed: a timer would take Undo away from a keyboard user.
        autoClose: false,
        withCloseButton: true,
      })
      return { ok: true }
    } catch (error) {
      const code = error instanceof Error ? error.message : 'unavailable'
      // A definite refusal is final; only an unreachable server keeps the id for the retry.
      if (code !== 'unavailable') ids.clear()
      return { ok: false, code }
    }
  }

  const mergeItems = async (
    source: { id: string; revision: number; name: string },
    target: { id: string; revision: number; name: string },
  ): Promise<FixOutcome> => {
    const requestId = ids.for(`merge:${source.id}:${target.id}`)
    try {
      await merge.mutateAsync({ source, target, requestId })
      ids.clear()
      notifications.show({
        message: t('fix.merged', { source: source.name, target: target.name }),
        autoClose: 8000,
      })
      return { ok: true }
    } catch (error) {
      const code = error instanceof Error ? error.message : 'unavailable'
      if (code !== 'unavailable') ids.clear()
      return { ok: false, code }
    }
  }

  return { apply, mergeItems, pending: fix.isPending || merge.isPending }
}
