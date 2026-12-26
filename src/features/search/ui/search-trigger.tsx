import { Button } from '@mantine/core'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { closeSearch, openSearch } from './open-search'
import { searchStore, useSearchStore } from './search-store'

/** G1: the magnifier in the header of every campaign screen. */
export function SearchTrigger() {
  const { t } = useTranslation()
  const { open } = useSearchStore().shell
  return (
    <Button
      variant="subtle"
      className="account-button profile-trigger-btn"
      data-search-trigger=""
      leftSection={<Search size={18} aria-hidden="true" />}
      aria-label={t('search.open')}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-keyshortcuts="Control+K Meta+K"
      onPointerEnter={searchStore.want}
      onPointerDown={searchStore.want}
      onFocus={searchStore.want}
      onClick={openSearch}
    >
      <span className="profile-label">{t('search.openShort')}</span>
    </Button>
  )
}

/** The hidden field that holds the keyboard until the search has drawn its own. */
export function SearchCatcher() {
  const { t } = useTranslation()
  const { open, query } = useSearchStore().shell
  return (
    <input
      data-search-catcher=""
      type="text"
      tabIndex={-1}
      aria-hidden={open ? undefined : true}
      aria-label={t('search.open')}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      value={query}
      onChange={(event) => searchStore.send({ type: 'type', query: event.currentTarget.value })}
      onKeyDown={(event) => {
        if (event.key === 'Escape') closeSearch()
      }}
      // Under 16px iOS would zoom the page in.
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: 1,
        height: 1,
        padding: 0,
        border: 0,
        opacity: 0,
        fontSize: 16,
        pointerEvents: 'none',
      }}
    />
  )
}
