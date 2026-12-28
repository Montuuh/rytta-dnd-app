import { useEffect, useRef, useState } from 'react'
import {
  ActionIcon,
  Button,
  Chip,
  Group,
  Menu,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Title,
  VisuallyHidden,
} from '@mantine/core'
import { withMinus } from '@/shared/lib/signed'
import { Modal } from '@/shared/ui/overlays'
import {
  Check,
  Ellipsis,
  Eraser,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  UserMinus,
  Trash2,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import {
  combatConditions,
  isLive,
  type CombatCondition,
  type Combatant,
  type Effect,
  type EncounterStatus,
  type HpMode,
} from '../domain/combat'
import { AmountDialog } from './amount-dialog'
import { appliedText } from './applied-text'
import { CreaturePortrait } from './creature-art'
import { CreatureChanges } from './creature-changes'
import { CreatureConsole } from './creature-console'
import { useCreatureCatalog } from './creatures'
import { sideLabel, useReturnFocus, useRunner, type Run } from './helpers'
import { HpMeter, Pips, RunnerError, StateBadge } from './parts'
import { CombatantToken } from './token'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { CrownGlyph } from '@/shared/ui/glyphs/drawings/crown'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'
import { HeartGlyph } from '@/shared/ui/glyphs/drawings/heart'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'
import { tabRow } from '@/shared/ui/tab-row'

type Props = {
  encounterId: string
  status: EncounterStatus
  combatant: Combatant
  combatants: Combatant[]
  effects: Effect[]
  dm: boolean
  activeId: string | null
  run: Run
  pending: boolean
  /** DM console: target the currently displayed combatant without coupling the dialog to selection. */
  onAmount?: (mode: HpMode) => void
  /** Opens the initiative dialog (DM for anyone, a Player for its own character). */
  onInitiative?: () => void
  /** DM: asks to remove this combatant from the encounter (the caller confirms). */
  onRemove?: () => void
  /** RYT-137 (DM): present while the server holds this character's initiative roll. */
  onClearRoll?: () => void
  onRerollInitiative?: () => void
}

/** Everything about one combatant. Writes appear only when the viewer can act on it. */
export function CombatantDetail(props: Props) {
  const { combatant, dm, status } = props
  const { t } = useTranslation()
  const [hpMode, setHpMode] = useState<HpMode | null>(null)
  const [applied, setApplied] = useState('')
  const openAmount = props.onAmount ?? setHpMode
  const live = isLive(status)
  const canAct = combatant.can_act && live && combatant.kind !== 'lair'
  const dying = combatant.kind === 'character' && combatant.hp?.current === 0 && !combatant.defeated
  return (
    <Stack gap="md" className="combat-detail">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div className="combat-detail-head">
          {dm && combatant.kind === 'npc' ? (
            <CreaturePortrait combatant={combatant} />
          ) : (
            <CombatantToken combatant={combatant} size={72} showActive={false} described viewable />
          )}
          <div>
            <Title order={3} className="combat-detail-name" tabIndex={-1}>
              {combatant.name}
            </Title>
            {/* Each "label value" pair stays on one line (RYT-043 F4). */}
            <Text size="sm" c="dimmed" className="combat-meta">
              <span>{sideLabel(t, combatant)}</span>
              {combatant.initiative !== undefined && (
                <span>
                  {t('combat.initiative.label')} {withMinus(combatant.initiative)}
                </span>
              )}
              {combatant.armor_class !== undefined && (
                <span>{t('combat.ac', { value: combatant.armor_class })}</span>
              )}
            </Text>
          </div>
        </div>
        <Group gap="xs" wrap="nowrap">
          <StateBadge combatant={combatant} notches={false} />
          {props.onInitiative && (combatant.can_act || dm) && (
            <Button
              size="sm"
              variant="default"
              className="tabular"
              leftSection={<DiceGlyph size={18} aria-hidden="true" />}
              onClick={props.onInitiative}
              aria-label={[
                t('combat.initiative.edit', { name: combatant.name }),
                ...(combatant.initiative === undefined ? [] : [withMinus(combatant.initiative)]),
              ].join(': ')}
            >
              {withMinus(combatant.initiative ?? t('combat.initiative.short'))}
            </Button>
          )}
        </Group>
      </Group>

      {combatant.kind !== 'lair' && (
        <section aria-label={t('combat.hp.label')}>
          <HpMeter combatant={combatant} />
          <VisuallyHidden aria-live="polite">{applied}</VisuallyHidden>
          {canAct && (
            <div ref={tabRow} className="key-strip combat-keys" data-grow>
              <Button
                variant="default"
                leftSection={<CrossedSwordsGlyph size={18} className="combat-glyph-damage" />}
                onClick={() => openAmount('damage')}
              >
                {t('sheet.damage')}
              </Button>
              <Button
                variant="default"
                leftSection={<HeartGlyph size={18} className="combat-glyph-heal" />}
                onClick={() => openAmount('heal')}
              >
                {t('sheet.heal')}
              </Button>
              <Button variant="default" onClick={() => openAmount('temp')}>
                {t('sheet.setTemp')}
              </Button>
            </div>
          )}
        </section>
      )}

      {combatant.kind === 'character' && combatant.death_saves && (dying || combatant.defeated) && (
        <DeathSaves {...props} canAct={canAct && dying} />
      )}

      {combatant.kind !== 'lair' && combatant.conditions !== undefined && (
        <Conditions {...props} canAct={canAct} />
      )}

      {combatant.kind !== 'lair' && (combatant.conditions !== undefined || canAct) && (
        <Concentration {...props} canAct={canAct} />
      )}

      {combatant.kind !== 'lair' && <Effects {...props} canAct={canAct} />}

      {!canAct && !dm && combatant.kind === 'character' && !combatant.is_own && (
        <Text size="sm" c="dimmed">
          {t('combat.detail.readOnly', { name: combatant.name })}
        </Text>
      )}

      {dm && combatant.kind === 'npc' && (
        <CreatureConsole
          combatant={combatant}
          run={props.run}
          pending={props.pending}
          // Trackers can be prepared before the fight; a finished one is read-only.
          live={status !== 'ended'}
        />
      )}

      {dm && <DmControls {...props} />}

      {/* The end of the fight closes an open damage dialog (RYT-042 R2-2). */}
      {hpMode && live && (
        <AmountDialog
          targets={[combatant]}
          initialMode={hpMode}
          pending={props.pending}
          close={() => setHpMode(null)}
          apply={async (mode, hits) => {
            if (await props.run({ kind: 'hp', encounterId: props.encounterId, mode, hits })) {
              const said = appliedText(t, mode, hits, [combatant])
              setApplied('')
              window.setTimeout(() => setApplied(said), 60)
              setHpMode(null)
            }
          }}
        />
      )}
    </Stack>
  )
}

function DeathSaves({ combatant, run, pending, canAct }: Props & { canAct: boolean }) {
  const { t } = useTranslation()
  const saves = combatant.death_saves!
  return (
    <section className="combat-part">
      <Title order={4} className="combat-part-title">
        {t('combat.death.title')}
      </Title>
      <Group gap="lg" my="xs">
        <Stack gap={2}>
          <Pips
            filled={saves.successes}
            total={3}
            label={t('combat.death.successes', { count: saves.successes })}
          />
          <Text size="xs">{t('combat.death.successes', { count: saves.successes })}</Text>
        </Stack>
        <Stack gap={2}>
          <span className="combat-pips-fail">
            <Pips
              filled={saves.failures}
              total={3}
              label={t('combat.death.failures', { count: saves.failures })}
            />
          </span>
          <Text size="xs">{t('combat.death.failures', { count: saves.failures })}</Text>
        </Stack>
      </Group>
      {canAct && (
        <>
          <div className="combat-grid-2">
            {(['success', 'failure', 'nat20', 'nat1'] as const).map((outcome) => (
              <Button
                key={outcome}
                variant="default"
                leftSection={
                  outcome === 'success' || outcome === 'nat20' ? (
                    <Check size={18} className="combat-glyph-heal" aria-hidden="true" />
                  ) : (
                    <X size={18} className="combat-glyph-damage" aria-hidden="true" />
                  )
                }
                disabled={pending}
                onClick={() => void run({ kind: 'deathSave', combatantId: combatant.id, outcome })}
              >
                {t(`combat.death.${outcome}`)}
              </Button>
            ))}
          </div>
          <Text size="xs" c="dimmed" mt="xs">
            {t('combat.death.hint')}
          </Text>
        </>
      )}
    </section>
  )
}

function Conditions({ combatant, run, pending, canAct }: Props & { canAct: boolean }) {
  const { t } = useTranslation()
  const active = combatant.conditions ?? []
  // The full SRD picker is long on phones: show active conditions, expand to edit.
  const [editing, setEditing] = useState(false)
  const titleId = `conditions-${combatant.id}`
  return (
    <section className="combat-part" aria-labelledby={titleId}>
      <Group justify="space-between">
        <Title order={4} className="combat-part-title" id={titleId}>
          <GlossaryTerm id="rule.condition">{t('combat.conditions')}</GlossaryTerm>
        </Title>
        {canAct && (
          <Button
            size="sm"
            variant="subtle"
            aria-expanded={editing}
            aria-controls={`${titleId}-picker`}
            onClick={() => setEditing(!editing)}
          >
            {t(editing ? 'combat.conditionsDone' : 'combat.conditionsEdit')}
          </Button>
        )}
      </Group>
      {canAct && editing ? (
        <div id={`${titleId}-picker`}>
          <ConditionPicker combatant={combatant} run={run} pending={pending} />
        </div>
      ) : active.length ? (
        <div className="combat-badges is-large">
          {active.map((key) => (
            <span key={key} className="combat-badge">
              <WordGlyph icon={conditionGlyphs[key]} size={18} />
              <GlossaryTerm id={glossaryIds.condition(key)}>
                {t(`srd.condition.${key}`)}
              </GlossaryTerm>
            </span>
          ))}
        </div>
      ) : (
        <Text size="sm" c="dimmed">
          {t('combat.conditionsNone')}
        </Text>
      )}
    </section>
  )
}

export function ConditionPicker({
  combatant,
  run,
  pending,
}: Pick<Props, 'combatant' | 'run' | 'pending'>) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('combat.conditions')} className="combat-chips">
      {combatConditions.map((condition) => (
        <Chip
          key={condition}
          size="sm"
          variant="light"
          checked={combatant.conditions?.includes(condition) ?? false}
          disabled={pending}
          onChange={(enabled) =>
            void run({ kind: 'condition', combatantId: combatant.id, condition, enabled })
          }
        >
          <WordGlyph icon={conditionGlyphs[condition]} size={18} />
          {t(`srd.condition.${condition}`)}
        </Chip>
      ))}
    </div>
  )
}

function Concentration({ combatant, run, pending, canAct }: Props & { canAct: boolean }) {
  const { t } = useTranslation()
  const [spell, setSpell] = useState('')
  if (!canAct && !combatant.concentration) return null
  return (
    <section className="combat-part" aria-labelledby={`conc-${combatant.id}`}>
      <Title order={4} className="combat-part-title" id={`conc-${combatant.id}`}>
        <TargetGlyph size={18} aria-hidden="true" />{' '}
        <GlossaryTerm id="rule.concentration">{t('combat.concentration.label')}</GlossaryTerm>
      </Title>
      {combatant.concentration ? (
        <Group justify="space-between" mt={6}>
          <Text size="sm">{t('combat.concentration.on', { spell: combatant.concentration })}</Text>
          {canAct && (
            <Button
              variant="default"
              size="sm"
              disabled={pending}
              onClick={() =>
                void run({ kind: 'concentration', combatantId: combatant.id, spell: null })
              }
            >
              {t('combat.concentration.end')}
            </Button>
          )}
        </Group>
      ) : (
        <form
          className="combat-inline-form"
          onSubmit={async (event) => {
            event.preventDefault()
            const value = spell.trim()
            if (!value) return
            if (await run({ kind: 'concentration', combatantId: combatant.id, spell: value }))
              setSpell('')
          }}
        >
          <TextInput
            label={t('combat.concentration.spell')}
            placeholder={t('combat.concentration.placeholder')}
            value={spell}
            maxLength={80}
            onChange={(event) => setSpell(event.currentTarget.value)}
          />
          <Button type="submit" variant="light" disabled={pending || !spell.trim()}>
            {t('combat.concentration.start')}
          </Button>
        </form>
      )}
    </section>
  )
}

function Effects({
  combatant,
  combatants,
  effects,
  encounterId,
  run,
  pending,
  dm,
  canAct,
}: Props & { canAct: boolean }) {
  const { t } = useTranslation()
  const mine = effects.filter((effect) => effect.target_combatant === combatant.id)
  const [adding, setAdding] = useState(false)
  if (!canAct && mine.length === 0) return null
  return (
    <section className="combat-part" aria-labelledby={`fx-${combatant.id}`}>
      <Group justify="space-between">
        <Title order={4} className="combat-part-title" id={`fx-${combatant.id}`}>
          <Sparkles size={16} aria-hidden="true" /> {t('combat.effects.title')}
        </Title>
        {canAct && (
          <Button size="sm" variant="subtle" onClick={() => setAdding(true)}>
            {t('combat.effects.add')}
          </Button>
        )}
      </Group>
      {mine.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t('combat.effects.none')}
        </Text>
      ) : (
        <ul className="combat-effects">
          {mine.map((effect) => (
            <li key={effect.id}>
              <div>
                <Text size="sm" fw={600}>
                  {effect.label}
                  {effect.condition && (
                    <>
                      {' · '}
                      <GlossaryTerm id={glossaryIds.condition(effect.condition)}>
                        {t(`srd.condition.${effect.condition}`)}
                      </GlossaryTerm>
                    </>
                  )}
                </Text>
                <Text size="xs" c="dimmed">
                  {effect.remaining_rounds
                    ? t('combat.effects.remaining', { count: effect.remaining_rounds })
                    : t('combat.effects.untilRemoved')}
                  {!effect.visible && ` · ${t('combat.effects.secret')}`}
                </Text>
              </div>
              {effect.can_remove && (
                <Button
                  variant="subtle"
                  color="red"
                  disabled={pending}
                  leftSection={<Trash2 size={16} aria-hidden="true" />}
                  aria-label={t('combat.effects.remove', { label: effect.label })}
                  onClick={() => void run({ kind: 'removeEffect', effectId: effect.id })}
                >
                  {t('combat.effects.removeShort')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <EffectDialog
          target={combatant}
          combatants={combatants}
          dm={dm}
          pending={pending}
          close={() => setAdding(false)}
          save={async (effect) => {
            if (await run({ kind: 'effect', encounterId, effect })) setAdding(false)
          }}
        />
      )}
    </section>
  )
}

function EffectDialog({
  target,
  combatants,
  dm,
  pending,
  close,
  save,
}: {
  target: Combatant
  combatants: Combatant[]
  dm: boolean
  pending: boolean
  close: () => void
  save: (effect: {
    target_combatant: string
    source_combatant: string | null
    label: string
    condition: CombatCondition | null
    rounds: number | null
    ticks_on: 'start' | 'end'
    visible: boolean
  }) => void
}) {
  const { t } = useTranslation()
  useReturnFocus()
  const [label, setLabel] = useState('')
  const [condition, setCondition] = useState<string | null>(null)
  const [rounds, setRounds] = useState<number | string>(1)
  const [ticks, setTicks] = useState<'start' | 'end'>('end')
  const [source, setSource] = useState<string | null>(null)
  const [visible, setVisible] = useState(true)
  const roundsValue = typeof rounds === 'number' ? rounds : null
  const valid =
    label.trim().length > 0 &&
    (roundsValue === null ||
      (Number.isInteger(roundsValue) && roundsValue >= 1 && roundsValue <= 100))
  return (
    <Modal
      opened
      onClose={close}
      title={`${t('combat.effects.add')}: ${target.name}`}
      closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid || pending) return
          save({
            target_combatant: target.id,
            source_combatant: source,
            label: label.trim(),
            condition: (condition as CombatCondition | null) ?? null,
            rounds: roundsValue,
            ticks_on: ticks,
            visible: dm ? visible : true,
          })
        }}
      >
        <Stack gap="sm">
          <TextInput
            data-autofocus
            required
            label={t('combat.effects.label')}
            placeholder={t('combat.effects.labelPlaceholder')}
            value={label}
            maxLength={60}
            onChange={(event) => setLabel(event.currentTarget.value)}
          />
          <Select
            label={t('combat.effects.condition')}
            value={condition}
            onChange={setCondition}
            clearable
            placeholder={t('combat.effects.noCondition')}
            data={combatConditions.map((key) => ({
              value: key,
              label: t(`srd.condition.${key}`),
            }))}
          />
          <NumberInput
            label={t('combat.effects.rounds')}
            description={t('combat.effects.roundsHint')}
            min={1}
            max={100}
            allowDecimal={false}
            value={rounds}
            onChange={setRounds}
          />
          <div>
            <Text size="sm" fw={500} mb={4} id="fx-ticks">
              {t('combat.effects.ticks')}
            </Text>
            <SegmentedControl
              fullWidth
              orientation="vertical"
              className="combat-segmented-wrap"
              aria-labelledby="fx-ticks"
              value={ticks}
              onChange={(value) => setTicks(value as 'start' | 'end')}
              data={[
                { value: 'start', label: t('combat.effects.tickStart') },
                { value: 'end', label: t('combat.effects.tickEnd') },
              ]}
            />
          </div>
          <Select
            label={t('combat.effects.source')}
            value={source}
            onChange={setSource}
            clearable
            placeholder={t('combat.effects.sourceSelf')}
            data={combatants
              .filter((c) => c.id !== target.id && c.kind !== 'lair')
              .map((c) => ({ value: c.id, label: c.name }))}
          />
          {dm && (
            <Switch
              className="combat-switch"
              size="md"
              label={t('combat.effects.visible')}
              checked={visible}
              onChange={(event) => setVisible(event.currentTarget.checked)}
            />
          )}
          <Group justify="flex-end">
            <Button variant="subtle" onClick={close}>
              {t('action.cancel')}
            </Button>
            <Button type="submit" disabled={!valid || pending} loading={pending}>
              {t('combat.effects.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function DmControls({
  combatant,
  run,
  pending,
  status,
  activeId,
  encounterId,
  onRemove,
  onClearRoll,
  onRerollInitiative,
}: Props) {
  const { t } = useTranslation()
  const [notes, setNotes] = useState(combatant.dm_notes ?? '')
  // Closing the drawer (Escape included) flushes an unsaved note instead of dropping it.
  const sent = useRef<string | null>(null)
  const latest = useRef({ notes, saved: combatant.dm_notes ?? '', run, id: combatant.id })
  useEffect(() => {
    latest.current = { notes, saved: combatant.dm_notes ?? '', run, id: combatant.id }
  })
  const saveNotes = (text: string) => {
    if (text === (combatant.dm_notes ?? '') || text === sent.current) return
    sent.current = text
    void run({ kind: 'update', combatantId: combatant.id, patch: { dm_notes: text } })
  }
  useEffect(
    () => () => {
      const { notes: text, saved, run: save, id } = latest.current
      if (text !== saved && text !== sent.current)
        void save({ kind: 'update', combatantId: id, patch: { dm_notes: text } })
    },
    [],
  )
  const [editing, setEditing] = useState(false)
  const npc = combatant.kind === 'npc'
  const canAdjust = npc && status !== 'ended'
  const draft = status === 'draft'
  const legendary = combatant.legendary
  return (
    <section className="combat-part">
      <Group justify="space-between">
        <Title order={4} className="combat-part-title">
          {t('combat.dm.title')}
        </Title>
        {draft && canAdjust && (
          <Button
            variant="light"
            disabled={pending}
            onClick={() => setEditing(true)}
            leftSection={<Pencil size={16} aria-hidden="true" />}
          >
            {t('bestiary.instance.adjust')}
          </Button>
        )}
        {((canAdjust && !draft) || onRemove || onClearRoll || onRerollInitiative) && (
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon
                data-return-focus={`detail-menu-${combatant.id}`}
                variant="subtle"
                size={44}
                aria-label={t('combat.dm.menu', { name: combatant.name })}
              >
                <Ellipsis size={20} aria-hidden="true" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown className="combat-menu">
              {canAdjust && !draft && (
                <Menu.Item
                  leftSection={<Pencil size={16} aria-hidden="true" />}
                  onClick={() => setEditing(true)}
                >
                  {t('bestiary.instance.adjust')}
                </Menu.Item>
              )}
              {onClearRoll && (
                <Menu.Item
                  leftSection={<Eraser size={16} aria-hidden="true" />}
                  onClick={onClearRoll}
                >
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
              {((canAdjust && !draft) || onClearRoll || onRerollInitiative) && onRemove && (
                <Menu.Divider />
              )}
              {onRemove && (
                <Menu.Item
                  className="combat-menu-danger"
                  leftSection={<UserMinus size={16} aria-hidden="true" />}
                  onClick={onRemove}
                >
                  {t('combat.row.remove')}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      <Stack gap="sm" mt="xs">
        {status === 'active' &&
          !combatant.is_active &&
          !combatant.hidden &&
          !combatant.defeated && (
            <Button
              variant="light"
              disabled={pending}
              onClick={() =>
                void run({
                  kind: 'jump',
                  encounterId,
                  target: combatant.id,
                  expected: activeId,
                })
              }
            >
              {t('combat.turn.jump', { name: combatant.name })}
            </Button>
          )}
        {legendary && legendary.max > 0 && (
          <Group justify="space-between">
            <Group gap={6}>
              <CrownGlyph size={18} aria-hidden="true" />
              <Text size="sm">
                {t('combat.legendary')}: {t('combat.legendary.count', legendary)}
              </Text>
            </Group>
            <Group gap={4}>
              <ActionIcon
                variant="default"
                size={44}
                aria-label={t('combat.legendary.restore')}
                disabled={pending || legendary.used === 0}
                onClick={() =>
                  void run({
                    kind: 'update',
                    combatantId: combatant.id,
                    patch: { legendary_used: legendary.used - 1 },
                  })
                }
              >
                <Minus size={16} aria-hidden="true" />
              </ActionIcon>
              <ActionIcon
                variant="default"
                size={44}
                aria-label={t('combat.legendary.use')}
                disabled={pending || legendary.used >= legendary.max}
                onClick={() =>
                  void run({
                    kind: 'update',
                    combatantId: combatant.id,
                    patch: { legendary_used: legendary.used + 1 },
                  })
                }
              >
                <Plus size={16} aria-hidden="true" />
              </ActionIcon>
            </Group>
          </Group>
        )}
        <Switch
          className="combat-switch"
          size="md"
          label={t('combat.dm.hidden')}
          checked={combatant.hidden === true}
          disabled={pending}
          onChange={(event) =>
            void run({
              kind: 'update',
              combatantId: combatant.id,
              patch: { hidden: event.currentTarget.checked },
            })
          }
        />
        {npc && (
          <Switch
            className="combat-switch"
            size="md"
            label={t('combat.dm.hpRevealed')}
            checked={combatant.hp_revealed === true}
            disabled={pending}
            onChange={(event) =>
              void run({
                kind: 'update',
                combatantId: combatant.id,
                patch: { hp_revealed: event.currentTarget.checked },
              })
            }
          />
        )}
        {combatant.kind !== 'lair' && (
          <Switch
            className="combat-switch"
            size="md"
            label={t('combat.dm.defeated')}
            checked={combatant.defeated}
            disabled={pending}
            onChange={(event) =>
              void run({
                kind: 'update',
                combatantId: combatant.id,
                patch: { defeated: event.currentTarget.checked },
              })
            }
          />
        )}
        <Textarea
          label={t('combat.dm.notes')}
          value={notes}
          maxLength={2000}
          autosize
          minRows={2}
          onChange={(event) => setNotes(event.currentTarget.value)}
          // Leaving the field saves, so closing the drawer never drops a note silently.
          onBlur={() => saveNotes(notes)}
        />
        <Group justify="flex-end">
          <Button
            variant="default"
            disabled={pending || notes === (combatant.dm_notes ?? '')}
            onClick={() => saveNotes(notes)}
          >
            {t('combat.dm.saveNotes')}
          </Button>
        </Group>
      </Stack>
      {canAdjust && editing && (
        <StatsDialog combatant={combatant} pending={pending} close={() => setEditing(false)} />
      )}
    </section>
  )
}

function StatsDialog({
  combatant,
  pending,
  close,
}: {
  combatant: Combatant
  pending: boolean
  close: () => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const catalog = useCreatureCatalog(campaign.id)
  const runner = useRunner(campaign.id)
  const reference = combatant.template_id
    ? catalog.items.find((item) => item.id === combatant.template_id)
    : combatant.srd_id
      ? catalog.rows.get(combatant.srd_id)
      : undefined
  useReturnFocus()
  const [original] = useState(() => ({
    name: combatant.name,
    max_hp: combatant.hp?.max ?? 1,
    current_hp: combatant.hp?.current ?? 1,
    armor_class: combatant.armor_class ?? 10,
    initiative_bonus: combatant.initiative_bonus ?? 0,
  }))
  const [name, setName] = useState(original.name)
  const [maxHp, setMaxHp] = useState<number | string>(original.max_hp)
  const [current, setCurrent] = useState<number | string>(original.current_hp)
  const [ac, setAc] = useState<number | string>(original.armor_class)
  const [bonus, setBonus] = useState<number | string>(original.initiative_bonus)
  const busy = pending || runner.pending
  const baselineMax = combatant.hp?.max ?? original.max_hp
  const baselineCurrent = combatant.hp?.current ?? original.current_hp
  const numberIn = (value: number | string, min: number, max: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
  const valid =
    name.trim().length > 0 &&
    numberIn(maxHp, 1, 99999) &&
    numberIn(current, 0, 99999) &&
    numberIn(ac, 0, 99) &&
    numberIn(bonus, -20, 30)
  const nextMax = maxHp === original.max_hp ? baselineMax : Number(maxHp)
  const nextCurrent = Math.min(
    current === original.current_hp ? baselineCurrent : Number(current),
    nextMax,
  )
  const fields = [
    { key: 'name', field: t('combat.add.name'), value: name.trim(), before: combatant.name },
    {
      key: 'max_hp',
      field: t('bestiary.instance.maxHp'),
      value: Number(maxHp),
      before: baselineMax,
    },
    {
      key: 'current_hp',
      field: t('bestiary.instance.currentHp'),
      value: Number(current),
      before: baselineCurrent,
    },
    {
      key: 'armor_class',
      field: t('combat.add.ac'),
      value: Number(ac),
      before: combatant.armor_class ?? original.armor_class,
    },
    {
      key: 'initiative_bonus',
      field: t('combat.add.bonus'),
      value: Number(bonus),
      before: combatant.initiative_bonus ?? original.initiative_bonus,
    },
  ] as const
  const edited = fields.filter(
    ({ key, value, before }) => original[key] !== value && before !== value,
  )
  const patch = Object.fromEntries(
    edited.map(({ key, value }) => [key, key === 'current_hp' ? nextCurrent : value]),
  )
  const changes = edited
    .filter(({ key }) => key !== 'current_hp')
    .map(({ field, before, value }) => ({ field, before, after: value }))
  if (nextCurrent !== baselineCurrent)
    changes.push({
      field: t('bestiary.instance.currentHp'),
      before: baselineCurrent,
      after: nextCurrent,
    })
  return (
    <Modal
      opened
      onClose={busy ? () => undefined : close}
      title={t('bestiary.instance.title', { name: combatant.name })}
      closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (!valid || busy || changes.length === 0) return
          if (await runner.run({ kind: 'update', combatantId: combatant.id, patch })) close()
        }}
      >
        <Stack gap="sm">
          <RunnerError error={runner.error} trigger={runner.trigger} onClose={runner.clear} />
          <Text size="sm" c="dimmed">
            {t('bestiary.scope.instance')}
          </Text>
          {reference && (
            <Text size="sm" c="dimmed">
              {t('bestiary.instance.reference', {
                name: 'name' in reference ? reference.name : reference[catalog.language],
                ac: reference.ac,
                hp: reference.hp,
              })}
            </Text>
          )}
          <TextInput
            data-autofocus
            label={t('combat.add.name')}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <div className="combat-grid-2">
            <NumberInput
              label={t('bestiary.instance.maxHp')}
              min={1}
              max={99999}
              allowDecimal={false}
              value={maxHp}
              onChange={setMaxHp}
            />
            <NumberInput
              label={t('bestiary.instance.currentHp')}
              min={0}
              max={99999}
              allowDecimal={false}
              value={current}
              onChange={setCurrent}
            />
            <NumberInput
              label={t('combat.add.ac')}
              min={0}
              max={99}
              allowDecimal={false}
              value={ac}
              onChange={setAc}
            />
            <NumberInput
              label={t('combat.add.bonus')}
              min={-20}
              max={30}
              allowDecimal={false}
              value={bonus}
              onChange={setBonus}
            />
          </div>
          {valid && <CreatureChanges changes={changes} reference={combatant.name} />}
          <Group justify="flex-end">
            <Button variant="subtle" disabled={busy} onClick={close}>
              {t('action.cancel')}
            </Button>
            <Button type="submit" disabled={!valid || busy || changes.length === 0} loading={busy}>
              {t('combat.dm.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
