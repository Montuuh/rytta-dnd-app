// RYT-254: what reached a Player at the table (bell, tray, notice, loot card, dots, hub).
export {
  newsListKey,
  newsListQuery,
  newsScope,
  newsSummaryKey,
  newsSummaryQuery,
  useMarkCardShown,
  useMarkModuleSeen,
  useMarkNewsSeen,
  useMarkOnLeave,
  useModuleSeenOnVisit,
  useNewsDots,
  useNewsList,
  useNewsSignals,
  useNewsSummaries,
  useNewsSummary,
} from './api'
export {
  emptySummary,
  newsChannelKey,
  NewsError,
  newsKinds,
  newsModules,
  newsPageSize,
} from './domain/news'
export type {
  NewsItem,
  NewsKind,
  NewsModule,
  NewsPage,
  NewsReason,
  NewsRow,
  NewsRowOf,
  NewsSummary,
} from './domain/news'
export { flattenPages, groupNews, localDay, shownUntil } from './domain/group'
export type { NewsGroup } from './domain/group'
export {
  dismissNotice,
  foldArrivals,
  initialNotice,
  kindsWithOwnToast,
  newsNoticeId,
} from './domain/fold'
export type { Notice, NoticeState } from './domain/fold'
export { newsRoute } from './domain/route'
export {
  bellCount,
  bellLabel,
  groupHeading,
  hubCount,
  newsLines,
  newsWhen,
  signedGold,
} from './domain/text'
export type { NewsKey, NewsLines, NewsText, NewsTextOptions } from './domain/text'
export { lootCardWanted, pickLootCard } from './domain/card'
export type { LootCard, LootCardContext } from './domain/card'
export { moduleOfPath, newsServedOn } from './domain/route'
export { noticeLines, rowTime, trayEnd } from './domain/text'
// Screens: the bell goes in the campaign header, the hub mark under a campaign's name; the layer
// is mounted in the campaign route stack.
export { NewsBell } from './ui/news-bell'
export { HubNewsMark } from './ui/hub-mark'
export { NewsLayer } from './ui/news-layer'
export { newsTray, useNewsTray } from './ui/tray-store'
