import { lazyPart } from '@/shared/lib/failed-parts'

export { questsQuery, useQuestsUnseen, useSaveQuest } from './api'
export { emptyDraft as emptyQuestDraft, questLimits, type QuestDraft } from './domain/quest'
// RYT-257: the campaign search reads the journal as its page does.
export { playerView } from './domain/quest'
export type { Quest, QuestList, QuestStatus } from './domain/quest'
// The journal loads when a campaign's quests are opened.
export const QuestsPage = lazyPart(() =>
  import('./ui/quests-page').then((module) => ({ default: module.QuestsPage })),
)
