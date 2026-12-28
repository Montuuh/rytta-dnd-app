import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { Button, Menu, Text, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import {
  Eye,
  House,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  MessageCircle,
  Settings,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { modules } from './modules'
import { documentTitleKey } from './document-title'
import { config } from '@/shared/lib/config'
import { useQuery } from '@tanstack/react-query'
import {
  CampaignViewContext,
  campaignsQuery,
  forgetCampaignShells,
  rememberCampaignShell,
  keepsStaleData,
  useCampaignShell,
  leaveBlock,
  LeaveCampaignDialog,
  LeaveCampaignItem,
  membersQuery,
  type Campaign,
} from '@/features/campaigns'
import { closeOnEscapeWhileOpening } from '@/shared/ui/escape-while-opening'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { openerOf } from '@/shared/ui/opener'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { changeView } from '@/shared/ui/use-ways-out'
import { artUrl } from '@/shared/ui/art-url'
import '@/shared/ui/rows.css'
import { RecoveryDialog, UsernameDialog, useAuth, useSignOut, useUsername } from '@/features/auth'
import { RestBanner, RestProvider } from '@/features/rest'
import { useContentEditor } from '@/features/content-library'
import { AdminBanner, useAdminStatus, useOpenFailures } from '@/features/admin'
import { TellProblem } from '@/features/failures'
import { NewsBell, newsServedOn, useNewsDots } from '@/features/news'
import { NoticesLayer, type NoticeSwitch } from '@/features/push'
import { ShowLayer, ShowStrip, ShowStripFaces } from '@/features/showing'
import { CheatSheetHost, CheatSheetTrigger, forgetCheatSheets } from '@/features/cheat-sheet'
import { forgetGlossaryRecents } from '@/features/glossary'
import {
  forgetSearches,
  openSearch,
  SearchCatcher,
  SearchTrigger,
  useSearchStore,
  viewPlayerAction,
} from '@/features/search'
import { ConnectionStatus, ConnectionStrip } from './connection'
import { useConnection } from './use-connection'
import { useCheatSheetReach } from './use-cheat-sheet-reach'
import { useHeadHeight } from './use-head-height'
import { useNoticesHeight } from './use-notices-height'
import { settingsAreOpen } from './open-settings'
import { ConnectionContext } from '@/shared/lib/connection-context'
import { isTableDisplay } from '@/shared/lib/table-display'
import { SettingsPanel } from '@/pages/settings-panel'
import { LootHost } from './loot-host'
import { RewardHost } from './reward-host'
import { StashHost } from './stash-host'
import { ShowHost } from './show-host'
import { useSearchShortcuts } from './use-search-shortcuts'
import { BookshelfGlyph } from '@/shared/ui/glyphs/drawings/bookshelf'
import { HouseGlyph } from '@/shared/ui/glyphs/drawings/house'

/**
 * RYT-179: the DM entry is current on the campaign index and on the Members page, where the
 * command centre's panels live; every other campaign route keeps its own mark. A link without
 * `end` matches the whole campaign, so the end flag is dropped only on the Members page.
 */
function dmEntryEnd(pathname: string, to: string) {
  const rest = pathname.startsWith(to) ? pathname.slice(to.length) : ''
  return !/^\/members(\/|$)/.test(rest)
}

/** Settings links into a campaign Members page leave the drawer behind them. */
const membersPage = /^\/campaign\/[^/]+\/members/

/** RYT-069: Settings is a right-hand drawer over the current page, not a page of its own. */
const SettingsDrawerContext = createContext<() => void>(() => {})

/** Old `/settings` links open the drawer over the home screen. */
export function SettingsRoute() {
  const openSettings = useContext(SettingsDrawerContext)
  const navigate = useNavigate()
  useEffect(() => {
    void navigate('/', { replace: true })
    // Open once the address is replaced: replacing it after the drawer took its history entry would
    // erase that entry, and closing a dialog inside Settings would then close Settings too.
    window.setTimeout(openSettings, 0)
  }, [openSettings, navigate])
  return null
}

const defaultActivePaths = new Set(['/glossary'])
/** Phones show this many destinations before folding the rest into "More". */
const bottomSlots = 5

type NavEntry = {
  to: string
  label: string
  /** Shorter bottom-bar label; it must stay contained in the full accessible label. */
  short?: string
  /** The line drawing of the phone's bottom bar. */
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>
  /** The silhouette of the top bar and of "More". */
  glyph: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>
  dm?: boolean
  key?: string
  /** RYT-006: something new waits there (a quiet dot, named for screen readers). */
  news?: boolean
}

const sessionModules = ['combat', 'tabletop']
/** Stable sort rank: session tools first, everything else keeps its catalogue order. */
const sessionRank = (key?: string) => {
  const index = sessionModules.indexOf(key ?? '')
  return index === -1 ? sessionModules.length : index
}

/** Only reachable destinations appear in navigation. Planned modules live in the DM module
 * controls (DM Command Center) instead of crowding the bar. */
function useNavEntries(
  campaign: Campaign | undefined,
  playerPreview: boolean,
  fromShell = false,
): NavEntry[] {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const live = config.VITE_DATA_MODE === 'supabase'
  // RYT-254 (N5): a dot where news reached the Player; a kept shell draws the last count read.
  const newsModules: readonly string[] = useNewsDots(
    campaign?.id,
    live && campaign?.role === 'player' && !playerPreview && newsServedOn(pathname),
    fromShell,
  )
  if (!live)
    return modules
      .filter(({ path }) => defaultActivePaths.has(path))
      .map(({ path, label, icon, glyph }) => ({ to: path, label: t(label), icon, glyph }))
  const prefix = pathname.match(/^\/campaign\/[^/]+/)?.[0]
  if (!prefix || !campaign) return []
  const effectiveDm = campaign.role === 'dm' && !playerPreview
  const enabledKeys = new Set(campaign.player_modules ?? ['party'])
  // Planned modules never become destinations, even if an old campaign row enables them.
  const reachable = modules.filter(
    ({ key, implemented }) => implemented && (effectiveDm || enabledKeys.has(key)),
  )
  const entries: NavEntry[] = reachable.map(({ key, path, label, icon, glyph }) => ({
    to: `${prefix}${path}`,
    label: t(label),
    icon,
    glyph,
    key,
    news: newsModules.includes(key),
  }))
  // Running a session (RYT-255, M11): Party, Combat and the Table in one tap, ahead of the rest.
  const dmRank = (key?: string) => (key === 'party' ? -1 : sessionRank(key))
  if (effectiveDm) entries.sort((a, b) => dmRank(a.key) - dmRank(b.key))
  // The DM's landing, the command centre, is the first destination (RYT-027, RYT-255 "Inicio").
  if (effectiveDm)
    entries.unshift({
      to: prefix,
      label: t('centre.nav.home'),
      icon: House,
      glyph: HouseGlyph,
      dm: true,
    })
  return entries
}

/** A quiet mark on a destination with something new; its name is read with the label. "Más"
 * names the destinations inside it that have news. */
function NewsDot({ news, inside }: { news?: boolean; inside?: string[] }) {
  const { t } = useTranslation()
  if (!news) return null
  return (
    <span className="nav-news">
      <VisuallyHidden>
        {` · ${inside?.length ? t('news.dotInside', { modules: inside.join(', ') }) : t('news.dotHere')}`}
      </VisuallyHidden>
    </span>
  )
}

function TopNavigation({ entries }: { entries: NavEntry[] }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const nav = useRef<HTMLElement>(null)
  // Tabs scroll when they do not fit: keep the current one in view after navigating.
  useEffect(() => {
    nav.current?.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [pathname])
  return (
    <nav ref={nav} aria-label={t('nav.main')} className="nav-tabs">
      {entries.map(({ to, label, glyph: Icon, dm, news }) => (
        <NavLink
          key={to}
          to={to}
          end={dm ? dmEntryEnd(pathname, to) : undefined}
          className={({ isActive }) =>
            `nav-item ${dm ? 'nav-item-dm' : ''} ${isActive ? 'active' : ''}`
          }
        >
          <Icon size={20} aria-hidden="true" />
          {label}
          <NewsDot news={news} />
        </NavLink>
      ))}
    </nav>
  )
}

function BottomNavigation({ entries }: { entries: NavEntry[] }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const [opened, { open, close }] = useDisclosure(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  const navigated = useRef(false)
  const overflow = entries.length > bottomSlots
  const primary = overflow ? entries.slice(0, bottomSlots - 1) : entries
  const rest = overflow ? entries.slice(bottomSlots - 1) : []
  const moreNews = rest.filter((entry) => entry.news).map((entry) => entry.label)
  const moreActive = rest.some(({ to }) => pathname === to || pathname.startsWith(`${to}/`))
  useEffect(close, [pathname, close])
  return (
    <>
      <nav aria-label={t('nav.main')} className="bottom-nav">
        {primary.map(({ to, label, short, icon: Icon, dm, news }) => (
          <NavLink
            key={to}
            to={to}
            end={dm ? dmEntryEnd(pathname, to) : undefined}
            // A short label is read whole; the dot's words go with it (RYT-254).
            aria-label={short ? (news ? `${label} · ${t('news.dotHere')}` : label) : undefined}
            className={({ isActive }) =>
              `bottom-nav-item ${dm ? 'is-dm' : ''} ${isActive ? 'active' : ''}`
            }
          >
            <Icon size={22} aria-hidden="true" />
            <span className="bottom-nav-label">{short ?? label}</span>
            <NewsDot news={news} />
          </NavLink>
        ))}
        {overflow && (
          <UnstyledButton
            ref={moreButton}
            className={`bottom-nav-item ${moreActive ? 'active' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={opened}
            aria-label={
              moreNews.length > 0
                ? `${t('nav.moreOpen')} · ${t('news.dotInside', { modules: moreNews.join(', ') })}`
                : t('nav.moreOpen')
            }
            onClick={open}
          >
            <MenuIcon size={22} aria-hidden="true" />
            <span className="bottom-nav-label">{t('nav.more')}</span>
            <NewsDot news={moreNews.length > 0} inside={moreNews} />
          </UnstyledButton>
        )}
      </nav>
      <Drawer
        opened={opened}
        onClose={close}
        position="bottom"
        size="auto"
        title={t('nav.moreTitle')}
        closeButtonProps={{ 'aria-label': t('nav.close'), size: 44 }}
        onExitTransitionEnd={() => {
          if (!navigated.current) moreButton.current?.focus()
          navigated.current = false
        }}
        returnFocus={false}
      >
        <ul className="rows">
          {rest.map(({ to, label, glyph: Icon, news }) => (
            <li key={to} className="rows-line">
              <NavLink
                to={to}
                // Choosing a destination lets the route change focus main content instead.
                onClick={() => {
                  navigated.current = to !== pathname
                  close()
                }}
                className="rows-press"
              >
                <Icon size={24} aria-hidden="true" />
                <span className="rows-name">{label}</span>
                <NewsDot news={news} />
              </NavLink>
            </li>
          ))}
        </ul>
      </Drawer>
    </>
  )
}

/** The emblem always goes to My campaigns; inside a campaign the name beside it is that
 * campaign's home, so there is a way back to the list from every page (J1-12). */
function BrandLink({
  campaign,
  live,
  emblem,
  copy,
}: {
  campaign: Campaign | undefined
  live: boolean
  emblem: ReactNode
  copy: ReactNode
}) {
  const { t } = useTranslation()
  if (!live)
    return (
      <div className="brand-bar">
        {emblem}
        {copy}
      </div>
    )
  const hubLabel = `RYTTA · ${t('hub.title')}`
  if (!campaign)
    return (
      <NavLink to="/" end className="brand-bar" aria-label={hubLabel}>
        {emblem}
        {copy}
      </NavLink>
    )
  return (
    <div className="brand-bar">
      <NavLink to="/" className="brand-home" aria-label={hubLabel}>
        {emblem}
      </NavLink>
      <NavLink
        to={`/campaign/${campaign.id}`}
        end
        className="brand-campaign"
        aria-label={t('nav.campaignHome', { name: campaign.name })}
      >
        {copy}
      </NavLink>
    </div>
  )
}

/** Asked for and not entered yet: the members may still load, or a Player has to be chosen. */
type AskedView = {
  scope: string
  /** RYT-246: from Settings, the Player view opens where a Player lands. */
  landing: boolean
  choosing: boolean
  /** Where focus returns when the choice is given up; the page without it. */
  opener: HTMLElement | null
}
const onScreen = (node: HTMLElement | null) => (node?.getClientRects().length ? node : null)

/** What the device keeps of each account: all of it goes, or all but the account signed in. */
function forgetKept(keep?: string) {
  forgetCampaignShells(keep)
  forgetSearches(keep)
  forgetGlossaryRecents(keep)
  forgetCheatSheets(keep)
}

export function Layout() {
  const { t } = useTranslation()
  const { state } = useAuth()
  const signOut = useSignOut()
  const username = useUsername().data
  const contentEditor = useContentEditor()
  const adminStatus = useAdminStatus().data
  const failures = useOpenFailures(!!adminStatus?.super_admin).data ?? 0
  const live = config.VITE_DATA_MODE === 'supabase'
  const connection = useConnection()
  const [previewScope, setPreviewScope] = useState<string | null>(null)
  const [previewUserId, setPreviewUserId] = useState<string | null>(null)
  const [previewLabel, setPreviewLabel] = useState<string | null>(null)
  const [askedView, setAskedView] = useState<AskedView | null>(null)
  // RYT-095: the campaign being left from the profile menu (kept while the caches drop).
  const [leaving, setLeaving] = useState<{ id: string; name: string } | null>(null)
  // RYT-276: the sheet to tell a problem.
  const [telling, setTelling] = useState(false)
  const [opened, { open, close }] = useDisclosure(false)
  const [settingsOpened, settings] = useDisclosure(false)
  // RYT-078: true from opening the Settings drawer until its exit transition ends (focus is back
  // on the profile button), so the username dialog opens only after the drawer is fully gone.
  const [settingsShown, setSettingsShown] = useState(false)
  // RYT-115: the account dialog inside the drawer takes Escape first.
  const [accountDialog, setAccountDialog] = useState(false)
  if (settingsOpened && !settingsShown) setSettingsShown(true)
  // RYT-264: Settings opened to change a notice, and the line of the page that asked.
  const [noticeAsked, setNoticeAsked] = useState<NoticeSwitch | null>(null)
  const noticeLine = useRef<() => HTMLElement | null>(() => null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const previewBack = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const restoreMenuFocus = useRef(false)
  const stopEarlyEscape = useRef(() => {})
  useEffect(() => () => stopEarlyEscape.current(), [])
  // RYT-136: focus goes back to the trigger once, and only while it is still where the menu left it
  // (inside the closing menu or on the page): a person who has tabbed or clicked to another control
  // keeps it. A choice that opens a dialog or a drawer, or leaves the page, has cleared the flag:
  // that overlay hands focus back itself.
  const closeProfileMenu = () => {
    stopEarlyEscape.current()
    close()
    // The dropdown may only mount after this call (Escape in the frame it opens) and then takes
    // focus for its first item: it is what is leaving, so look for it once the frame has rendered.
    requestAnimationFrame(() => {
      if (!restoreMenuFocus.current) return
      focusWhenReady(() => menuButton.current, {
        from: menuButton.current,
        leaving: [...document.querySelectorAll('[role="menu"]')],
      })
    })
  }
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const campaignId = pathname.match(/^\/campaign\/([^/]+)/)?.[1]
  const campaigns = useQuery({
    ...campaignsQuery(state.user?.id ?? ''),
    enabled: live && !!state.user && !!campaignId,
  })
  // RYT-013: a failed refresh keeps the campaign's header and navigation, as the screen keeps its data.
  const listed =
    !campaigns.isError || keepsStaleData(campaigns.data, campaigns.error)
      ? campaigns.data?.find((c) => c.id === campaignId)
      : undefined
  // RYT-160: after a reload without signal, the campaign kept on the device names the header and
  // draws the navigation; its screens wait for the network.
  const shell = useCampaignShell(state.user?.id, campaignId, campaigns)
  const campaign = listed ?? shell
  // A kept campaign only draws: nothing is requested or offered with it.
  const fromShell = !listed && Boolean(shell)
  // RYT-153: inside through the admin panel, not as a member: nothing to leave.
  const adminInside = Boolean(
    campaign && adminStatus?.access.some((a) => a.campaign_id === campaign.id),
  )
  // RYT-160: an opened campaign is kept for an offline reload, unless entered through the admin
  // panel (temporary, audited access: RYT-153).
  const keepUser = state.user?.id
  useEffect(() => {
    if (!keepUser || !listed || !adminStatus) return
    if (adminStatus.access.some((access) => access.campaign_id === listed.id)) return
    rememberCampaignShell(keepUser, listed)
  }, [keepUser, listed, adminStatus])
  const scope = `${state.user?.id}:${campaignId}`
  const playerPreview = campaign?.role === 'dm' && previewScope === scope
  const members = useQuery({
    ...membersQuery(state.user?.id ?? '', campaignId ?? ''),
    enabled: live && !!state.user && !!campaignId && campaign?.role === 'dm' && !fromShell,
  })
  const previewPlayers = members.data?.filter((member) => member.role === 'player') ?? []
  const entries = useNavEntries(campaign, playerPreview, fromShell)
  // The DM's own tools: never in Player view or on a kept campaign shell.
  const dmTools = live && !!state.user && campaign?.role === 'dm' && !playerPreview && !fromShell
  // RYT-266: what is shown to one Player is named there, so never on a screen the table looks at.
  const showingTo = dmTools && campaign && !isTableDisplay(pathname) ? campaign.id : null
  // RYT-257: one search for everybody, on every campaign screen but the fight the table shares.
  const searchOn = live && !!state.user && !!campaign && !fromShell && !isTableDisplay(pathname)
  // RYT-268: the DM's cheat sheet, also without signal where it was opened before.
  const cheatSheet = useCheatSheetReach({
    connection: connection.phase,
    campaignId: campaignId ?? null,
    role: campaign?.role ?? null,
    fromShell,
    playerView: playerPreview,
    adminInside,
  })
  useSearchShortcuts(searchOn, useSearchStore().shell.open, openSearch)
  // One destination needs no bar: the header already names the page and links home.
  const showNav = (!live || !!campaign) && entries.length > 1
  const mainRef = useRef<HTMLElement>(null)
  const notices = useNoticesHeight()
  useHeadHeight(cheatSheet.reach === 'button', pathname)
  const previousPath = useRef(pathname)
  // RYT-115: the legal links inside Settings leave the drawer behind them.
  const closeSettings = settings.close
  // Leaving through a link in the drawer (or by signing out) hands focus to the page, not the header.
  const leaveFocus = useRef(false)
  const settingsOpenRef = useRef(settingsOpened)
  useEffect(() => {
    settingsOpenRef.current = settingsOpened
  }, [settingsOpened])
  useEffect(() => {
    if (pathname === '/privacy' || pathname === '/terms' || membersPage.test(pathname)) {
      if (settingsOpenRef.current) leaveFocus.current = true
      closeSettings()
    }
  }, [pathname, closeSettings])
  // RYT-264: and so does a touched notice, for the page it opens.
  useEffect(() => {
    if (!settingsOpened) return
    return settingsAreOpen(() => {
      leaveFocus.current = true
      closeSettings()
    })
  }, [settingsOpened, closeSettings])
  // RYT-160: signed out (also a session that expired while the app was closed), no campaign shell
  // stays on the device, nor the last searches (RYT-257); signed in, only this account's.
  const signedInId = state.user?.id
  useEffect(() => {
    // A start without signal can end signed out (`connection`): the session is still on the device,
    // so its campaigns stay too.
    if (state.status === 'signed-out' && state.issue !== 'connection') forgetKept()
    else if (signedInId) forgetKept(signedInId)
  }, [state.status, state.issue, signedInId])
  // Signing out (account deletion) leaves nothing to set up behind the landing.
  const wasSignedIn = useRef(false)
  useEffect(() => {
    if (wasSignedIn.current && !state.user) {
      leaveFocus.current = true
      closeSettings()
      setAccountDialog(false)
    }
    wasSignedIn.current = !!state.user
  }, [state.user, closeSettings])
  const pageTitleKey = documentTitleKey({ pathname, live, signedIn: state.status === 'signed-in' })
  const [ownTurn, setOwnTurn] = useState(false)
  useEffect(() => {
    const on = (event: Event) =>
      setOwnTurn((event as CustomEvent<{ yours: boolean }>).detail.yours === true)
    window.addEventListener('rytta:own-turn', on)
    return () => window.removeEventListener('rytta:own-turn', on)
  }, [])
  useEffect(() => {
    if (previousPath.current !== pathname) {
      // RYT-093: moving inside the content library keeps focus and scroll; the library moves them.
      const withinLibrary =
        previousPath.current.startsWith('/library') && pathname.startsWith('/library')
      // An old /settings link redirects with the drawer open: focus stays inside the dialog.
      if (!settingsOpened && !withinLibrary) mainRef.current?.focus()
      if (!withinLibrary) window.scrollTo(0, 0)
      previousPath.current = pathname
    }
    const title = pageTitleKey ? t(pageTitleKey) : (campaign?.name ?? 'Rytta')
    const base = title === 'Rytta' ? 'Rytta' : `${title} · Rytta`
    // RYT-126: on the Player's own turn a background tab says so (combat raises the event).
    document.title = ownTurn ? `${t('combat.turn.yours')} ${base}` : base
  }, [pathname, t, pageTitleKey, settingsOpened, campaign?.name, ownTurn])
  const enterPreview = (userId: string | null, label: string | null, landing: boolean) => {
    // Read now: the menu or the dialog that asked is closing, and focus may still be inside it.
    const leaving = [...document.querySelectorAll('[role="menu"], [role="dialog"]')]
    setPreviewUserId(userId)
    setPreviewLabel(label)
    setPreviewScope(scope)
    setAskedView(null)
    if (landing && campaignId) navigate(`/campaign/${campaignId}`)
    focusWhenReady(() => previewBack.current, { preventScroll: true, leaving })
  }
  const exitPreview = () =>
    changeView(() => {
      setPreviewScope(null)
      setPreviewUserId(null)
      setPreviewLabel(null)
      // The line that holds focus unmounts. The map of a phone has no header to go back to.
      focusWhenReady(() => onScreen(menuButton.current) ?? mainRef.current, { preventScroll: true })
    })
  const viewAsPlayer = (landing: boolean, opener: HTMLElement | null) =>
    setAskedView({ scope, landing, opener, choosing: false })
  // RYT-262: the campaign search asks through the address, once.
  const canPreview = campaign?.role === 'dm' && !fromShell
  const viewInAddress = canPreview && params.get('do') === viewPlayerAction
  const viewAsked =
    askedView?.scope === scope && !askedView.choosing && !viewInAddress && !members.isPending
  const settleView = useRef(() => {})
  const askInAddress = useRef(() => {})
  useEffect(() => {
    // One Player is entered at once, several are chosen from, none is the view of any Player.
    settleView.current = () => {
      const [only] = previewPlayers
      if (previewPlayers.length > 1) setAskedView((asked) => asked && { ...asked, choosing: true })
      else enterPreview(only?.user_id ?? null, only?.display_name ?? null, !!askedView?.landing)
    }
    askInAddress.current = () => {
      if (!playerPreview) viewAsPlayer(false, null)
    }
  })
  useEffect(() => {
    if (!viewInAddress) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
    askInAddress.current()
  }, [viewInAddress, setParams])
  useEffect(() => {
    if (viewAsked) settleView.current()
  }, [viewAsked])
  const choosePlayer = (userId: string, label: string) => {
    const landing = !!askedView?.landing
    setAskedView(null)
    // The dialog gives its history entry back before the page underneath changes.
    void afterOverlayEntriesSettle().then(() => enterPreview(userId, label, landing))
  }
  const giveUpChoosing = () => {
    const opener = askedView?.opener ?? null
    setAskedView(null)
    focusWhenReady(() => onScreen(opener) ?? mainRef.current, { preventScroll: true })
  }
  const canLeave = live && !!campaign && !fromShell && !playerPreview && !adminInside
  return (
    <CampaignViewContext.Provider
      value={{
        playerPreview,
        previewUserId: playerPreview ? previewUserId : null,
        previewLabel: playerPreview ? previewLabel : null,
        requestPlayerPreview: canPreview
          ? () => {
              const opener = openerOf()
              changeView(() => viewAsPlayer(true, opener))
            }
          : undefined,
      }}
    >
      <RestProvider campaignId={live && campaign && !fromShell ? campaign.id : null}>
        <div
          className={`app-layout ${live && !pathname.startsWith('/campaign/') ? 'account-layout' : ''} ${pathname.startsWith('/campaign/') ? 'campaign-layout' : ''} ${pathname.startsWith('/library') ? 'library-layout' : ''} ${campaign?.role === 'dm' && !playerPreview ? 'dm-layout' : ''} ${showNav ? 'has-bottom-nav' : ''}`}
        >
          <a
            className="skip-link"
            href="#main-content"
            onClick={(event) => {
              event.preventDefault()
              mainRef.current?.focus()
            }}
          >
            {t('nav.skip')}
          </a>
          <div className="workspace">
            <header className="app-header">
              <div className="topbar">
                <BrandLink
                  campaign={campaign}
                  live={live && !!state.user}
                  emblem={
                    <img
                      className="brand-emblem"
                      src={artUrl('brand/emblem')}
                      alt=""
                      width={40}
                      height={40}
                      draggable={false}
                    />
                  }
                  copy={
                    <div className="brand-copy">
                      <span className="brand-title">RYTTA</span>
                      {campaign && (
                        <Text
                          size="sm"
                          fw={600}
                          className="header-campaign-name user-copy"
                          title={campaign.name}
                        >
                          {campaign.name}
                        </Text>
                      )}
                    </div>
                  }
                />
                <div className="header-actions">
                  {cheatSheet.reach === 'button' && <CheatSheetTrigger />}
                  {searchOn && <SearchTrigger />}
                  {/* RYT-254: a Player's news; it shows only where the news layer serves them. */}
                  {live && campaign?.role === 'player' && !playerPreview && (
                    <NewsBell campaignId={campaign.id} />
                  )}
                  {!state.user ? (
                    // Signed out the profile menu would hold one item: open Settings directly.
                    <Button
                      ref={menuButton}
                      variant="subtle"
                      className="account-button profile-trigger-btn"
                      leftSection={<Settings size={18} aria-hidden="true" />}
                      aria-haspopup="dialog"
                      aria-expanded={settingsOpened}
                      onClick={settings.open}
                    >
                      <span className="profile-label">{t('nav.settings')}</span>
                    </Button>
                  ) : (
                    <Menu
                      opened={opened}
                      onChange={(value) => {
                        if (value) {
                          restoreMenuFocus.current = true
                          open()
                          // Escape in the frame the menu opens reaches no listener yet: close it from the page.
                          stopEarlyEscape.current()
                          stopEarlyEscape.current = closeOnEscapeWhileOpening(() =>
                            closeProfileMenu(),
                          )
                        } else closeProfileMenu()
                      }}
                      position="bottom-end"
                      width={260}
                      withinPortal
                      withInitialFocusPlaceholder={false}
                      returnFocus={false}
                    >
                      <Menu.Target>
                        <Button
                          ref={menuButton}
                          variant="subtle"
                          className="account-button profile-trigger-btn"
                          leftSection={
                            state.user ? (
                              <UserRound size={18} aria-hidden="true" />
                            ) : (
                              <Settings size={18} aria-hidden="true" />
                            )
                          }
                          aria-label={
                            state.user
                              ? `${t('account.profile')} · ${username ? `${username} · ` : ''}${t('auth.account', { email: state.user.email })}${failures > 0 ? ` · ${t('superAdmin.failures.open', { count: failures })}` : ''}`
                              : `${t('nav.settings')} · ${t('account.menu')}`
                          }
                        >
                          <span className="profile-label">
                            {t(state.user ? 'account.profile' : 'nav.settings')}
                          </span>
                          {/* F6 A: the count is in the button's name; the mark only draws it. */}
                          {failures > 0 && (
                            <span className="profile-failures" aria-hidden="true">
                              {failures}
                            </span>
                          )}
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown className="account-dropdown" maw="calc(100vw - 32px)">
                        {state.user && (
                          <>
                            <Menu.Label className="user-copy">
                              {username && <span className="user-name">{username}</span>}
                              <span className="user-email">{state.user.email}</span>
                            </Menu.Label>
                            <Menu.Item
                              component={NavLink}
                              to="/"
                              leftSection={<LayoutGrid size={18} aria-hidden="true" />}
                            >
                              {t('hub.title')}
                            </Menu.Item>
                            {adminStatus?.super_admin && (
                              <Menu.Item
                                component={NavLink}
                                to="/admin"
                                leftSection={<ShieldCheck size={18} aria-hidden="true" />}
                                rightSection={
                                  failures > 0 ? (
                                    <span className="profile-failures" data-inline="">
                                      <span aria-hidden="true">{failures}</span>
                                      <span className="visually-hidden">
                                        {t('superAdmin.failures.open', { count: failures })}
                                      </span>
                                    </span>
                                  ) : undefined
                                }
                              >
                                {t('superAdmin.title')}
                              </Menu.Item>
                            )}
                            {contentEditor && !adminStatus?.super_admin && (
                              <Menu.Item
                                component={NavLink}
                                to="/library"
                                leftSection={<BookshelfGlyph size={20} aria-hidden="true" />}
                              >
                                {t('library.title')}
                              </Menu.Item>
                            )}
                            {/* What the DM does in the open campaign is its own group, with its name. */}
                            {campaign && canPreview && (
                              <>
                                <Menu.Divider />
                                <Menu.Label className="user-copy">{campaign.name}</Menu.Label>
                                <Menu.Item
                                  leftSection={<Eye size={18} aria-hidden="true" />}
                                  onClick={() => {
                                    if (playerPreview) return exitPreview()
                                    changeView(() => {
                                      // The Player view takes focus, or the dialog to choose one.
                                      restoreMenuFocus.current = false
                                      viewAsPlayer(false, menuButton.current)
                                    })
                                  }}
                                >
                                  {t(playerPreview ? 'shell.exitPreview' : 'start.preview')}
                                </Menu.Item>
                              </>
                            )}
                            <Menu.Divider />
                          </>
                        )}
                        {/* Language and theme live only in the Settings drawer (RYT-033, RYT-069). */}
                        <Menu.Item
                          leftSection={<Settings size={18} aria-hidden="true" />}
                          aria-haspopup="dialog"
                          // The drawer takes focus; it hands it back to the trigger when it closes.
                          onClick={() => {
                            restoreMenuFocus.current = false
                            settings.open()
                          }}
                        >
                          {t('nav.settings')}
                        </Menu.Item>
                        {live && state.user && (
                          <Menu.Item
                            leftSection={<MessageCircle size={18} aria-hidden="true" />}
                            aria-haspopup="dialog"
                            onClick={() => {
                              // The sheet takes focus; it hands it back to the trigger when it closes.
                              restoreMenuFocus.current = false
                              setTelling(true)
                            }}
                          >
                            {t('tell.title')}
                          </Menu.Item>
                        )}
                        {state.user && (
                          <>
                            <Menu.Divider />
                            <Menu.Item
                              leftSection={<LogOut size={18} aria-hidden="true" />}
                              onClick={signOut.request}
                            >
                              {t('auth.signOut')}
                            </Menu.Item>
                            {/* RYT-095, F-041: leaving the campaign is last and apart. */}
                            {campaign && canLeave && (
                              <>
                                <Menu.Divider />
                                {!canPreview && (
                                  <Menu.Label className="user-copy">{campaign.name}</Menu.Label>
                                )}
                                <LeaveCampaignItem
                                  block={leaveBlock(campaign.role, members.data, members.isError)}
                                  onSelect={() => {
                                    // The dialog takes focus; it hands it back to the trigger on cancel.
                                    restoreMenuFocus.current = false
                                    setLeaving({ id: campaign.id, name: campaign.name })
                                  }}
                                />
                              </>
                            )}
                          </>
                        )}
                      </Menu.Dropdown>
                    </Menu>
                  )}
                </div>
              </div>
              {showNav && (
                <div className="nav-tabs-row">
                  <TopNavigation entries={entries} />
                </div>
              )}
            </header>
            {/* The preview and group-rest notices stick together under the header (RYT-080). */}
            <div className="top-notices" ref={notices}>
              {live && <ConnectionStrip phase={connection.phase} retry={connection.retry} />}
              {playerPreview && (
                <div className="preview-line">
                  <span className="preview-line-text user-copy" role="status">
                    {previewLabel
                      ? t('shell.previewLine', { name: previewLabel })
                      : t('shell.previewLineGeneric')}
                  </span>
                  <UnstyledButton
                    ref={previewBack}
                    className="preview-line-back"
                    aria-label={t('shell.exitPreview')}
                    onClick={exitPreview}
                  >
                    {t('shell.previewBack')}
                  </UnstyledButton>
                </div>
              )}
              {live && campaign && !fromShell && <AdminBanner campaignId={campaign.id} />}
              {live && campaign && <RestBanner />}
              {showingTo && <ShowStrip campaignId={showingTo} />}
            </div>
            {showingTo && <ShowStripFaces campaignId={showingTo} />}
            {live && <ConnectionStatus phase={connection.phase} />}
            <CheatSheetHost {...cheatSheet}>
              <main id="main-content" ref={mainRef} tabIndex={-1}>
                <ConnectionContext.Provider value={connection.phase}>
                  <SettingsDrawerContext.Provider value={settings.open}>
                    <LootHost campaignId={dmTools && campaign ? campaign.id : null}>
                      <RewardHost campaignId={dmTools && campaign ? campaign.id : null}>
                        <StashHost campaignId={dmTools && campaign ? campaign.id : null}>
                          <ShowHost campaignId={dmTools && campaign ? campaign.id : null}>
                            <NoticesLayer
                              on={live && !!state.user && campaign?.role === 'player' && !fromShell}
                              at={`${state.user?.id}:${pathname}`}
                              openSettings={(kind, line) => {
                                noticeLine.current = line
                                setNoticeAsked(kind)
                                settings.open()
                              }}
                            >
                              <PartBoundary
                                at={pathname}
                                name={pageTitleKey ? t(pageTitleKey) : undefined}
                              >
                                <Outlet key={state.user?.id ?? 'guest'} />
                              </PartBoundary>
                            </NoticesLayer>
                          </ShowHost>
                        </StashHost>
                      </RewardHost>
                    </LootHost>
                  </SettingsDrawerContext.Provider>
                </ConnectionContext.Provider>
              </main>
            </CheatSheetHost>
          </div>
          {showNav && <BottomNavigation entries={entries} />}
          {searchOn && <SearchCatcher />}
          <Drawer
            opened={settingsOpened}
            onClose={settings.close}
            position="right"
            // A medium panel beside the page; phones keep a strip of the page visible.
            size="calc(min(100vw - 1.5rem, 30rem))"
            title={t('nav.settings')}
            className="settings-drawer"
            closeOnEscape={!accountDialog}
            closeButtonProps={{ 'aria-label': t('settings.close'), size: 44 }}
            // A light veil keeps the page readable, so a new theme shows behind the panel.
            overlayProps={{ backgroundOpacity: 0.3 }}
            returnFocus={false}
            onExitTransitionEnd={() => {
              if (leaveFocus.current) {
                leaveFocus.current = false
                const page = document.getElementById('main-content')
                const target =
                  page?.querySelector<HTMLElement>('[data-leave-focus]') ??
                  page?.querySelector<HTMLElement>('h1') ??
                  page
                target?.focus()
              } else (noticeLine.current() ?? menuButton.current)?.focus()
              noticeLine.current = () => null
              setNoticeAsked(null)
              setSettingsShown(false)
            }}
          >
            <PartBoundary look="panel" name={t('nav.settings')}>
              <SettingsPanel
                onLeave={settings.close}
                onDialogChange={setAccountDialog}
                notice={noticeAsked}
              />
            </PartBoundary>
          </Drawer>
          <Modal
            opened={askedView?.choosing === true && askedView.scope === scope}
            onClose={giveUpChoosing}
            title={t('start.preview')}
            size="xs"
            centered
            returnFocus={false}
            closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
          >
            <ul className="preview-choice">
              {previewPlayers.map((member, at) => (
                <li key={member.user_id}>
                  <UnstyledButton
                    className="preview-choice-row user-copy"
                    data-autofocus={at === 0 || undefined}
                    onClick={() => choosePlayer(member.user_id, member.display_name)}
                  >
                    {member.display_name}
                  </UnstyledButton>
                </li>
              ))}
            </ul>
          </Modal>
          {leaving && (
            <LeaveCampaignDialog
              campaign={leaving}
              onClose={() => {
                setLeaving(null)
                focusWhenReady(() => menuButton.current)
              }}
              onLeft={() => setLeaving(null)}
            />
          )}
          {/* Always here: what was sent is said also after its sheet has closed. */}
          {live && state.user && (
            <TellProblem
              // Its own word: a brother of this one has the account as its key.
              key={`tell:${state.user.id}`}
              opened={telling}
              onClose={() => setTelling(false)}
              finalFocus={() => menuButton.current}
            />
          )}
          {signOut.dialog}
          {/* RYT-078: asks for a missing username after every sign-in, on any page. */}
          {/* RYT-157: signed in from a password reset link: choose the new password first. */}
          {live && state.user && (
            <RecoveryDialog
              onClosed={() => focusWhenReady(() => mainRef.current, { leaving: null })}
            />
          )}
          {live && state.user && !state.recovery && (
            <UsernameDialog
              suspended={settingsOpened || settingsShown}
              onClosed={() => mainRef.current?.focus()}
            />
          )}
          {live && state.user && !state.recovery && <ShowLayer key={state.user.id} />}
        </div>
      </RestProvider>
    </CampaignViewContext.Provider>
  )
}
