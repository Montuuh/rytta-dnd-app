import { useState } from 'react'
import { ActionIcon, Menu } from '@mantine/core'
import { ChevronRight, Feather, ImagePlus, Plus, Spline, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { Drawer } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { usePhone } from '@/shared/ui/use-viewport'
import { placePath, writeEpisodePath } from '../domain/episode-route'
import type { Place } from '../domain/shelf'
import { useSummaryWrites } from '../summary-api'

/**
 * H3 A: "+" on the cover. The episode opens its editor; the others open their place, which stays
 * for the whole table from then on. The place opens at once: if recording it fails, only the
 * record is missing.
 */
export function AddToChronicle({ episode }: { episode: number }) {
  const { t } = useTranslation()
  const phone = usePhone()
  const campaign = useCampaign()
  const navigate = useNavigate()
  const { place } = useSummaryWrites()
  const [opened, setOpened] = useState(false)
  const escape = useMenuEscape()
  const open = (where: Place) => () => {
    place.mutate(where)
    void navigate(placePath(campaign.id, where, true))
  }
  const rows = [
    {
      icon: Feather,
      label: t('cover.add.episode', { number: episode }),
      where: 'cover',
      go: () => void navigate(writeEpisodePath(campaign.id, { episode })),
    },
    { icon: UserPlus, label: t('cover.add.person'), where: 'cast', go: open('cast') },
    { icon: ImagePlus, label: t('cover.add.photo'), where: 'album', go: open('album') },
    { icon: Spline, label: t('cover.add.thread'), where: 'threads', go: open('threads') },
  ] as const
  if (!phone)
    return (
      <Menu position="bottom-end" withinPortal {...escape.menu}>
        <Menu.Target>
          <ActionIcon
            variant="default"
            size={44}
            className="cov-add"
            aria-label={t('cover.add')}
            {...escape.target}
          >
            <Plus size={22} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t('cover.add')}</Menu.Label>
          {rows.map(({ icon: Icon, label, where, go }) => (
            <Menu.Item
              key={where}
              className="cov-add-item"
              leftSection={<Icon size={18} aria-hidden="true" />}
              onClick={go}
            >
              {label}
              <small>{t(`chronicles.place.${where}`)}</small>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    )
  return (
    <>
      <ActionIcon
        variant="default"
        size={44}
        className="cov-add"
        aria-label={t('cover.add')}
        aria-haspopup="dialog"
        onClick={() => setOpened(true)}
      >
        <Plus size={22} aria-hidden="true" />
      </ActionIcon>
      <Drawer
        opened={opened}
        onClose={() => setOpened(false)}
        position="bottom"
        size="auto"
        title={t('cover.add')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        classNames={{ content: 'chr-sheet', title: 'chr-sheet-title' }}
      >
        <ul className="cov-add-list">
          {rows.map(({ icon: Icon, label, where, go }) => (
            <li key={where}>
              <button type="button" className="cov-add-row" onClick={go}>
                <Icon size={20} aria-hidden="true" />
                <span>
                  {label}
                  <small>{t(`chronicles.place.${where}`)}</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </Drawer>
    </>
  )
}
