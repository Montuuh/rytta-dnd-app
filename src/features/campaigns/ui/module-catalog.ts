import {
  Backpack,
  BookMarked,
  BookOpen,
  Map as TableMap,
  ScrollText,
  Store,
  Swords,
  Users,
} from 'lucide-react'
import type { CampaignModuleKey } from '../domain/campaign'
import { PartyGlyph } from '@/shared/ui/glyphs/drawings/party'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { MapGlyph } from '@/shared/ui/glyphs/drawings/map'
import { BookGlyph } from '@/shared/ui/glyphs/drawings/book'

/** The one module catalogue for navigation, module pages and the DM module switches.
 * Only shipped modules are listed: planned ones (atlas, memories, stronghold, workshop)
 * stay out of the DM controls and navigation for launch, and their paths show "not found".
 * Add an entry here when its page ships. `icon` is the line drawing of the phone's bottom bar, which
 * keeps its look (RYT-270); every other place shows `glyph`. */
export const campaignModules = [
  {
    key: 'party',
    path: '/party',
    label: 'module.party',
    summary: 'summary.party',
    icon: Users,
    glyph: PartyGlyph,
    ticket: 'RYT-003',
    implemented: true,
  },
  {
    key: 'inventory',
    path: '/inventory',
    label: 'module.inventory',
    summary: 'summary.inventory',
    icon: Backpack,
    glyph: BackpackGlyph,
    ticket: 'RYT-004',
    implemented: true,
  },
  {
    key: 'shops',
    path: '/shops',
    label: 'module.shops',
    summary: 'summary.shops',
    icon: Store,
    glyph: ShopGlyph,
    ticket: 'RYT-005',
    implemented: true,
  },
  {
    key: 'quests',
    path: '/quests',
    label: 'module.quests',
    summary: 'summary.quests',
    icon: ScrollText,
    glyph: ScrollGlyph,
    ticket: 'RYT-006',
    implemented: true,
  },
  {
    key: 'chronicles',
    path: '/chronicles',
    label: 'module.chronicles',
    summary: 'summary.chronicles',
    icon: BookOpen,
    glyph: OpenBookGlyph,
    ticket: 'RYT-213',
    implemented: true,
  },
  {
    key: 'combat',
    path: '/combat',
    label: 'module.combat',
    summary: 'summary.combat',
    icon: Swords,
    glyph: CrossedSwordsGlyph,
    ticket: 'RYT-007',
    implemented: true,
  },
  {
    key: 'tabletop',
    path: '/tabletop',
    label: 'module.tabletop',
    summary: 'summary.tabletop',
    icon: TableMap,
    glyph: MapGlyph,
    ticket: 'RYT-055',
    implemented: true,
  },
  {
    key: 'glossary',
    path: '/glossary',
    label: 'module.glossary',
    summary: 'summary.glossary',
    icon: BookMarked,
    glyph: BookGlyph,
    ticket: 'RYT-008',
    implemented: true,
  },
] as const satisfies readonly {
  key: CampaignModuleKey
  path: `/${CampaignModuleKey}`
  label: string
  summary: string
  icon: unknown
  glyph: unknown
  ticket: string
  implemented: boolean
}[]

/** RYT-246: the switches of Settings grouped by the moment a table uses them. `label` is the
 * `start.group.*` text; every shipped module is in exactly one group. */
export const moduleGroups = [
  { key: 'table', label: 'start.group.table', modules: ['party', 'combat', 'tabletop'] },
  {
    key: 'between',
    label: 'start.group.between',
    modules: ['inventory', 'shops', 'quests', 'chronicles'],
  },
  { key: 'reference', label: 'start.group.reference', modules: ['glossary'] },
] as const satisfies readonly {
  key: string
  label: string
  modules: readonly CampaignModuleKey[]
}[]

export const implementedModuleKeys = new Set<string>(
  campaignModules.filter((module) => module.implemented).map((module) => module.key),
)
