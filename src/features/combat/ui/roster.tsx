import { ActionIcon, Button, Menu, Stack, Text, VisuallyHidden } from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { PlateNumber } from '@/shared/ui/plate-number'
import { Ellipsis, Eraser, Play, UserMinus, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { joinPlacement, type Combatant } from '../domain/combat'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'

/**
 * RYT-041 roster changes. A row's ⋯ menu (also opened by a long press or a right click on the row)
 * holds the DM's per-combatant actions; removal always goes through a confirmation that says what
 * happens to the turn.
 */
export function RowActions({
  combatant,
  opened,
  onChange,
  onJump,
  onInitiative,
  onClearRoll,
  onRerollInitiative,
  onRemove,
}: {
  combatant: Combatant
  opened: boolean
  onChange: (opened: boolean) => void
  /** Present when the turn can be handed to this combatant. */
  onJump?: () => void
  onInitiative: () => void
  /** RYT-137: present while the server holds this character's initiative roll. */
  onClearRoll?: () => void
  onRerollInitiative?: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  return (
    <Menu opened={opened} onChange={onChange} position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          data-return-focus={`row-menu-${combatant.id}`}
          variant="subtle"
          size={44}
          className="combat-row-menu"
          aria-label={t('combat.row.menu', { name: combatant.name })}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="combat-menu">
        {onJump && (
          <Menu.Item leftSection={<Play size={16} aria-hidden="true" />} onClick={onJump}>
            {t('combat.turn.jump', { name: combatant.name })}
          </Menu.Item>
        )}
        <Menu.Item leftSection={<DiceGlyph size={18} aria-hidden="true" />} onClick={onInitiative}>
          {t('combat.row.initiative')}
        </Menu.Item>
        {onClearRoll && (
          <Menu.Item leftSection={<Eraser size={16} aria-hidden="true" />} onClick={onClearRoll}>
            {t('combat.row.clearRoll')}
          </Menu.Item>
        )}
        {onRerollInitiative && (
          <Menu.Item
            leftSection={<DiceGlyph size={18} aria-hidden="true" />}
            onClick={onRerollInitiative}
          >
            {t('combat.row.rerollInitiative')}
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item
          className="combat-menu-danger"
          leftSection={<UserMinus size={16} aria-hidden="true" />}
          onClick={onRemove}
        >
          {t('combat.row.remove')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

/** Confirms a removal and states its consequence for the turn and the character. */
export function RemoveCombatantDialog({
  combatant,
  next,
  pending,
  close,
  confirm,
}: {
  combatant: Combatant
  /** Who takes the turn when the active combatant leaves. */
  next: Combatant | null
  pending: boolean
  close: () => void
  confirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal
      opened
      onClose={close}
      title={t('combat.remove.title', { name: combatant.name })}
      closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
    >
      <Stack gap="xs">
        {combatant.is_active && (
          <Text fw={700}>
            {next ? t('combat.remove.active', { next: next.name }) : t('combat.remove.activeAlone')}
          </Text>
        )}
        <Text>
          {t(combatant.kind === 'character' ? 'combat.remove.character' : 'combat.remove.npc')}
        </Text>
      </Stack>
      <div className="combat-dialog-actions">
        <Button variant="subtle" onClick={close}>
          {t('action.cancel')}
        </Button>
        <Button
          color="red"
          variant="light"
          loading={pending}
          leftSection={<UserMinus size={16} aria-hidden="true" />}
          onClick={confirm}
        >
          {t('combat.row.remove')}
        </Button>
      </div>
    </Modal>
  )
}

/** Where a character joining mid-combat lands: its neighbours in the order and when it acts. */
export function JoinPreview({
  combatants,
  name,
  total,
  round,
}: {
  combatants: readonly Combatant[]
  name: string
  total: number | null
  round: number
}) {
  const { t } = useTranslation()
  if (total === null) return null
  const place = joinPlacement(combatants, total)
  const plate = (value: number | null) => (
    <PlateNumber
      className="combat-join-init"
      size="small"
      value={value}
      word={t('combat.initiative.label')}
    />
  )
  const neighbour = (combatant: Combatant | null) =>
    combatant && (
      <li className="rows-line">
        {plate(combatant.initiative ?? null)}
        <span className="combat-join-name">{combatant.name}</span>
      </li>
    )
  return (
    <div className="combat-join">
      <ol className="rows" aria-label={t('combat.join.preview')}>
        {neighbour(place.before)}
        <li className="rows-line" data-current>
          {plate(total)}
          <span className="combat-join-name">
            <UserPlus size={16} aria-hidden="true" /> {name}
            <VisuallyHidden>, {t('combat.join.here')}</VisuallyHidden>
          </span>
        </li>
        {neighbour(place.after)}
      </ol>
      <Text size="sm" fw={600} aria-live="polite">
        {place.thisRound && place.before
          ? t('combat.join.thisRound', { name: place.before.name })
          : t('combat.join.nextRound', { round: round + 1 })}
      </Text>
    </div>
  )
}
