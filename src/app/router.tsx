import {
  BrowserRouter,
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router'
import { Suspense, useEffect, useRef, useState } from 'react'
import { MantineThemeProvider } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LoadingPage, LoadingScreen } from '@/shared/ui/loading-screen'
import { rememberOpened } from '@/shared/lib/boot-shape'
import { whenIdle } from '@/shared/lib/when-idle'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { lazyPart } from '@/shared/lib/failed-parts'
import { Layout, SettingsRoute } from './layout'
import {
  CampaignBoundary,
  CampaignHub,
  InviteTablePage,
  JoinPage,
  campaignsQuery,
  useCampaign,
  useCampaignView,
  type CampaignMark,
} from '@/features/campaigns'
import { documentTitleKey } from './document-title'
import { leaveSettings } from './open-settings'
import { takeReturnTo, useAuth } from '@/features/auth'
import { followNoticeTaps, somethingWritten } from '@/features/push'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { UnsavedDialog } from '@/shared/ui/unsaved-dialog'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { LibraryPage } from '@/features/content-library'
import { AdminPage } from '@/features/admin'
import {
  CharacterCreationPage,
  CharacterParty,
  CharacterRosterPage,
  CharacterSheetPage,
  equipmentSlot,
  PartyFace,
  RevealLayer,
} from '@/features/characters'
import { QuestsPage } from '@/features/quests'
import { ChroniclesPage, ChronicleLiveLayer, LastTime } from '@/features/chronicles'
import { NextSessionLead, NextSessionPage } from '@/features/next-session'
import { config } from '@/shared/lib/config'
import { routeOf, routerBasename } from '@/shared/lib/app-path'
import { SignInPage } from '@/pages/sign-in-page'
import { LegalPage } from '@/pages/legal-page'
// RYT-209: the DM's price marks and fixes, offered to the shops, storeroom and Forge. The layer is
// light (its marks and sheets load on first use) and the economy entrypoint is already in the shell.
import { CampaignTreasuryLayer } from '@/features/economy'
// RYT-257: the frame with its field; the results load when a hand reaches the magnifier or it is opened.
import { SearchLayer } from '@/features/search'
// RYT-268: the sheet lies in the app's frame; the campaign's glossary reaches it through this.
import { CheatSheetBridge } from '@/features/cheat-sheet'
// RYT-256: the header's bell brings the news with the app, so its layer has no load of its own to fail.
import { HubNewsMark, NewsLayer } from '@/features/news'
// RYT-265: the stash is a view of the inventory; the slot is light and its view loads when opened.
import { StashLine, stashSlot } from '@/features/stash'
// RYT-288: the screens these features offer are files of their own, fetched when they are shown.
// RYT-034: campaign pages render inside the trade layer (invitation popup, window, dock).
import { TradeLayer } from '@/features/trades'
// RYT-008: the glossary layer makes rules terms clickable on every campaign page.
import { CampaignGlossaryLayer, GlossaryPage, StandaloneGlossaryLayer } from '@/features/glossary'
// RYT-191 to RYT-195: the campaign's AI layer (importer, Forge, jobs and Oracle).
import { CampaignAiLayer } from '@/features/ai-forge'
import { InventoryPage } from '@/features/inventory'
import { ShopsPage } from '@/features/shops'
import { CombatEncounterPage, CombatPage, CombatTablePage } from '@/features/combat'
// ADR 032: the tabletop editor, the Player view and the chrome-less table screen.
import {
  EncounterMap,
  TableProjectionButton as ProjectionButton,
  TabletopPage,
  TabletopScenePage,
  TabletopTablePage,
} from '@/features/tabletop'
import {
  AiPendingLayer as PendingLayer,
  AiPendingStrip,
  ConnectGuidePage,
  ConsentPage,
} from '@/features/ai-connections'
import { LootCart } from './loot-host'

const DmHome = lazyPart(() =>
  import('@/pages/campaign-landing').then((module) => ({ default: module.DmHome })),
)
const DmCenterPage = lazyPart(() =>
  import('@/pages/dm-center-page').then((module) => ({ default: module.DmCenterPage })),
)

const SessionPage = lazyPart(() =>
  import('@/pages/session-page').then((module) => ({ default: module.SessionPage })),
)

/** An extra of the fight: when it cannot load, the fight stays. */
const TableProjectionButton = (props: { campaignId: string; short?: string }) => (
  <PartBoundary look="line">
    <ProjectionButton {...props} />
  </PartBoundary>
)

/** An extra of the campaign: when it cannot load, its pages stay. */
const AiPendingLayer = () => (
  <PartBoundary fallback={<Outlet />}>
    <PendingLayer />
  </PartBoundary>
)
/** RYT-254 (N11): under a Player's campaign in the hub, its news; one summary read serves all. */
const hubNewsMark: CampaignMark = (campaign) =>
  campaign.role === 'player' ? <HubNewsMark campaignId={campaign.id} /> : null
const ModulePage = lazyPart(() =>
  import('@/pages/module-page').then((module) => ({ default: module.ModulePage })),
)

/** Its layers lie one inside another: each would ask for its file only when the one around it has come. */
const campaignLayers = [
  PendingLayer,
  TradeLayer,
  CampaignAiLayer,
  CampaignGlossaryLayer,
  ChronicleLiveLayer,
]
const warm = (parts: readonly { warm: () => void }[]) => parts.forEach((part) => part.warm())

/**
 * RYT-288: from My campaigns the next step is one of them. Its layers and the first screen of whoever
 * is here are fetched together, once the page is still.
 */
function WarmCampaign() {
  const { state } = useAuth()
  const { data } = useQuery(campaignsQuery(state.user!.id))
  const plays = data?.some(({ role }) => role === 'player') ?? false
  const runs = data?.some(({ role }) => role === 'dm') ?? false
  useEffect(() => {
    if (!plays && !runs) return
    return whenIdle(() => {
      warm(campaignLayers)
      if (plays) CharacterParty.warm()
      if (runs) DmHome.warm()
    })
  }, [plays, runs])
  return null
}

/** After what the screen itself needs, on a slow connection too. */
const warmScreensMs = 4000
/**
 * RYT-288: the screens that are opened in the middle of a game are fetched behind the first one, so
 * that a table that loses the signal can still go from one to another, with what they had read.
 */
function useWarmScreens() {
  useEffect(() => {
    let cancel = () => {}
    const timer = window.setTimeout(() => {
      cancel = whenIdle(() =>
        warm([
          CharacterParty,
          CharacterSheetPage,
          CharacterRosterPage,
          InventoryPage,
          CombatPage,
          GlossaryPage,
          DmHome,
        ]),
      )
    }, warmScreensMs)
    return () => {
      window.clearTimeout(timer)
      cancel()
    }
  }, [])
}

/** RYT-029: the campaign index. The DM gets the command centre home; Players land on Party. */
function CampaignLanding() {
  const campaign = useCampaign()
  const { playerPreview } = useCampaignView()
  const dm = campaign.role === 'dm' && !playerPreview
  if (!dm) return <Navigate to={`/campaign/${campaign.id}/party`} replace />
  return <DmHome />
}

/** J3-16: the storeroom lives in the DM Command Center; a Player's equivalent is the inventory. */
function ItemsRedirect() {
  const { role } = useCampaign()
  return (
    <Navigate
      to={role === 'dm' ? '../members?panel=items' : '../inventory'}
      relative="path"
      replace
    />
  )
}

/** RYT-273 (A1): the group's stash after its characters, for the DM. */
function PartyStash() {
  return (
    <PartBoundary look="line">
      <StashLine campaignId={useCampaign().id} />
    </PartBoundary>
  )
}

/** RYT-234 (P6 A): a Player's first screen is Party; their AI's waiting changes show above it. */
function PlayerAiStrip() {
  const { role } = useCampaign()
  return role === 'player' ? (
    <PartBoundary look="line">
      <AiPendingStrip above />
    </PartBoundary>
  ) : null
}

/** RYT-259: a page that cannot load says so in its own place; the layers around it stay. */
function PageOutlet({ look = 'page' }: { look?: 'page' | 'start' }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  // The campaign's home has its name for a title; here the menu's word says which page it is.
  const title = shellTitle(pathname) ?? 'centre.nav.home'
  return (
    <PartBoundary look={look} at={pathname} name={t(title)}>
      {look === 'page' ? <WaitingOutlet part={pathname.split('/')[3]} /> : <Outlet />}
    </PartBoundary>
  )
}

/**
 * RYT-262: a part that is still loading leaves the frame, its header and navigation where they are
 * and waits as the page's shape. One boundary per section: a navigation is a transition, which
 * would keep the last page on screen, as if the tap had done nothing, until the part arrived.
 */
function WaitingOutlet({ part }: { part: string | undefined }) {
  return (
    <Suspense key={part ?? ''} fallback={<LoadingPage />}>
      <Outlet />
    </Suspense>
  )
}

function FrameOutlet() {
  const { pathname } = useLocation()
  return <WaitingOutlet part={pathname.split('/')[1]} />
}

/**
 * The campaign inside the app's frame: the page's shape until the list first answers. The boundary
 * stays mounted under it: mounting it again after a failed read would ask again, without end.
 */
function CampaignEntry() {
  const { state } = useAuth()
  useWarmScreens()
  const { isPending, fetchStatus } = useQuery(campaignsQuery(state.user!.id))
  // Without signal the list is paused: the campaign kept on the device takes the page (RYT-160).
  const waiting = isPending && fetchStatus !== 'paused'
  return (
    <>
      {waiting && <LoadingPage />}
      <div style={{ display: waiting ? 'none' : 'contents' }}>
        <CampaignBoundary shellTitle={shellTitle} />
      </div>
    </>
  )
}

/** J1-17: after signing in from a deep link the callback lands on the hub; this returns there. */
function RestoreReturnTo() {
  const { state } = useAuth()
  const navigate = useNavigate()
  useEffect(() => {
    if (state.status !== 'signed-in') return
    // RYT-245: a tab already on a table link leaves the remembered link to the tab that the
    // confirmation email opens (both tabs get the session at once).
    const here = routeOf(window.location.href, window.location.origin, import.meta.env.BASE_URL)
    if (here && /^\/unirse(?:\/|$)/.test(here)) return
    const route = takeReturnTo()
    if (route) void navigate(route, { replace: true })
  }, [state.status, navigate])
  return null
}

/** Over whatever is open: every sheet and dialog of the app, whose layers end at 420. */
const overAll = {
  components: {
    Modal: { defaultProps: { zIndex: 500, portalProps: { reuseTargetNode: false } } },
  },
}

/**
 * RYT-264: a touched notice goes to its screen as a link of the page would, so a page with unsaved
 * work asks first (`useLeaveGuard`, `useWaysOut`); for what was typed where nobody asks, this does.
 */
function OpenFromNotice() {
  const link = useRef<HTMLAnchorElement>(null)
  const writing = useRef<Element | null>(null)
  const questioned = useRef(false)
  const [going, setGoing] = useState<{ route: string } | null>(null)
  const [asking, setAsking] = useState<{ route: string; at: number; open: boolean } | null>(null)
  useEffect(
    () =>
      followNoticeTaps(
        () => routeOf(window.location.href, window.location.origin, import.meta.env.BASE_URL),
        (route) => {
          if (!somethingWritten()) return void leaveSettings().then(() => setGoing({ route }))
          // A second notice changes where the open question leads; it is not a second one.
          if (!questioned.current) writing.current = document.activeElement
          questioned.current = true
          setAsking((last) =>
            last?.open ? { ...last, route } : { route, at: (last?.at ?? 0) + 1, open: true },
          )
        },
      ),
    [],
  )
  // After the link has its address.
  useEffect(() => {
    if (going) link.current?.click()
  }, [going])
  const close = () => {
    questioned.current = false
    setAsking((last) => last && { ...last, open: false })
  }
  return (
    <>
      <Link ref={link} to={going?.route ?? '/'} hidden aria-hidden="true" tabIndex={-1} />
      {asking && (
        // Mounted with each question, so that it lies after the sheet it asks about.
        <MantineThemeProvider theme={overAll} key={asking.at}>
          <UnsavedDialog
            opened={asking.open}
            onStay={() => {
              close()
              const back = writing.current
              if (back instanceof HTMLElement)
                focusWhenReady(() => (back.isConnected ? back : null))
            }}
            onGo={() => {
              close()
              void afterOverlayEntriesSettle()
                .then(leaveSettings)
                .then(() => setGoing({ route: asking.route }))
            }}
          />
        </MantineThemeProvider>
      )}
    </>
  )
}

/** RYT-160: the title of an offline section of a kept campaign, as its document title. */
const shellTitle = (pathname: string) => documentTitleKey({ pathname, live: true, signedIn: true })

/** RYT-276: a failure names its screen as the screen names itself. */
function AdminRoute() {
  const { t } = useTranslation()
  return (
    <AdminPage
      placeTitle={(place) => {
        const key = shellTitle(place)
        return key && t(key)
      }}
    />
  )
}

export function AppRouter() {
  const { state } = useAuth()
  const live = config.VITE_DATA_MODE === 'supabase'
  // Until the session is first known the opening screen goes on alone: the app's frame would come
  // with a visitor's header and change it at once. A later check happens inside the frame.
  const known = state.status !== 'loading'
  const [opened, setOpened] = useState(known)
  if (known && !opened) setOpened(true)
  useEffect(() => {
    if (known) rememberOpened()
  }, [known])
  return (
    <BrowserRouter basename={routerBasename(import.meta.env.BASE_URL)}>
      <RestoreReturnTo />
      <OpenFromNotice />
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          {/* The table screen lies under the miniatures: no app chrome around the map. */}
          {live && state.status === 'signed-in' && (
            <Route
              path="campaign/:campaignId/tabletop-table"
              element={<CampaignBoundary shellTitle={shellTitle} />}
            >
              <Route element={<PageOutlet look="start" />}>
                <Route index element={<TabletopTablePage />} />
              </Route>
            </Route>
          )}
          {/* RYT-245 (I2 A): the invitation on a tablet or TV in the middle of the table. */}
          {live && state.status === 'signed-in' && (
            <Route
              path="campaign/:campaignId/invite-table"
              element={<CampaignBoundary shellTitle={shellTitle} />}
            >
              <Route element={<PageOutlet look="start" />}>
                <Route index element={<InviteTablePage />} />
              </Route>
            </Route>
          )}
          {!opened &&
            ['settings', '*'].map((path) => (
              <Route key={path} path={path} element={<LoadingScreen />} />
            ))}
          <Route element={<Layout />}>
            <Route element={<FrameOutlet />}>
              {/* RYT-069: Settings is a drawer; old links open it over the home screen. */}
              <Route path="settings" element={<SettingsRoute />} />
              {/* RYT-115: public documents, reachable signed out, so they sit before the gate. */}
              <Route path="privacy" element={<LegalPage kind="privacy" />} />
              <Route path="terms" element={<LegalPage kind="terms" />} />
              {live && state.status !== 'signed-in' ? (
                <Route
                  path="*"
                  element={
                    state.status === 'loading' ? <LoadingScreen shape="compass" /> : <SignInPage />
                  }
                />
              ) : (
                <>
                  <Route
                    index
                    element={
                      live ? (
                        <>
                          <CampaignHub campaignMark={hubNewsMark} />
                          <WarmCampaign />
                        </>
                      ) : (
                        <Navigate to="/glossary" replace />
                      )
                    }
                  />

                  {live && (
                    <Route path="campaign/:campaignId" element={<CampaignEntry />}>
                      <Route element={<AiPendingLayer />}>
                        <Route element={<NewsLayer />}>
                          <Route element={<TradeLayer Face={PartyFace} />}>
                            <Route element={<CampaignAiLayer />}>
                              <Route element={<CampaignTreasuryLayer />}>
                                <Route element={<CampaignGlossaryLayer />}>
                                  <Route
                                    element={
                                      <>
                                        <CheatSheetBridge />
                                        <LootCart />
                                        <RevealLayer />
                                        <SearchLayer />
                                      </>
                                    }
                                  >
                                    <Route element={<ChronicleLiveLayer />}>
                                      <Route element={<PageOutlet />}>
                                        <Route index element={<CampaignLanding />} />
                                        <Route
                                          path="party"
                                          element={
                                            <>
                                              <PlayerAiStrip />
                                              <CharacterParty
                                                lead={<NextSessionLead last={<LastTime />} />}
                                                stash={<PartyStash />}
                                              />
                                            </>
                                          }
                                        />
                                        <Route
                                          path="party/roster"
                                          element={<CharacterRosterPage />}
                                        />
                                        <Route
                                          path="party/:characterId"
                                          element={<CharacterSheetPage />}
                                        />
                                        <Route
                                          path="party/:characterId/create"
                                          element={<CharacterCreationPage />}
                                        />
                                        <Route path="members" element={<DmCenterPage />} />
                                        <Route path="session" element={<SessionPage />} />
                                        <Route path="next-session" element={<NextSessionPage />} />
                                        {/* RYT-027: the storeroom moved into the DM Command Center. */}
                                        <Route path="items" element={<ItemsRedirect />} />
                                        <Route
                                          path="inventory"
                                          element={
                                            <InventoryPage
                                              stash={stashSlot}
                                              equipment={equipmentSlot}
                                            />
                                          }
                                        />
                                        <Route path="shops" element={<ShopsPage />} />
                                        <Route path="quests" element={<QuestsPage />} />
                                        <Route path="chronicles/*" element={<ChroniclesPage />} />
                                        <Route path="combat" element={<CombatPage />} />
                                        <Route
                                          path="combat/:encounterId"
                                          element={
                                            <CombatEncounterPage
                                              projection={TableProjectionButton}
                                              map={EncounterMap}
                                            />
                                          }
                                        />
                                        <Route
                                          path="combat/:encounterId/table"
                                          element={<CombatTablePage />}
                                        />
                                        <Route path="glossary" element={<GlossaryPage />} />
                                        <Route
                                          path="glossary/:entryId"
                                          element={<GlossaryPage />}
                                        />
                                        <Route path="tabletop" element={<TabletopPage />} />
                                        <Route
                                          path="tabletop/:sceneId"
                                          element={<TabletopScenePage />}
                                        />
                                        <Route path="*" element={<ModulePage />} />
                                      </Route>
                                    </Route>
                                  </Route>
                                </Route>
                              </Route>
                            </Route>
                          </Route>
                        </Route>
                      </Route>
                    </Route>
                  )}
                  {/* RYT-245: a table link or a typed code; signed out, the gate keeps the address. */}
                  {live && (
                    <>
                      <Route path="unirse" element={<JoinPage />} />
                      <Route path="unirse/:code" element={<JoinPage />} />
                    </>
                  )}
                  {/* RYT-233, RYT-237: AI connection consent and the guide to connect an AI app. */}
                  {live && (
                    <>
                      <Route path="oauth/consent" element={<ConsentPage />} />
                      <Route path="connect-ai" element={<ConnectGuidePage />} />
                    </>
                  )}
                  {/* RYT-093: the content library, for editor accounts (the database decides). */}
                  {live && (
                    <>
                      <Route path="admin" element={<AdminRoute />} />
                      <Route path="library" element={<LibraryPage />} />
                      <Route path="library/:packId" element={<LibraryPage />} />
                      <Route path="library/:packId/:kind" element={<LibraryPage />} />
                      <Route path="library/:packId/:kind/:entryId" element={<LibraryPage />} />
                    </>
                  )}
                  {/* The SRD glossary also works outside a campaign (demo and account home). */}
                  <Route element={<StandaloneGlossaryLayer />}>
                    <Route path="glossary" element={<GlossaryPage />} />
                    <Route path="glossary/:entryId" element={<GlossaryPage />} />
                  </Route>
                  <Route path="*" element={<ModulePage />} />
                </>
              )}
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
