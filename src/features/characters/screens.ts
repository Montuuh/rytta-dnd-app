import { lazyPart } from '@/shared/lib/failed-parts'

/** RYT-288: each screen is a file of its own, fetched when it is shown. The index offers these. */
export const CharacterParty = lazyPart(() =>
  import('./ui/party').then((module) => ({ default: module.CharacterParty })),
)
export const CharacterRosterPage = lazyPart(() =>
  import('./ui/roster').then((module) => ({ default: module.CharacterRosterPage })),
)
/** RYT-292: what wearing something of the stash would change. */
export const WearPreview = lazyPart(() =>
  import('./ui/equipment/wear-preview').then((module) => ({ default: module.WearPreview })),
)
export const CharacterSheetPage = lazyPart(() =>
  import('./ui/sheet/character-sheet').then((module) => ({ default: module.CharacterSheetPage })),
)
export const CharacterCreationPage = lazyPart(() =>
  import('./ui/creation/character-creation').then((module) => ({
    default: module.CharacterCreationPage,
  })),
)
