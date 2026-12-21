import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { Button, Group } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { config } from '@/shared/lib/config'
import { loadPart } from '@/shared/lib/failed-parts'
import { isTableDisplay } from '@/shared/lib/table-display'
import { moveFocus } from './move-focus'
import { openSearch } from './open-search'
import { searchStore, useSearchStore } from './search-store'

const failedNotice = 'search-failed'

/**
 * RYT-257: route wrapper inside the glossary layer, so the search reads the campaign's catalog and
 * the Oracle. The search itself is a chunk of its own, asked for when a hand reaches the
 * magnifier or at the first opening; when it cannot load the campaign goes on without it and the magnifier says so.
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
  const { shell, wanted } = useSearchStore()
  const { open } = shell
  const [Host, setHost] = useState<ComponentType | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  const failures = useRef(0)
  const load = useCallback(() => {
    loading.current ??= loadPart(() => import('./search-host'))
      .then((module) => setHost(() => module.SearchHost))
      .finally(() => {
        loading.current = null
      })
    return loading.current
  }, [])

  useEffect(() => () => searchStore.reset(), [])
  useEffect(() => {
    // Asked for as the hand arrives, only to be ready: a failure is told once the search opens.
    if (wanted) void load().catch(() => undefined)
  }, [wanted, load])

  useEffect(() => {
    if (!open || Host) return
    let current = true
    notifications.hide(failedNotice)
    load().catch(() => {
      if (!current) return
      failures.current += 1
      // After an update the old part is gone: a second failure offers the page itself.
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
