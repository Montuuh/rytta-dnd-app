import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { Button, CloseButton, Drawer, TextInput } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { BookOpen, ChevronRight, MessageCircleQuestion, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView } from '@/features/campaigns'
import { useGlossary } from '@/features/glossary'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { DrawerRoot } from '@/shared/ui/overlays'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { useKeyboardInset } from '@/shared/ui/use-keyboard-inset'
import { usePhone } from '@/shared/ui/use-viewport'
import { useSearchDocs } from '../data/use-search-docs'
import type { SearchDocs } from '../data/types'
import type { SearchKind } from '../domain/types'
import { clearSearches, readSearches, rememberSearch } from '../domain/recents'
import { exploreRoute, searchRoute } from '../domain/routes'
import { announcement, kindLabel } from '../domain/text'
import { holdFocus, moveFocus } from './move-focus'
import { closeSearch, leaveSearch } from './open-search'
import { activeOption, choiceOf, optionsOf, type SearchOption } from './screen'
import { SearchList } from './search-list'
import { searchStore, useSearchStore } from './search-store'
import { sheetHeight, stepTo } from './shell'
import { useSearchScreen } from './use-search-screen'
import { useSearchText } from './use-search-text'
import './search.css'

/**
 * RYT-257: the search itself. On phones a sheet with the field next to the keyboard, from 48em a
 * panel beside the page. The field drives a listbox (WAI-ARIA combobox): focus stays in it while
 * the arrows move through the results.
 */
export function SearchHost() {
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
          <SearchBody />
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}

function SearchBody() {
  const { t } = useTranslation()
  const say = useSearchText()
  const uid = useId()
  const navigate = useNavigate()
  const { state } = useAuth()
  const { id: campaignId } = useCampaign()
  const { playerPreview } = useCampaignView()
  const glossary = useGlossary()
  const openOracle = useAiTools()?.openOracle
  const { shell } = useSearchStore()
  const { query } = shell
  const userId = state.user?.id ?? ''

  // The DM in Player view neither reads nor leaves searches (they are the DM's own).
  const [recents, setRecents] = useState(() =>
    playerPreview ? [] : readSearches(userId, campaignId),
  )
  // Mounted only while the search is open or leaving: closed, it reads nothing.
  const data = useSearchDocs({ open: true, query })
  const screen = useSearchScreen(shell, data, recents)
  const options = optionsOf(screen)
  const active = activeOption(options, shell)
  const { pagePath } = data.idle
  const typed = query.trim()

  useEffect(holdFocus, [])
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [query])
  useEffect(() => {
    if (shell.active && shell.keys)
      document.getElementById(`${uid}-${shell.active}`)?.scrollIntoView({ block: 'nearest' })
  }, [shell.active, shell.keys, uid])

  /** Takes over from the hidden field: the keyboard is already up and may hold typed words. */
  const takeOver = useCallback((field: HTMLInputElement | null) => {
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  const remember = () => {
    if (!playerPreview && typed) setRecents(rememberSearch(userId, campaignId, typed))
  }
  const visit = (to: string) => {
    leaveSearch()
    // The sheet gives its history entry back first, so the page takes its own.
    void afterOverlayEntriesSettle().then(() => navigate(to))
  }
  const choose = (option: SearchOption) => {
    const choice = choiceOf(option)
    switch (choice.do) {
      case 'read':
        remember()
        glossary?.open(choice.ruleId, {
          label: typed ? t('search.back', { query: typed }) : t('search.backIdle'),
          closeAll: closeSearch,
        })
        return
      case 'visit': {
        const to = searchRoute(campaignId, choice.entry.source)
        if (!to) return
        remember()
        visit(to)
        return
      }
      case 'run':
        searchStore.send({ type: 'type', query: choice.query })
        moveFocus('stayed')
        return
      case 'expand':
        searchStore.send({ type: 'expand', kind: choice.kind, next: choice.next })
        return
      case 'all-actions':
        searchStore.send({ type: 'all-actions', next: choice.next })
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (active) choose(active)
      return
    }
    const to = stepTo(
      event.key,
      options.findIndex((option) => option === active),
      options.length,
    )
    if (to === null) return
    event.preventDefault()
    searchStore.send({ type: 'pick', id: options[to]!.id, keys: true })
  }

  const explore = exploreRoute(pagePath, query)
  const listed = options.length > 0
  const recent = screen.blocks.some(({ part }) => part === 'recent')
  // "Borrar" stands by its heading; a listbox holds nothing but options, so it is placed over it.
  const clear = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const block = document.getElementById(`${uid}-block-recent`)?.parentElement
    if (block && clear.current) clear.current.style.top = `${block.offsetTop}px`
  })
  const spoken =
    screen.state === 'settling' || screen.state === 'idle'
      ? null
      : announcement({ state: screen.state, found: screen.found }, query)
  return (
    <>
      <div className="sx-head">
        <TextInput
          ref={takeOver}
          data-search-field=""
          data-autofocus
          role="combobox"
          aria-label={t('search.open')}
          aria-expanded={listed}
          aria-controls={listed ? `${uid}-list` : undefined}
          aria-activedescendant={active ? `${uid}-${active.id}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={t('search.placeholder')}
          leftSection={<Search size={18} aria-hidden="true" />}
          value={query}
          onChange={(event) => searchStore.send({ type: 'type', query: event.currentTarget.value })}
          onKeyDown={onKeyDown}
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
      <div
        ref={scroller}
        className="sx-scroll"
        data-keys={shell.keys || undefined}
        // A stop of its own, so a long page scrolls by keyboard also without a mouse or arrows.
        tabIndex={0}
        // A touch between two rows leaves focus in the field.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.preventDefault()
        }}
      >
        {(screen.state === 'settling' || screen.state === 'waiting') && (
          <div className="sx-loading sx-waiting" aria-hidden="true">
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        )}
        {listed && (
          <SearchList
            uid={uid}
            blocks={screen.blocks}
            activeId={active?.id ?? null}
            query={query}
            answer={data.answer}
            catalog={data.idle.catalog}
            onPick={(option) => {
              if (typed) searchStore.send({ type: 'pick', id: option.id, keys: false })
            }}
            onChoose={choose}
          />
        )}
        {recent && (
          <Button
            variant="subtle"
            ref={clear}
            className="sx-clear"
            aria-label={t('search.clearLabel')}
            onClick={() => {
              clearSearches(userId, campaignId)
              setRecents([])
              moveFocus('stayed')
            }}
          >
            {t('search.clear')}
          </Button>
        )}
        {screen.state === 'none' && (
          <p className="sx-none user-copy" aria-hidden="true">
            {t('search.none', { query: typed })}
          </p>
        )}
        {screen.state === 'none' && openOracle && !data.offline && (
          <button
            type="button"
            className="sx-foot-row"
            onClick={() => {
              closeSearch()
              void afterOverlayEntriesSettle().then(() => openOracle({ question: typed }))
            }}
          >
            <MessageCircleQuestion size={18} aria-hidden="true" />
            <span className="user-copy">{t('aiOracle.openSearch', { question: typed })}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
        {typed && <Notes data={data} waiting={screen.state === 'waiting'} />}
      </div>
      {explore && (
        <Link
          to={explore}
          className="sx-foot-row sx-explore"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            visit(explore)
          }}
        >
          <BookOpen size={18} aria-hidden="true" />
          {t('search.explore')}
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      )}
      <Spoken text={spoken && say(spoken)} />
    </>
  )
}

/** Says how many there are once the reader stops typing, and again if a slow kind changes it. */
function Spoken({ text }: { text: string | null }) {
  const [said, setSaid] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setSaid(text ?? ''), 400)
    return () => window.clearTimeout(timer)
  }, [text])
  return (
    <div className="visually-hidden" role="status">
      {said}
    </div>
  )
}

/** Below every row, so nothing it says moves them: what is missing, and how to get it. */
function Notes({ data, waiting }: { data: SearchDocs; waiting: boolean }) {
  const { t, i18n } = useTranslation()
  const say = useSearchText()
  const failed = data.sources.filter(({ status }) => status === 'error')
  const names = (kinds: readonly SearchKind[]) =>
    kinds.map((kind) => say(kindLabel(kind)).toLocaleLowerCase(i18n.language)).join(', ')
  return (
    <>
      {data.offline && <p className="sx-note">{t('search.offline')}</p>}
      {!waiting && data.pending.length > 0 && (
        <p className="sx-note">
          {data.pending.length > 2
            ? t('search.pendingMany')
            : t('search.pending', { kinds: names(data.pending) })}
        </p>
      )}
      {failed.length > 0 && (
        <div className="sx-note" role="alert">
          <span>{t('search.failed', { kinds: names(failed.map(({ kind }) => kind)) })}</span>
          <Button
            variant="subtle"
            onClick={() => {
              for (const source of failed) source.retry()
              moveFocus('stayed')
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
    </>
  )
}
