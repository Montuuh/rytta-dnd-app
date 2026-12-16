import { useMemo } from 'react'
import {
  Coins,
  Gift,
  LayoutDashboard,
  Plus,
  TrendingUp,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import {
  dmPanelIcons,
  dmPanelLabels,
  dmPanels,
  dmPlaceHref,
  partyLevelHref,
  type DmPanel,
  type DmPlace,
} from '@/features/campaigns'
import { QuickSwitcher, type SwitcherEntry, type SwitcherGroup } from '@/shared/ui/quick-switcher'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'

/** The actions a DM repeats: the panel that runs each one and the `?do=` it consumes once. */
const actions = [
  { id: 'invite', label: 'members.invite', icon: UserPlus, place: 'members', run: 'invite' },
  { id: 'loot', label: 'loot.open', icon: Gift, place: 'items', run: 'loot' },
  { id: 'newCreature', label: 'bestiary.new', icon: Plus, place: 'bestiary', run: 'new' },
  { id: 'newItem', label: 'catalogue.create', icon: Plus, place: 'items', run: 'new' },
] as const satisfies readonly {
  id: string
  label: string
  icon: LucideIcon
  place: DmPanel
  run?: string
}[]

const places: readonly DmPlace[] = ['home', ...dmPanels]

/**
 * The DM's quick switcher: the home and the command centre's panels with the names and icons of
 * its navigation, then the actions. A panel's name typed and Enter opens that panel, never an
 * action that only mentions it.
 */
export function DmQuickSwitcher({
  campaignId,
  opened,
  onClose,
}: {
  campaignId: string
  opened: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const { groups, targets } = useMemo(() => {
    const targets = new Map<string, string>()
    const drawn = (Icon: LucideIcon) => <Icon size={20} aria-hidden="true" />
    const actionEntries: SwitcherEntry[] = actions.map(({ id, label, icon, place, run }) => {
      targets.set(`action-${id}`, dmPlaceHref(campaignId, place, run))
      return {
        id: `action-${id}`,
        label: t(label),
        keywords: t(`switcher.kw.${id}`),
        icon: drawn(icon),
      }
    })
    // RYT-210: the reward sheet opens over wherever the DM is, through the page's `?do=reward`.
    const asked = new URLSearchParams(search)
    asked.set('do', 'reward')
    targets.set('action-reward', `${pathname}?${asked.toString()}`)
    actionEntries.splice(2, 0, {
      id: 'action-reward',
      label: t('switcher.reward'),
      keywords: t('switcher.kw.reward'),
      icon: drawn(Coins),
    })
    // RYT-232: the party level sits at the top of the DM's Party view.
    targets.set('action-setLevel', partyLevelHref(campaignId, true))
    actionEntries.push({
      id: 'action-setLevel',
      label: t('switcher.setLevel'),
      keywords: t('switcher.kw.setLevel'),
      icon: drawn(TrendingUp),
    })
    const panelEntries = places.map((place) => {
      targets.set(`panel-${place}`, dmPlaceHref(campaignId, place))
      return {
        id: `panel-${place}`,
        label: t(place === 'home' ? 'dm.home' : dmPanelLabels[place]),
        keywords: t(`switcher.kw.${place}`),
        icon: drawn(place === 'home' ? LayoutDashboard : dmPanelIcons[place]),
      }
    })
    const groups: SwitcherGroup[] = [
      { id: 'panels', label: t('switcher.panels'), entries: panelEntries },
      { id: 'actions', label: t('switcher.actions'), entries: actionEntries },
    ]
    return { groups, targets }
  }, [t, campaignId, pathname, search])
  return (
    <QuickSwitcher
      opened={opened}
      onClose={onClose}
      groups={groups}
      title={t('switcher.title')}
      searchLabel={t('switcher.search')}
      placeholder={t('switcher.placeholder')}
      closeLabel={t('switcher.close')}
      emptyText={(query) => t('switcher.none', { query })}
      countText={(count) => t('switcher.found', { count })}
      onChoose={(entry) => {
        const to = targets.get(entry.id)
        onClose()
        // The dialog gives its history entry back first, so the navigation lands on the page's own.
        if (to) void afterOverlayEntriesSettle().then(() => navigate(to))
      }}
      onSettled={() => {
        // A same-page choice leaves nothing focused once the dialog is gone: land on the page.
        const active = document.activeElement
        if (!active || active === document.body) document.getElementById('main-content')?.focus()
      }}
    />
  )
}
