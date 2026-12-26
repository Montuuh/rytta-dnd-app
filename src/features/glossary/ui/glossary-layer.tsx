import { useQuery } from '@tanstack/react-query'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { noPackOrigins, packOriginsOptions } from '@/shared/api/pack-origins'
import { config } from '@/shared/lib/config'
import { PackOriginsContext } from '@/shared/ui/pack-origins-context'
import { homebrewQuery } from '../api'
import { buildCatalog } from '../domain/catalog'
import { createLinker } from '../domain/linker'
import { closedSheet, escapeAction, sheetReducer, type SheetOrigin } from '../domain/sheet-stack'
import type { GlossaryLanguage } from '../domain/types'
import { GlossaryContext, type GlossaryContextValue } from './glossary-context'
import { useHomebrewManager } from './homebrew-manager'
import { pushRecent, readRecent, writeRecent } from './recent'
import { ReferenceSheet } from './reference-sheet'
import { useGlossarySource } from './glossary-source'
import './glossary.css'

type LayerProps = {
  children: ReactNode
  campaignId: string | null
  /** The viewer may open the glossary page (DM, or Player with the module enabled). */
  canBrowse: boolean
  /** The viewer is the campaign's DM (false outside a campaign). */
  isDm?: boolean
  pagePath: string
}

/**
 * Provides the glossary (bundled SRD index and lazily loaded bodies, plus campaign homebrew)
 * to every page below it, and owns the reference sheet opened by inline terms.
 */
export function GlossaryLayer({
  children,
  campaignId,
  canBrowse,
  isDm = false,
  pagePath,
}: LayerProps) {
  const { i18n } = useTranslation()
  const { state } = useAuth()
  const language: GlossaryLanguage = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const userId = state.user?.id
  const live = config.VITE_DATA_MODE === 'supabase'
  const [wantBodies, setWantBodies] = useState(false)
  const [sheet, move] = useReducer(sheetReducer, closedSheet)
  const [kept, setKept] = useState(() => ({ userId, list: readRecent(userId) }))
  // Another account on this device reads its own list, never the previous one's.
  if (kept.userId !== userId) setKept({ userId, list: readRecent(userId) })
  const recent = kept.list

  // RYT-164, RYT-165: the campaign's packs, the published SRD, or the demo sample.
  const source = useGlossarySource({ live, userId, campaignId, language, wantBodies })
  // RYT-174: which entries of the base pack are no longer the SRD, for the source lines below.
  const origins = useQuery(packOriginsOptions(userId, campaignId))
  const readsHomebrew = live && Boolean(userId && campaignId && canBrowse)
  const homebrew = useQuery({
    ...homebrewQuery(userId ?? '', campaignId ?? ''),
    enabled: readsHomebrew,
  })
  // A disabled query keeps answering its cache: without the module, house rules and their errors
  // leave with it (a Player whose DM turns it off mid-session, the DM in Player view).
  const houseRules = readsHomebrew ? homebrew.data : undefined
  const homebrewFailure = readsHomebrew && homebrew.isError ? homebrew.error : null

  const catalog = useMemo(
    () =>
      source.rows ? buildCatalog(source.rows, language, houseRules ?? [], source.unlisted) : null,
    [source.rows, source.unlisted, language, houseRules],
  )
  const linker = useMemo(() => (catalog ? createLinker(catalog) : null), [catalog])
  const requestBodies = useCallback(() => setWantBodies(true), [])
  const remember = useCallback((id: string) => {
    setKept((current) => {
      const list = pushRecent(current.list, id)
      writeRecent(current.userId, list)
      return { ...current, list }
    })
  }, [])
  const open = useCallback(
    (id: string, origin?: SheetOrigin) => {
      setWantBodies(true)
      move({ type: 'open', id, origin })
      remember(id)
    },
    [remember],
  )
  const back = useCallback(() => move({ type: 'back' }), [])
  const close = useCallback(() => move({ type: 'close' }), [])
  const closeDefinition = useCallback((id?: string) => move({ type: 'close', id }), [])
  const canEdit = live && Boolean(campaignId && canBrowse)
  const manager = useHomebrewManager({
    campaignId,
    pagePath: canBrowse ? pagePath : null,
    catalog,
    enabled: canEdit,
    closeDefinition,
  })
  // The sheet often opens above another drawer (an item card, a shop listing). Mantine drawers
  // each close on Escape from a window capture listener, in registration order, and only a
  // Drawer.Stack coordinates them. This layer mounts before any page drawer, so its listener
  // runs first: while a definition is open, Escape closes only the definition (UI review R2-1).
  const shown = useRef(closedSheet)
  // While the homebrew editor or delete confirmation is open above the sheet, Escape belongs to it.
  useEffect(() => {
    shown.current = manager.busy ? closedSheet : sheet
  }, [sheet, manager.busy])
  // A layout effect registers before every Mantine useEffect listener, even when this layer
  // and a page drawer mount in the same commit (a direct load of a shop page).
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !shown.current.ids.length) return
      event.stopImmediatePropagation()
      move(escapeAction(shown.current))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  // Stable across renders: the context value only changes when the glossary itself does, so pages
  // below (open menus, drawers) do not re-render on every library query update.
  const retrySource = useRef(source.retry)
  useEffect(() => {
    retrySource.current = () => {
      source.retry()
      if (homebrewFailure) void homebrew.refetch()
    }
  })
  const loadError = source.error ?? (houseRules !== undefined ? homebrewFailure : null)
  const homebrewError = houseRules === undefined ? homebrewFailure : null
  const retry = useCallback(() => retrySource.current(), [])

  const value = useMemo<GlossaryContextValue>(
    () => ({
      language,
      catalog,
      classRows: source.classRows ?? null,
      packs: source.packs,
      isDm,
      linker,
      bodies: source.bodies ?? null,
      bodiesError: source.bodiesError,
      indexError: source.indexError,
      loadError,
      homebrewError,
      requestBodies,
      retry,
      open,
      pagePath: canBrowse ? pagePath : null,
      campaignId,
      canEdit,
      manage: manager.manage,
      recent,
      remember,
    }),
    [
      language,
      catalog,
      source.classRows,
      source.packs,
      isDm,
      linker,
      source.bodies,
      source.bodiesError,
      source.indexError,
      loadError,
      homebrewError,
      requestBodies,
      retry,
      open,
      canBrowse,
      pagePath,
      campaignId,
      canEdit,
      manager.manage,
      recent,
      remember,
    ],
  )
  return (
    <PackOriginsContext.Provider value={origins.data ?? noPackOrigins}>
      <GlossaryContext.Provider value={value}>
        {children}
        <ReferenceSheet stack={sheet.ids} origin={sheet.origin} onBack={back} onClose={close} />
        {manager.element}
      </GlossaryContext.Provider>
    </PackOriginsContext.Provider>
  )
}

/** Campaign routes: the DM always browses; Players follow the DM's module switch. */
export function CampaignGlossaryLayer() {
  const campaign = useCampaign()
  const canBrowse = campaign.role === 'dm' || (campaign.player_modules ?? []).includes('glossary')
  return (
    <GlossaryLayer
      campaignId={campaign.id}
      canBrowse={canBrowse}
      isDm={campaign.role === 'dm'}
      pagePath={`/campaign/${campaign.id}/glossary`}
    >
      <Outlet />
    </GlossaryLayer>
  )
}

/** The campaign-independent glossary (demo and the account home). SRD only. */
export function StandaloneGlossaryLayer() {
  return (
    <GlossaryLayer campaignId={null} canBrowse pagePath="/glossary">
      <Outlet />
    </GlossaryLayer>
  )
}
