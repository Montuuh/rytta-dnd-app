import { useEffect, useRef, useState } from 'react'
import { notifications, notificationsStore } from '@mantine/notifications'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { newRequestId } from '@/shared/lib/request-id'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { campaignsQuery, useChangeCampaignCover } from '../api'
import { useCampaign } from '../campaign-context'
import type { CampaignCover } from '../domain/campaign'
import { createCoverRequest, type CoverChange } from '../domain/campaign-cover'
import { CampaignSettingsError } from '../domain/settings'
import { hubPainting } from './campaign-painting'
import { CoverLineAction } from './cover-line-action'
import './cover-setting.css'

export type CoverAsk = {
  target: CampaignCover | null
  undo: boolean
  /** The cover an undo takes back. When another DM has chosen since, theirs stays. */
  over?: CampaignCover | null
}
type Failure = CoverAsk & { reason: 'offline' | 'forbidden' | 'unavailable' }
/** `kept`: an undo that wrote nothing, because the cover had changed since. */
type Done = CoverChange & { undone: boolean; kept?: boolean }

const noticeId = 'campaign-cover'
const noticeShown = () =>
  notificationsStore.getState().notifications.some((notice) => notice.id === noticeId)

const reasonOf = (error: unknown): Failure['reason'] => {
  if (!navigator.onLine) return 'offline'
  return error instanceof CampaignSettingsError && error.reason === 'forbidden'
    ? 'forbidden'
    : 'unavailable'
}

/**
 * RYT-262 (B11): the cover the DM sees and the change under way. A touch shows at once and is saved
 * on its own; a second touch meanwhile waits its turn and the last one wins. What happened is said
 * inside the sheet while it is open, with Undo, because nothing outside an open sheet can be reached
 * with the keyboard; when it closes, the same line goes on as a notice over the page.
 */
export function useCoverSetting() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { state } = useAuth()
  const client = useQueryClient()
  const campaigns = useQuery(campaignsQuery(state.user!.id)).data
  const change = useChangeCampaignCover(campaign.id)
  const [wanted, setWanted] = useState<CoverAsk | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const request = useRef(createCoverRequest(newRequestId))
  const busy = useRef(false)
  const next = useRef<CoverAsk | null>(null)
  const open = useRef(false)
  const opener = useRef<() => HTMLElement | null>(() => null)
  // The cover moved, here or from another device: an answer from before is not this change's.
  useEffect(() => request.current.forget(), [campaign.cover])
  /** The painting chosen since `over`, or null. It asks the server, not this page: it may be closed,
   * or behind. */
  const chosenSince = async (over: CampaignCover | null) => {
    const list = await client.fetchQuery({ ...campaignsQuery(state.user!.id), staleTime: 0 })
    const now = list.find((entry) => entry.id === campaign.id)
    return now && now.cover !== over ? hubPainting(list, now) : null
  }

  const paintingOf = (cover: CampaignCover | null) =>
    hubPainting(campaigns ?? [], { id: campaign.id, cover })
  const nameOf = (cover: CampaignCover | null) => t(`start.cover.${paintingOf(cover)}`)
  const shown = wanted ? paintingOf(wanted.target) : hubPainting(campaigns ?? [], campaign)

  const say = (text: string, ask?: CoverAsk & { retry?: boolean }) =>
    notifications.show({
      id: noticeId,
      color: ask?.retry ? 'red' : undefined,
      autoClose: 10_000,
      message: (
        <div className="cover-notice">
          <span>{text}</span>
          {ask && (
            <CoverLineAction
              retry={ask.retry}
              onPress={() => {
                notifications.hide(noticeId)
                // The settings may be on a page already left: the keyboard goes to this one.
                const back = opener.current()
                focusWhenReady(() => back ?? document.getElementById('main-content'), {
                  preventScroll: !back,
                  leaving: '.mantine-Notification-root',
                })
                void run(ask)
              }}
            />
          )}
        </div>
      ),
    })
  const textOf = ({ cover, kept }: Done) =>
    t(kept ? 'start.cover.already' : 'start.cover.changed', { name: nameOf(cover) })
  const sayDone = (result: Done) => {
    const undoable = !result.undone && result.previous !== result.cover
    say(
      textOf(result),
      undoable ? { target: result.previous, undo: true, over: result.cover } : undefined,
    )
  }

  async function run(ask: CoverAsk) {
    if (busy.current) {
      next.current = ask
      setWanted(ask)
      return
    }
    busy.current = true
    setDone(null)
    setFailure(null)
    let now = ask
    try {
      for (;;) {
        setWanted(now)
        const since = now.over === undefined ? null : await chosenSince(now.over)
        if (since) {
          if (!next.current) {
            const result = { cover: since, previous: since, undone: true, kept: true }
            setDone(result)
            if (!open.current) sayDone(result)
            break
          }
          now = next.current
          next.current = null
          continue
        }
        const answer = await change(now.target, request.current.idFor(now.target))
        request.current.forget()
        const following: CoverAsk | null = next.current
        next.current = null
        if (!following) {
          const result = { ...answer, undone: now.undo }
          setDone(result)
          if (!open.current) sayDone(result)
          break
        }
        now = following
      }
    } catch (error) {
      const failed = { ...(next.current ?? now), reason: reasonOf(error) }
      next.current = null
      setFailure(failed)
      if (!open.current)
        say(
          t(`start.cover.error.${failed.reason}`),
          failed.reason === 'forbidden' ? undefined : { ...failed, retry: true },
        )
    } finally {
      busy.current = false
      setWanted(null)
    }
  }

  return {
    shown,
    name: t(`start.cover.${shown}`),
    pending: wanted !== null,
    failure,
    /** What the sheet says: the last change, with the way back while it is still the cover. */
    line: done && {
      text: textOf(done),
      undo:
        !done.undone && done.previous !== done.cover && done.cover === campaign.cover
          ? { target: done.previous, undo: true, over: done.cover }
          : null,
    },
    pick: (cover: CampaignCover) => {
      if (cover !== shown || failure) void run({ target: cover, undo: false })
    },
    run,
    opened: () => {
      // A notice still on the page comes back into the sheet; an older one is over.
      if (noticeShown()) notifications.hide(noticeId)
      else if (!open.current) setDone(null)
      open.current = true
      setFailure(null)
    },
    /** The sheets are gone: `back` is where the keyboard is after a notice is used. */
    left: (back: () => HTMLElement | null) => {
      if (!open.current) return
      open.current = false
      opener.current = back
      if (!busy.current && done && !done.undone && done.previous !== done.cover) sayDone(done)
    },
  }
}
export type CoverSetting = ReturnType<typeof useCoverSetting>
