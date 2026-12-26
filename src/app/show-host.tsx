import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { CampaignScope } from '@/features/campaigns'
import { AlbumPicker, AlbumRow } from '@/features/chronicles'
import {
  cardContent,
  cardPicture,
  clearNotice,
  Compose,
  dropDraft,
  guarded,
  photoWords,
  sayNotice,
  SendSheet,
  ShowNotice,
  ShowSheet,
  useShowCardToAll,
  type PaperKind,
  type PosterPicture,
  type Sending,
} from '@/features/showing'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { ShowContext, type Showable, type ShowTools } from '@/shared/ui/show-context'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'

/** What is open, from the first sheet to the last: each one is over the former, which waits for it. */
type Open = {
  choosing: boolean
  writing: PaperKind | null
  sending: Sending | null
}
const closed: Open = { choosing: false, writing: null, sending: null }
type Pick = { settle: (picked: Showable | null) => void }

/** The control that asked. One inside a menu goes with it: then, the button of the menu. */
function askedFrom() {
  const from = openerOf()
  const menu = from?.closest('[role="menu"]')
  return (menu?.id && document.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`)) || from
}

/**
 * RYT-266: the DM's tools to show something, asked for from any screen of the campaign through
 * `ShowContext`, and from the search through `?do=show`. `campaignId` is null unless the reader is the
 * DM: then no screen offers to show.
 */
export function ShowHost({
  campaignId,
  children,
}: {
  campaignId: string | null
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState<Open>(closed)
  const [picking, setPicking] = useState<Pick | null>(null)
  /** A poster's picture is kept only while the page lives. */
  const [poster, setPoster] = useState<PosterPicture>(null)
  /** What asked for each one that is open, from the first. */
  const froms = useRef<(HTMLElement | null)[]>([])
  const toAll = useShowCardToAll(campaignId ?? '')
  const sendToAll = useRef(toAll)
  useEffect(() => {
    sendToAll.current = toAll
  })

  // Another campaign, or no longer its DM: nothing of the former stays.
  const [of, setOf] = useState(campaignId)
  if (of !== campaignId) {
    setOf(campaignId)
    setOpen(closed)
    setPicking(null)
    setPoster(null)
  }

  const asked = campaignId !== null && params.get('do') === 'show'
  // Set while rendering (not in an effect): the sheet opens on the same paint as the link.
  if (asked && !open.choosing) setOpen({ ...closed, choosing: true })
  useEffect(() => {
    if (!asked) return
    froms.current = [null]
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
  }, [asked, setParams])

  // Nothing said of one campaign is read in another.
  useEffect(() => clearNotice, [campaignId])

  const isOpen = open.choosing || open.writing !== null || open.sending !== null
  const tools = useMemo((): ShowTools | null => {
    if (campaignId === null) return null
    const start = (next: Partial<Open>) => {
      froms.current = [askedFrom()]
      clearNotice()
      setOpen({ ...closed, ...next })
    }
    return {
      show(what) {
        const { title, alt, label } = guarded(what)
        start({
          sending: { content: { kind: 'picture', title, alt }, picture: what, label },
        })
      },
      showCard: (card) =>
        start({
          sending: { content: cardContent(card), picture: cardPicture(card), label: card.title },
        }),
      showCardToAll: (card, retry) => sendToAll.current(card, retry),
      again: ({ id, label }) => start({ sending: { again: id, label } }),
      choose: () => start({ choosing: true }),
      open: isOpen,
    }
  }, [campaignId, isOpen])

  /** Closes the last one, or all of them: the keyboard goes to what asked for it. */
  const step = (next: Partial<Open>) => {
    const after = { ...open, ...next }
    setOpen(after)
    const more = after.choosing || after.writing !== null || after.sending !== null
    const back = more ? froms.current.pop() : froms.current[0]
    if (!more) froms.current = []
    const over = back?.closest<HTMLElement>('[role="dialog"]')
    const late = performance.now() + 1500
    focusWhenReady(
      () => {
        if (back?.isConnected) return back
        if (!over?.isConnected) return document.getElementById('main-content')
        // Over a picture, the button that asked gives its place to the one that stops it.
        return (
          over.querySelector<HTMLElement>('.show-here button') ??
          (performance.now() > late ? over : null)
        )
      },
      { preventScroll: true },
    )
  }
  /** One more over what is open. */
  const goOn = (next: Partial<Open>) => {
    froms.current.push(openerOf())
    setOpen((before) => ({ ...before, ...next }))
  }
  const send = (sending: Sending) => goOn({ sending })

  return (
    <ShowContext.Provider value={tools}>
      {children}
      {campaignId && <ShowNotice campaignId={campaignId} />}
      {campaignId && isOpen && (
        <PartBoundary look="sheet" name={t('showing.show')} onClose={() => step(closed)}>
          <CampaignScope campaignId={campaignId}>
            <Suspense fallback={null}>
              <ShowSheet
                opened={open.choosing}
                onClose={() => step({ choosing: false })}
                album={
                  <AlbumRow
                    onPick={(picture) =>
                      send({
                        content: { kind: 'picture', title: picture.title, alt: picture.alt },
                        picture,
                        label: picture.label,
                      })
                    }
                    onWhole={(to) => {
                      froms.current = []
                      setOpen(closed)
                      void afterOverlayEntriesSettle().then(() => navigate(to))
                    }}
                  />
                }
                onWrite={(writing) => goOn({ writing })}
                onPhoto={(file) => {
                  const { title, alt, label } = photoWords(t('showing.kind.photo'))
                  send({ content: { kind: 'picture', title, alt }, picture: file, label })
                }}
              />
              <Compose
                campaignId={campaignId}
                opened={open.writing !== null}
                paper={open.writing ?? undefined}
                picture={poster}
                onPicture={setPoster}
                pickFromAlbum={() =>
                  new Promise((resolve) => {
                    setPicking({
                      settle: (picked) => {
                        setPicking(null)
                        resolve(picked)
                      },
                    })
                  })
                }
                onClose={() => step({ writing: null })}
                onDone={(content, picture) =>
                  send({
                    content,
                    picture,
                    label: 'title' in content ? content.title : '',
                  })
                }
              />
              {picking && (
                <AlbumPicker onPick={picking.settle} onClose={() => picking.settle(null)} />
              )}
              <SendSheet
                campaignId={campaignId}
                what={open.sending}
                onClose={() => step({ sending: null })}
                onGivenUp={() => sayNotice(t('showing.notSent'))}
                onSent={(words) => {
                  if (open.writing) {
                    dropDraft(state.user?.id ?? '', campaignId)
                    setPoster(null)
                  }
                  // Over a page the strip has just come and says the same; so does the Album's picture.
                  const from = froms.current[0]
                  const said = !from?.closest('[role="dialog"]') || from.matches('.chr-viewer-show')
                  sayNotice(words, { quiet: said })
                  step(closed)
                }}
              />
            </Suspense>
          </CampaignScope>
        </PartBoundary>
      )}
    </ShowContext.Provider>
  )
}
