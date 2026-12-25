import type { RefObject } from 'react'
import { ActionIcon, Menu } from '@mantine/core'
import { Ellipsis, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'

/**
 * RYT-262 (B4): the sheet header's "⋯". The full wizard is a link, so the page's unsaved-changes
 * guard stops it like any other. The guard keeps the click from the menu too: the page closes it.
 */
export function SheetMenu({
  name,
  opened,
  onChange,
  trigger,
  wizardPath,
  onPersonalise,
}: {
  name: string
  opened: boolean
  onChange: (opened: boolean) => void
  trigger: RefObject<HTMLButtonElement | null>
  wizardPath: string
  /** Left out while editing: there its changes would join the draft instead of being saved. */
  onPersonalise?: () => void
}) {
  const { t } = useTranslation()
  return (
    <Menu
      position="bottom-end"
      withinPortal
      withInitialFocusPlaceholder={false}
      opened={opened}
      onChange={onChange}
    >
      <Menu.Target>
        <ActionIcon
          ref={trigger}
          size={44}
          className="sheet-tool"
          aria-label={t('characters.moreFor', { name })}
          title={t('common.moreActions')}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          component={Link}
          to={wizardPath}
          leftSection={<WandGlyph size={20} aria-hidden="true" />}
        >
          {t('panel.fullWizard')}
        </Menu.Item>
        {onPersonalise && (
          <Menu.Item
            leftSection={<SlidersHorizontal size={18} aria-hidden="true" />}
            onClick={() => {
              // The drawer gives focus back to what had it: the item is gone by then.
              trigger.current?.focus()
              onPersonalise()
            }}
          >
            {t('panel.personalise')}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}
