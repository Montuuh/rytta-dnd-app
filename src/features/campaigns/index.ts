export {
  auditEventsQuery,
  campaignsQuery,
  invitationsQuery,
  membersQuery,
  sentInvitationsQuery,
  useCampaignAction,
  useSetDiceSettings,
  useSetPartyLevel,
} from './api'
export { CampaignAccessError } from './domain/errors'
export type { AuditEvent, Campaign, CampaignModuleKey, CampaignRepository } from './domain/campaign'
export { campaignModuleKeys, leaveBlock, MembershipError } from './domain/campaign'
// RYT-130 party level and level-up, RYT-133 dice settings and roll log.
export {
  applyLevelUp,
  createCampaignSettingsRepository,
  listRolls,
  logRoll,
  setDiceSettings,
  setPartyLevel,
} from './data/settings-repository'
export type { CampaignSettingsRepository, ListRollsOptions } from './data/settings-repository'
export {
  CampaignSettingsError,
  campaignRollSchema,
  campaignSettingsReason,
  campaignSettingsSchema,
  diceModes,
  isBelowPartyLevel,
  rollExpressionPattern,
  rollKinds,
  rollSources,
  rollVisibilities,
} from './domain/settings'
export type {
  CampaignRoll,
  CampaignSettings,
  CampaignSettingsReason,
  DiceMode,
  DiceSettings,
  LevelUpInput,
  LogRollInput,
  RollKind,
  RollSource,
  RollVisibility,
} from './domain/settings'
export { partyBelow, partySuggested } from './domain/party-level'
export { PartyLevelControl } from './ui/party-level'
export { CampaignHub, type CampaignMark } from './ui/hub'
export { LeaveCampaignDialog, LeaveCampaignItem } from './ui/leave'
export { CampaignBoundary } from './ui/campaign-boundary'
export { CampaignScope } from './ui/campaign-scope'
export { keepsStaleData, showsData } from './ui/load-cause'
export { StaleLine, type LoadedQuery } from './ui/stale-line'
export { useCampaign, useIsRealDm } from './campaign-context'
export { CampaignMembers } from './ui/members'
// RYT-179: the command centre frame, its panels and the home's first-session steps.
export { DmCenterShell } from './ui/dm-shell'
export { dmPanelIcons, dmPanelLabels } from './ui/dm-panel-meta'
export { DmPanelTitle } from './ui/dm-panel-title'
export {
  dmPanels,
  dmPlaceHref,
  partyLevelHref,
  type DmPanel,
  type DmPlace,
} from './domain/dm-panels'
export { firstSessionSteps, type FirstSessionSteps } from './domain/first-session'
export { SoloRehearsal } from './ui/first-session'
export { implementedModuleKeys } from './ui/module-catalog'
export { CampaignViewContext, useCampaignView } from './view-context'
export { QueryFeedback } from './ui/feedback'
export { AuditTimeline } from './ui/audit-timeline'
export { campaignModules } from './ui/module-catalog'
export { useCampaignShell } from './ui/use-campaign-shell'
export {
  forgetCampaignShells,
  readCampaignShell,
  rememberCampaignShell,
} from './domain/campaign-shell'
// RYT-245: joining a table by link, QR or code.
export {
  joinCodeQuery,
  joinPreviewQuery,
  joinRequestsQuery,
  myJoinRequestsQuery,
  useJoinAction,
  useJoinSignals,
} from './join-api'
export type { JoinAction, JoinActionResult } from './join-api'
export {
  formatJoinCode,
  isJoinCode,
  JOIN_ALPHABET,
  JOIN_CODE_LENGTH,
  normalizeJoinCode,
} from './domain/join-code'
export { joinLink, joinRoute } from './domain/join-link'
export { JoinPage } from './ui/join/join-page'
export { InviteTablePage } from './ui/invite/lazy'
export { useOpenJoinRequests } from './ui/invite/use-join-requests'
export {
  joinChannelKey,
  JoinError,
  joinReason,
  joinRequestState,
  joinRequestStatuses,
  joinStatuses,
} from './domain/join-status'
export type {
  CampaignJoinRequest,
  JoinCode,
  JoinDecision,
  JoinPreview,
  JoinReason,
  JoinRequestResult,
  JoinRequestStatus,
  JoinScope,
  JoinStatus,
  MyJoinRequest,
} from './domain/join-status'
// RYT-246: a new campaign is ready to play (presets, start record, "Prepara tu mesa").
export {
  basicItemsCountQuery,
  campaignStartQuery,
  useCampaignStartChange,
  useUndoStarterItems,
} from './api'
export { campaignCovers } from './domain/campaign'
export { campaignPainting } from './ui/campaign-painting'
export type { CampaignCover, ChosenContent, CreateCampaignInput } from './domain/campaign'
export {
  CampaignStartError,
  campaignStartSchema,
  chosenKey,
  startChanges,
} from './domain/campaign-start'
export type { CampaignStart, StartChange, StarterUndo, StartReason } from './domain/campaign-start'
export {
  modulePresets,
  presetModules,
  presetOf,
  shippedModuleCount,
  shippedModuleKeys,
} from './domain/module-presets'
export type { ModulePreset, ShippedModuleKey } from './domain/module-presets'
export {
  showsTablePrep,
  tablePrepKeys,
  tablePrepLines,
  tablePrepProgress,
} from './domain/table-prep'
export type { TablePrepInput, TablePrepKey, TablePrepLine } from './domain/table-prep'
export { moduleGroups } from './ui/module-catalog'
export { TablePrepCard } from './ui/table-prep'
// RYT-255: the DM command centre: what is going on now and what waits for the DM.
export { dmHomeQuery } from './api'
export { dmNow } from './domain/dm-now'
export type {
  DmNowCombatant,
  DmNowEncounter,
  DmNowFilled,
  DmNowInput,
  DmNowJoin,
  DmNowLine,
  DmNowMain,
  DmNowRest,
  DmNowSession,
  DmNowStart,
  DmNowThread,
  DmNowTurn,
  DmNowView,
} from './domain/dm-now'
export {
  createHeldCommits,
  dmHomeSchema,
  heldCommitMs,
  heldReducer,
  newlySending,
  nextDue,
  waitingKinds,
  waitingRows,
} from './domain/dm-home'
export type {
  DmHome,
  DmHomeOrder,
  DmHomePrep,
  HeldAction,
  HeldDecision,
  HeldEntry,
  HeldFailure,
  HeldState,
  WaitingInput,
  WaitingKind,
  WaitingRest,
  WaitingRow,
} from './domain/dm-home'
export { NowCard, type Elapsed, type FirstSession } from './ui/dm-home/now-card'
export { WaitingRowView } from './ui/dm-home/waiting-list'
export {
  drawnRows,
  waitingCopy,
  type SettleHandlers,
  type WaitingHrefs,
} from './ui/dm-home/waiting-copy'
export { useArrivals, useSettleFocus } from './ui/dm-home/waiting-hooks'
export { useHeldCommits } from './ui/dm-home/use-held-commits'
export { HomeShortcuts } from './ui/dm-home/home-blocks'
export { CampaignSettingsBlock, type SettingRow } from './ui/dm-home/campaign-settings'
