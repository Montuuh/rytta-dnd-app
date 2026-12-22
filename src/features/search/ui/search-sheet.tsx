import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { Button, CloseButton, Drawer, TextInput } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { DrawerRoot } from '@/shared/ui/overlays'
import { useKeyboardInset } from '@/shared/ui/use-keyboard-inset'
import { usePhone } from '@/shared/ui/use-viewport'
import { holdFocus, moveFocus } from './move-focus'
import { closeSearch } from './open-search'
import { searchStore, useSearchStore } from './search-store'
import { isTight, sheetHeight } from './shell'
import './search-sheet.css'

/** What the field says of the list it drives, by element id. */
export type Combobox = { list: string | null; active: string | null }
export type FieldKeys = (event: KeyboardEvent<HTMLInputElement>) => void
export type SearchResultsProps = {
  onCombobox: (combobox: Combobox) => void
  /** What the field's keys do in the list, on every change of it. */
  onKeys: (keys: FieldKeys | null) => void
  /** Hardly any height is left: nothing may be pinned but the field. */
  tight: boolean
}
const noList: Combobox = { list: null, active: null }

/**
 * RYT-257: the frame of the search, part of the application so a touch always answers: the field
 * is there to type in while the results load. On phones a sheet with the field next to the
 * keyboard, from 48em a panel beside the page. The field drives a listbox (WAI-ARIA combobox):
 * focus stays in it while the arrows move through the results.
 */
export function SearchSheet({
  Results,
  failed,
  reloads,
  onRetry,
}: {
  /** Null until its part of the application arrives. */
  Results: ComponentType<SearchResultsProps> | null
  failed: boolean
  /** Trying again has already failed: the page itself is loaded again. */
  reloads: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const still = useReducedMotion()
  const { shell } = useSearchStore()
  const area = useKeyboardInset(shell.open)
  // In pixels: Mantine turns a number into rem, which large text would make taller than the screen.
  const root = { '--sx-height': `${sheetHeight(area)}px` } as CSSProperties
  return (
    <DrawerRoot
      opened={shell.open}
      onClose={closeSearch}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'var(--sx-height)' : 440}
      transitionProps={{ duration: still ? 0 : 180 }}
      onExitTransitionEnd={() => searchStore.send({ type: 'gone' })}
      classNames={{ inner: 'sx-inner', content: 'sx-content', body: 'sx-body' }}
      styles={{ root, inner: { bottom: area.inset } }}
    >
      {/* The turn, the table or the sheet behind stays in sight. */}
      <Drawer.Overlay backgroundOpacity={0.3} />
      <Drawer.Content data-phone={phone || undefined}>
        <Drawer.Title className="visually-hidden">{t('search.open')}</Drawer.Title>
        <Drawer.Body>
          <SheetBody
            Results={Results}
            failed={failed}
            reloads={reloads}
            onRetry={onRetry}
            tight={phone === true && isTight(area.height)}
          />
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}

function SheetBody({
  Results,
  failed,
  reloads,
  onRetry,
  tight,
}: Parameters<typeof SearchSheet>[0] & { tight: boolean }) {
  const { t } = useTranslation()
  const { query } = useSearchStore().shell
  const [combobox, setCombobox] = useState(noList)
  const keys = useRef<FieldKeys | null>(null)
  const onKeys = useCallback((next: FieldKeys | null) => {
    keys.current = next
  }, [])
  const onCombobox = useCallback(
    (next: Combobox) =>
      setCombobox((last) => (last.list === next.list && last.active === next.active ? last : next)),
    [],
  )
  useEffect(holdFocus, [])

  /** Takes over from the hidden field: the keyboard is already up and may hold typed words. */
  const takeOver = useCallback((field: HTMLInputElement | null) => {
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  return (
    <>
      <div className="sx-head">
        <TextInput
          ref={takeOver}
          data-search-field=""
          data-autofocus
          role="combobox"
          aria-label={t('search.open')}
          aria-expanded={combobox.list !== null}
          aria-controls={combobox.list ?? undefined}
          aria-activedescendant={combobox.active ?? undefined}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={t('search.placeholder')}
          leftSection={<Search size={18} aria-hidden="true" />}
          value={query}
          onChange={(event) => searchStore.send({ type: 'type', query: event.currentTarget.value })}
          onKeyDown={(event) => keys.current?.(event)}
          variant="unstyled"
          className="sx-field"
        />
        {/* With words in the field the cross takes them away first. */}
        <CloseButton
          size={44}
          aria-label={t(query ? 'search.clearField' : 'search.close')}
          onClick={() => {
            if (!query) return closeSearch()
            searchStore.send({ type: 'type', query: '' })
            moveFocus('stayed')
          }}
        />
      </div>
      {Results ? (
        <Results onCombobox={onCombobox} onKeys={onKeys} tight={tight} />
      ) : failed ? (
        <div className="sx-scroll">
          <div className="sx-note" role="alert">
            <span>{t('search.loadError')}</span>
            <Button
              variant="subtle"
              onClick={() => {
                if (reloads) return window.location.reload()
                onRetry()
                moveFocus('stayed')
              }}
            >
              {t(reloads ? 'error.reload' : 'common.retry')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="sx-scroll">
          <Waiting />
          <div className="visually-hidden" role="status">
            {t('search.waiting')}
          </div>
        </div>
      )}
    </>
  )
}

/** Rows on their way. */
export const Waiting = () => (
  <div className="sx-loading sx-waiting" aria-hidden="true">
    <Skeleton />
    <Skeleton />
    <Skeleton />
  </div>
)
