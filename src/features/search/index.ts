// RYT-257: one search for the whole table. The header and the router load this entry with the
// application, so it stays light: the search itself (documents, ranking, screens) is the lazy
// chunk behind SearchLayer.
export { SearchCatcher, SearchTrigger } from './ui/search-trigger'
export { SearchLayer } from './ui/search-layer'
export { openSearch } from './ui/open-search'
export { useSearchStore } from './ui/search-store'
export { forgetSearches } from './domain/recents'
export { viewPlayerAction } from './domain/view-player'
// RYT-268: a pinned thing says the same as the search does, and leads to the same place.
export { answerOf, ruleResult, type SearchAnswer } from './domain/answer'
export { creatureRoute, storeRoute } from './domain/routes'
export { useSearchText } from './ui/use-search-text'
