import { clearDevice, readDevice, writeDevice } from '@/shared/lib/device-data'
import { readDraft, untouched, type ShowDraft } from '../domain/draft'

/** What the DM was writing, on this device. Signing out takes it away (`device-data.ts`). */
const keyOf = (userId: string, campaignId: string) => `rytta.show.draft.${userId}.${campaignId}`

export const loadDraft = (userId: string, campaignId: string, posterTitle: string) =>
  readDraft(readDevice(keyOf(userId, campaignId)), posterTitle)

/** An empty one is not kept: signing out would ask about nothing. */
export function saveDraft(
  userId: string,
  campaignId: string,
  draft: ShowDraft,
  posterTitle: string,
) {
  if (untouched(draft, posterTitle)) clearDevice(keyOf(userId, campaignId))
  else writeDevice(keyOf(userId, campaignId), JSON.stringify(draft))
}

/** It has been shown. */
export const dropDraft = (userId: string, campaignId: string) =>
  clearDevice(keyOf(userId, campaignId))
