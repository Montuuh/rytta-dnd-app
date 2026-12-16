import { useCombatAction, useCreatureImageUpload } from '../api'

/** What the form will do with the creature's own picture once the creature is saved. */
export type PicturePick =
  { kind: 'keep' } | { kind: 'new'; image: Blob; url: string } | { kind: 'remove' }

export const keepPicture: PicturePick = { kind: 'keep' }

/**
 * RYT-231: applies a picture pick to a creature just saved. Resolves to true when the picture is
 * in place (or nothing was asked), false when the creature is saved but its picture is not.
 */
export function useApplyPicture(campaignId: string) {
  const upload = useCreatureImageUpload(campaignId)
  const action = useCombatAction(campaignId)
  return {
    pending: upload.isPending || action.isPending,
    apply: async (pick: PicturePick, saved: { templateId: string; revision: number }) => {
      try {
        if (pick.kind === 'new') await upload.mutateAsync({ target: saved, image: pick.image })
        else if (pick.kind === 'remove')
          await action.mutateAsync({ kind: 'templateImage', ...saved, path: null })
        return true
      } catch {
        return false
      }
    },
  }
}
