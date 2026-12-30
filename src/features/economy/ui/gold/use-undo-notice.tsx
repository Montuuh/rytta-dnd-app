import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { goldError } from '../../data/gold-repository'
import type { GoldResult } from '../../domain/gold'
import { useUndoGold } from '../../gold-api'
import { UndoLine } from './undo-line'

const UNDO_WINDOW_MS = 20_000

/**
 * After gold moved: a notification that says what happened and offers Undo for a while. Undo asks
 * the server to reverse that batch (`undo_gold`); what the server refuses (a purse that already
 * spent it, a batch undone before) is said in words. The closure holds nothing from the sheet, so
 * the notification outlives it.
 */
export function useUndoNotice(campaignId: string) {
  const { t } = useTranslation()
  const undo = useUndoGold(campaignId)
  return (result: Pick<GoldResult, 'group_id'>, text: string, opener?: HTMLElement | null) => {
    const id = `gold-${result.group_id}`
    const reverse = async () => {
      try {
        const done = await undo(result.group_id)
        // The Undo button leaves with the notification: focus goes back to where the DM started
        // (or, when that is gone, to the page) so the keyboard is not dropped on the body.
        const back = opener?.isConnected
          ? opener
          : (document.querySelector<HTMLElement>('.pm-title') ??
            document.getElementById('main-content'))
        back?.focus({ preventScroll: true })
        notifications.hide(id)
        notifications.show({
          message: t(done.promise ? 'gold.undone.reopened' : 'gold.undone.plain'),
        })
      } catch (error) {
        const code = error instanceof Error ? goldError(error.message) : 'unavailable'
        notifications.update({
          id,
          message: (
            <UndoLine
              id={id}
              text={t(
                code === 'undone' || code === 'state'
                  ? 'gold.undoFailed.done'
                  : code === 'insufficient' || code === 'invalid'
                    ? 'gold.undoFailed.spent'
                    : 'gold.undoFailed.other',
              )}
              onUndo={reverse}
            />
          ),
          autoClose: false,
          color: 'red',
        })
      }
    }
    notifications.show({
      id,
      message: <UndoLine id={id} text={text} hideAfter={UNDO_WINDOW_MS} onUndo={reverse} />,
      autoClose: false,
      withCloseButton: true,
      closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
    })
  }
}
