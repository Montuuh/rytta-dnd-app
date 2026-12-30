import {
  CalendarDays,
  Eye,
  LayoutDashboard,
  NotebookTabs,
  Plus,
  SmartphoneNfc,
  TrendingUp,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import {
  campaignModules,
  dmPanelIcons,
  dmPanelLabels,
  dmPanels,
  dmPlaceHref,
  partyLevelHref,
  type DmPanel,
  type DmPlace,
} from '@/features/campaigns'
import type { SearchEntryOf, SearchRole } from './types'
import { viewPlayerAction } from './view-player'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'

/** The actions a DM repeats: the panel that runs each one and the `?do=` it consumes once. */
const actions = [
  { id: 'invite', label: 'members.invite', icon: UserPlus, place: 'members', run: 'invite' },
  { id: 'newCreature', label: 'bestiary.new', icon: Plus, place: 'bestiary', run: 'new' },
  { id: 'newItem', label: 'catalogue.create', icon: Plus, place: 'items', run: 'new' },
] as const satisfies readonly {
  id: string
  label: string
  icon: LucideIcon
  place: DmPanel
  run: string
}[]

const places: readonly DmPlace[] = ['home', ...dmPanels]
type ModuleEntry = (typeof campaignModules)[number]
type ActionId =
  (typeof actions)[number]['id'] | 'loot' | 'reward' | 'show' | 'setLevel' | 'viewPlayer'

/** The names of the places and actions, and the words that find them without being shown. */
export type GoKey =
  | 'dm.home'
  | (typeof dmPanelLabels)[DmPanel]
  | (typeof actions)[number]['label']
  | 'loot.open'
  | 'switcher.reward'
  | 'showing.show'
  | 'switcher.setLevel'
  | 'cheat.open'
  | 'cheat.kw.open'
  | 'start.preview'
  | 'next.title'
  | 'stash.title'
  | 'search.kw.stash'
  | 'switcher.kw.nextSession'
  | `switcher.kw.${DmPlace | ActionId}`
  | ModuleEntry['label']
  | `search.kw.${ModuleEntry['key']}`

export type GoInput = {
  role: SearchRole
  campaignId: string
  /** The modules open to Players. */
  modules: readonly string[]
  /** Where the reader is: a reward, what is shown and the Player view open on that screen. */
  pathname: string
  search: string
  /** The reader has the DM's cheat sheet at hand. */
  cheatSheet?: boolean
  t: (key: GoKey) => string
}

/**
 * "Ir a": the screens the reader has open and, for the DM, the command centre's panels and actions.
 */
export function goDocs(input: GoInput): SearchEntryOf<'go'>[] {
  const { campaignId, t } = input
  const doc = (
    id: string,
    label: GoKey,
    words: GoKey,
    source: Omit<SearchEntryOf<'go'>['source'], 'kind'>,
  ): SearchEntryOf<'go'> => ({
    id,
    kind: 'go',
    name: t(label),
    also: [],
    words: t(words),
    text: '',
    source: { kind: 'go', ...source },
  })

  const screens = campaignModules
    .filter(
      ({ key, implemented }) => implemented && (input.role === 'dm' || input.modules.includes(key)),
    )
    .map(({ key, path, label, glyph }) =>
      doc(`screen-${key}`, label, `search.kw.${key}`, {
        to: `/campaign/${campaignId}${path}`,
        icon: glyph,
        place: 'screen',
      }),
    )
  // RYT-263: where the DM sets the date and where a Player answers, whose card is in Grupo.
  const nextSession = (path: string) =>
    doc('screen-next-session', 'next.title', 'switcher.kw.nextSession', {
      to: `/campaign/${campaignId}${path}`,
      icon: CalendarDays,
      place: 'screen',
    })
  // RYT-265: the stash is a view of Inventario, and people look for it by its own name.
  const inventory = screens.findIndex(({ id }) => id === 'screen-inventory')
  if (inventory >= 0)
    screens.splice(
      inventory + 1,
      0,
      doc('screen-stash', 'stash.title', 'search.kw.stash', {
        to: `/campaign/${campaignId}/inventory?view=stash`,
        icon: SackGlyph,
        place: 'screen',
      }),
    )
  if (input.role === 'player')
    return input.modules.includes('party') ? [...screens, nextSession('/party')] : screens

  const panels = places.map((place) =>
    doc(
      `panel-${place}`,
      place === 'home' ? 'dm.home' : dmPanelLabels[place],
      `switcher.kw.${place}`,
      {
        to: dmPlaceHref(campaignId, place),
        icon: place === 'home' ? LayoutDashboard : dmPanelIcons[place],
        place: 'panel',
      },
    ),
  )
  const [invite, ...creations] = actions.map(({ id, label, icon, place, run }) =>
    doc(`action-${id}`, label, `switcher.kw.${id}`, {
      to: dmPlaceHref(campaignId, place, run),
      icon,
      place: 'action',
    }),
  )
  const here = (run: string) => {
    const asked = new URLSearchParams(input.search)
    asked.set('do', run)
    return `${input.pathname}?${asked.toString()}`
  }
  // RYT-273: the cart opens over whatever screen the DM is on.
  const loot = doc('action-loot', 'loot.open', 'switcher.kw.loot', {
    to: here('loot'),
    icon: GiftGlyph,
    place: 'action',
  })
  const reward = doc('action-reward', 'switcher.reward', 'switcher.kw.reward', {
    to: here('reward'),
    icon: CoinsGlyph,
    place: 'action',
  })
  // RYT-266: something new to show, over whatever screen the DM is on. Found by its words: one more
  // action before anything is typed would leave the last behind the keyboard, and Inicio has its tile.
  const show = doc('action-show', 'showing.show', 'switcher.kw.show', {
    to: here('show'),
    icon: SmartphoneNfc,
    place: 'action',
    typed: true,
  })
  const setLevel = doc('action-setLevel', 'switcher.setLevel', 'switcher.kw.setLevel', {
    to: partyLevelHref(campaignId, true),
    icon: TrendingUp,
    place: 'action',
  })
  const viewPlayer = doc('action-viewPlayer', 'start.preview', 'switcher.kw.viewPlayer', {
    to: here(viewPlayerAction),
    icon: Eye,
    place: 'action',
    typed: true,
  })
  // RYT-268: like "Mostrar", only by its words.
  const cheatSheet = doc('action-cheatSheet', 'cheat.open', 'cheat.kw.open', {
    to: null,
    icon: NotebookTabs,
    place: 'action',
    typed: true,
  })
  return [
    ...[...panels, invite!, loot, reward, show, ...creations, setLevel, viewPlayer],
    ...(input.cheatSheet ? [cheatSheet] : []),
    ...[...screens, nextSession('/next-session')],
  ]
}
