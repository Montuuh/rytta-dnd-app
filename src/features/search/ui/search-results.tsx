import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { Button } from '@mantine/core'
import { ChevronRight, MessageCircleQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView } from '@/features/campaigns'
import { openCheatSheet } from '@/features/cheat-sheet'
import { useGlossary } from '@/features/glossary'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { PinSlot } from '@/shared/ui/pin-slot'
import type { Pinnable } from '@/shared/ui/pin-slot-context'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { useSearchDocs } from '../data/use-search-docs'
import type { SearchDocs } from '../data/types'
import type { SearchEntry, SearchKind } from '../domain/types'
import { clearSearches, readSearches, rememberSearch } from '../domain/recents'
import { exploreRoute, searchRoute } from '../domain/routes'
import { announcement, kindLabel } from '../domain/text'
import { moveFocus } from './move-focus'
import { closeSearch, leaveSearch } from './open-search'
import { activeOption, choiceOf, optionsOf, type SearchOption, type SearchScreen } from './screen'
import { SearchList } from './search-list'
import { Waiting, type SearchResultsProps } from './search-sheet'
import { searchStore, useSearchStore } from './search-store'
import { stepTo } from './shell'
import { useSearchScreen } from './use-search-screen'
import { useSearchText } from './use-search-text'
import { BookGlyph } from '@/shared/ui/glyphs/drawings/book'
import './search.css'

/** What the search shows under its field: the reader's moment, then the results. */
export function SearchResults({ onCombobox, onKeys, tight }: SearchResultsProps) {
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

  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [query])
  useEffect(() => {
    if (shell.active && shell.keys)
      document.getElementById(`${uid}-${shell.active}`)?.scrollIntoView({ block: 'nearest' })
  }, [shell.active, shell.keys, uid])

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
      case 'browse':
        if (pagePath) visit(`${pagePath}?cat=${choice.category}`)
        return
      case 'visit': {
        const to = searchRoute(campaignId, choice.entry.source)
        if (!to) return
        remember()
        visit(to)
        return
      }
      case 'cheat-sheet':
        closeSearch()
        void afterOverlayEntriesSettle().then(openCheatSheet)
        return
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

  const listed = options.length > 0
  useLayoutEffect(() => {
    onKeys(onKeyDown)
    onCombobox({
      list: listed ? `${uid}-list` : null,
      active: active ? `${uid}-${active.id}` : null,
    })
  })
  useEffect(() => () => onKeys(null), [onKeys])
  const explore = exploreRoute(pagePath, query)
  const recent = screen.blocks.some(({ part }) => part === 'recent')
  // A listbox holds nothing but options, so the controls that belong inside it are placed over it:
  // "Borrar" by its heading, "Fijar" by the name of the best match, and the retry of a missing
  // text where the text would be.
  const clear = useRef<HTMLButtonElement>(null)
  const pin = useRef<HTMLDivElement>(null)
  const textRetry = useRef<HTMLDivElement>(null)
  const readsBest = screen.blocks[0]?.part === 'best'
  const best = readsBest ? screen.blocks[0]?.options[0] : undefined
  const pinnable = best?.type === 'entry' ? pinnableOf(best.entry) : null
  useLayoutEffect(() => {
    const page = scroller.current
    if (!page) return
    const over = (control: HTMLElement | null, place: Element | null | undefined) => {
      if (!control || !place) return
      const from = page.getBoundingClientRect().top - page.scrollTop
      control.style.top = `${place.getBoundingClientRect().top - from}px`
    }
    over(clear.current, document.getElementById(`${uid}-block-recent`)?.parentElement)
    over(pin.current, page.querySelector('.sx-headword'))
    over(textRetry.current, page.querySelector('.sx-answer[data-failed]'))
  })
  const spoken =
    screen.state === 'settling' || screen.state === 'idle'
      ? null
      : announcement({ state: screen.state, found: screen.found }, query)
  const exploreRow = explore && (
    <Link
      to={explore}
      className="sx-foot-row sx-explore"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        visit(explore)
      }}
    >
      <BookGlyph size={20} aria-hidden="true" />
      {t('search.explore')}
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
  )
  return (
    <>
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
        {(screen.state === 'settling' || screen.state === 'waiting') && <Waiting />}
        {listed && (
          <SearchList
            uid={uid}
            blocks={screen.blocks}
            activeId={active?.id ?? null}
            query={query}
            answer={data.answer}
            catalog={data.idle.catalog}
            textFailed={data.rulesText.failed}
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
        {pinnable && (
          // The keyboard stays up: what is pinned was only met on the way to something else.
          <div ref={pin} className="sx-pin" onMouseDown={(event) => event.preventDefault()}>
            <PinSlot {...pinnable} look="mark" />
          </div>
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
        <Notes
          data={data}
          screen={screen}
          typed={typed !== ''}
          textRetry={readsBest ? textRetry : null}
        />
        {tight && exploreRow}
      </div>
      {!tight && exploreRow}
      <Spoken text={spoken && say(spoken)} />
    </>
  )
}

/** What of a result can be pinned to the DM's cheat sheet (RYT-268). */
function pinnableOf({ name, source }: SearchEntry): Pinnable | null {
  switch (source.kind) {
    case 'rule':
    case 'house':
      return { kind: 'rule', id: source.entry.id, name }
    case 'creature':
      return {
        kind: 'creature',
        id: source.key,
        name,
        also: source.srdId && `srd:${source.srdId}`,
      }
    case 'store':
      return { kind: 'item', id: source.definitionId, name }
    default:
      return null
  }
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

/** Whether what is on screen includes a rule to be read where it stands. */
const readsRule = ({ blocks }: SearchScreen) =>
  blocks.some(({ part, options: [first] }) =>
    part === 'best'
      ? first?.type === 'entry' && first.entry.kind === 'rule'
      : part === 'conditions',
  )

/** Below every row, so nothing it says moves them: what is missing, and how to get it. */
function Notes({
  data,
  screen,
  typed,
  textRetry,
}: {
  data: SearchDocs
  screen: SearchScreen
  typed: boolean
  /** Set when the text is missing from the best match: the retry goes there. */
  textRetry: Ref<HTMLDivElement> | null
}) {
  const { t, i18n } = useTranslation()
  const say = useSearchText()
  const names = (kinds: readonly SearchKind[]) =>
    kinds.map((kind) => say(kindLabel(kind)).toLocaleLowerCase(i18n.language)).join(', ')
  const failed = typed ? data.sources.filter(({ status }) => status === 'error') : []
  const pending = typed && screen.state !== 'waiting' ? data.pending : []
  return (
    <>
      {typed && data.offline && <p className="sx-note">{t('search.offline')}</p>}
      {pending.length > 0 && (
        <p className="sx-note">
          {pending.length > 2
            ? t('search.pendingMany')
            : t('search.pending', { kinds: names(pending) })}
        </p>
      )}
      {data.rulesText.failed && !data.offline && readsRule(screen) && (
        <Failure text={t('search.textFailed')} onRetry={data.rulesText.retry} place={textRetry} />
      )}
      {failed.length > 0 && (
        <Failure
          text={t('search.failed', { kinds: names(failed.map(({ kind }) => kind)) })}
          onRetry={() => {
            for (const source of failed) source.retry()
          }}
        />
      )}
    </>
  )
}

function Failure({
  text,
  onRetry,
  place = null,
}: {
  text: string
  onRetry: () => void
  place?: Ref<HTMLDivElement> | null
}) {
  const { t } = useTranslation()
  return (
    <div ref={place} className={`sx-note${place ? ' sx-in-answer' : ''}`} role="alert">
      <span>{text}</span>
      <Button
        variant="subtle"
        onClick={() => {
          onRetry()
          moveFocus('stayed')
        }}
      >
        {t('common.retry')}
      </Button>
    </div>
  )
}
