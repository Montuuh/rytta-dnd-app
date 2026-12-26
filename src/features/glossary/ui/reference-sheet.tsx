import { Anchor, Button, Drawer, Loader, Stack, Text } from '@mantine/core'
import { DrawerRoot } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { ArrowUpRight, ChevronLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { afterOverlayEntriesSettle, useBackToClose } from '@/shared/ui/use-back-to-close'
import type { SheetOrigin } from '../domain/sheet-stack'
import { useGlossary } from './glossary-context'
import { EntryArticle } from './entry-article'

/** One history entry for a definition open over another, so system Back undoes only that step. */
function HistoryStep({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack)
  return null
}

/**
 * The in-place definition: a bottom sheet on phones and a side sheet from 48em. Mantine's
 * Drawer traps focus; closing returns focus to the tapped term once it is reachable again (an
 * item card underneath can still be settling on a slow device). The drawer title
 * is the entry's headword (it names the dialog); terms inside a definition push onto a small
 * history with a back control, and every move through that history focuses the headword.
 * Opened over another overlay (`origin`), the first back row returns to it with its state as it
 * was; the close button closes both.
 */
export function ReferenceSheet({
  stack,
  origin,
  onBack,
  onClose,
}: {
  stack: readonly string[]
  origin: SheetOrigin | null
  onBack: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const glossary = useGlossary()
  const navigate = useNavigate()
  const wide = !usePhone()
  const heading = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const depth = useRef(0)
  const id = stack.at(-1)
  const entry = id ? glossary?.catalog?.byId.get(id) : undefined
  const previous = stack.length > 1 ? glossary?.catalog?.byId.get(stack.at(-2)!) : undefined
  const body = id && glossary?.bodies ? glossary.bodies[id] : undefined
  const ready = Boolean(entry && (entry.homebrew || body))
  // After Retry, the definition that loads takes focus (its headword).
  const retried = useRef(false)
  useEffect(() => {
    if (!ready || !retried.current) return
    retried.current = false
    heading.current?.focus()
  }, [ready])

  useEffect(() => {
    // Opening is handled by the drawer's focus trap; moving forward or back in the history
    // keeps keyboard and screen reader users on the new headword.
    if (depth.current > 0 && stack.length > 0 && stack.length !== depth.current)
      heading.current?.focus()
    depth.current = stack.length
  }, [stack.length])

  const open = stack.length > 0
  // Kept while the sheet leaves: closing it must not darken what is below for a moment.
  const [over, setOver] = useState(false)
  if (open && over !== (origin !== null)) setOver(origin !== null)
  const backLabel = previous ? t('glossary.backTo', { name: previous.name }) : origin?.label
  const page = id && glossary?.pagePath ? `${glossary.pagePath}/${encodeURIComponent(id)}` : null
  const opener = useRef<HTMLElement | null>(null)
  const closeBoth = () => {
    // The overlay below leaves too and gives focus back itself.
    opener.current = null
    onClose()
    origin?.closeAll()
  }
  useEffect(() => {
    if (open) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      return
    }
    const term = opener.current
    opener.current = null
    // Escape can beat the drawer's focus trap, which then lands inside the closing sheet.
    const sheet = document.querySelector('.gl-sheet-content')
    if (term) focusWhenReady(() => (term.isConnected ? term : null), { leaving: sheet })
  }, [open])

  return (
    <DrawerRoot
      opened={open}
      onClose={onClose}
      closeOnEscape={false}
      returnFocus={false}
      position={wide ? 'right' : 'bottom'}
      size={wide ? 440 : 'auto'}
      transitionProps={{ duration: 180 }}
      // Above other drawers (an item card can open a definition).
      zIndex={400}
      classNames={{
        content: 'gl-sheet-content',
        header: 'gl-sheet-header',
        title: 'gl-sheet-title',
        body: 'gl-sheet-body',
      }}
    >
      {/* Over the search the page already has its veil: a second one would hide the fight. */}
      <Drawer.Overlay backgroundOpacity={over ? 0 : undefined} />
      <Drawer.Content>
        <Drawer.Header>
          <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:items-start">
            {backLabel && (
              <button
                type="button"
                className="gl-sheet-back"
                onClick={() => {
                  // The step back can take this row with it: the headword holds focus meanwhile.
                  heading.current?.focus()
                  onBack()
                }}
              >
                <ChevronLeft size={18} aria-hidden="true" />
                {backLabel}
              </button>
            )}
            <Drawer.Title>
              <span
                ref={heading}
                tabIndex={-1}
                className="gl-sheet-headword"
                // Over the search the way back comes first: a second Enter would undo the first.
                data-autofocus={origin ? '' : undefined}
              >
                {entry?.name ?? t('module.glossary')}
              </span>
            </Drawer.Title>
          </div>
          <Drawer.CloseButton
            aria-label={t('glossary.close')}
            size={44}
            // Runs after `onClose`.
            onClick={origin ? closeBoth : undefined}
          />
        </Drawer.Header>
        <Drawer.Body>
          {origin && stack.slice(1).map((_, at) => <HistoryStep key={at} onBack={onBack} />)}
          {!entry && glossary?.catalog ? (
            <Text>{t('glossary.notFound')}</Text>
          ) : !ready ? (
            // RYT-164 (P4 A): the library can come back during play. Loading and its error share one
            // focusable live region, so Retry keeps focus in the sheet and a new failure is announced.
            <div ref={statusRef} tabIndex={-1} aria-live="polite" className="gl-load-state">
              {glossary?.bodiesError || glossary?.indexError ? (
                <Stack gap="xs" align="flex-start">
                  <Text>{t('glossary.loadError')}</Text>
                  <Button
                    variant="light"
                    onClick={() => {
                      retried.current = true
                      statusRef.current?.focus()
                      glossary.retry()
                    }}
                  >
                    {t('common.retry')}
                  </Button>
                </Stack>
              ) : (
                <div className="gl-loading">
                  <Loader size="sm" />
                  <Text>{t('glossary.loading')}</Text>
                </div>
              )}
            </div>
          ) : (
            entry && (
              <>
                <EntryArticle
                  entry={entry}
                  body={body}
                  houseRules={glossary?.catalog?.houseRules.get(entry.id)}
                  headingLevel={2}
                  hideHeadword
                  compact
                />
                {page && (
                  <Anchor
                    component={Link}
                    to={page}
                    onClick={(event) => {
                      if (!origin) return onClose()
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                      // Both overlays give their history entries back before the page takes its own.
                      event.preventDefault()
                      closeBoth()
                      void afterOverlayEntriesSettle().then(() => navigate(page))
                    }}
                    className="gl-open-page"
                  >
                    {t('glossary.open')}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </Anchor>
                )}
              </>
            )
          )}
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}
