import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { Button, Group } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { config } from '@/shared/lib/config'
import { isTableDisplay } from '@/shared/lib/table-display'
import { moveFocus } from './move-focus'
import { openSearch } from './open-search'
import { searchStore, useSearchStore } from './search-store'

const failedNotice = 'search-failed'

/**
 * RYT-257: route wrapper inside the glossary layer, so the search reads the campaign's catalog and
 * the Oracle. The search itself is a chunk of its own, asked for when the page rests or at the
 * first opening; when it cannot load the campaign goes on without it and the magnifier says so.
 */
export function SearchLayer() {
  const { pathname } = useLocation()
  return (
    <>
      <Outlet />
      {config.VITE_DATA_MODE === 'supabase' && !isTableDisplay(pathname) && <LoadedSearch />}
    </>
  )
}

function LoadedSearch() {
  const { t } = useTranslation()
  const { open } = useSearchStore().shell
  const [Host, setHost] = useState<ComponentType | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  const failures = useRef(0)
  const load = useCallback(() => {
    loading.current ??= import('./search-host')
      .then((module) => setHost(() => module.SearchHost))
      .finally(() => {
        loading.current = null
      })
    return loading.current
  }, [])

  useEffect(() => () => searchStore.reset(), [])
  useEffect(() => {
    // Asked for early only to be ready: a failure here is told when the search is opened.
    const quietly = () => void load().catch(() => undefined)
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(quietly, 1500)
      return () => window.clearTimeout(timer)
    }
    const idle = window.requestIdleCallback(quietly, { timeout: 5000 })
    return () => window.cancelIdleCallback(idle)
  }, [load])

  useEffect(() => {
    if (!open || Host) return
    let current = true
    notifications.hide(failedNotice)
    load().catch(() => {
      if (!current) return
      failures.current += 1
      // Some browsers (WebKit) never ask again for a part that failed once, and after an update the
      // old part is gone: a second failure offers the page itself.
      const again = failures.current > 1
      searchStore.send({ type: 'close' })
      searchStore.send({ type: 'gone' })
      moveFocus('failed')
      notifications.show({
        id: failedNotice,
        role: 'alert',
        autoClose: false,
        message: (
          <Group justify="space-between" gap="xs">
            {t('search.loadError')}
            <Button
              variant="subtle"
              onClick={() => {
                if (again) return window.location.reload()
                notifications.hide(failedNotice)
                openSearch()
              }}
            >
              {t(again ? 'error.reload' : 'common.retry')}
            </Button>
          </Group>
        ),
      })
    })
    return () => {
      current = false
    }
  }, [open, Host, load, t])

  return Host && <Host />
}
