import { useEffect, useRef, useState, type FocusEvent } from 'react'
import {
  Button,
  Group,
  Menu,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
  ActionIcon,
  UnstyledButton,
  VisuallyHidden,
} from '@mantine/core'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { NoteSlot } from '@/shared/ui/note-slot'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePageAtLeast } from '@/shared/ui/use-page-at-least'
import { useReducedMotion } from '@mantine/hooks'
import {
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Flag,
  ListChecks,
  NotebookPen,
  Pencil,
  Play,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TurnKey, turnKey } from './turn-key'
import { appliedText } from './applied-text'
import { Link, useNavigate } from 'react-router'
import {
  isLive,
  missingInitiative,
  nextUp,
  type CombatState,
  type Combatant,
  type HpMode,
} from '../domain/combat'
import { AddCombatants } from './add-combatants'
import { AmountDialog, InitiativeDialog } from './amount-dialog'
import { CombatLog } from './combat-log'
import { CombatSummary } from './combat-summary'
import { CombatantDetail, ConditionPicker } from './combatant-detail'
import { CombatReward, EncounterBalance } from './encounter-balance'
import { InitiativeRail } from './initiative-rail'
import { onlyTopDialog, useRunner } from './helpers'
import { useDiceMode } from '@/features/dice'
import { useResetInitiative } from './reset-roll'
import { NetworkState, RunnerError } from './parts'
import { RemoveCombatantDialog, RowActions } from './roster'
import { CombatantToken } from './token'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'
import { HeartGlyph } from '@/shared/ui/glyphs/drawings/heart'
import { tabRow } from '@/shared/ui/tab-row'
import { footRoom } from '@/shared/ui/foot-room'

type Panel = 'detail' | 'log' | 'add'

/** The floating errors sit above the turn bar, which grows with text. */
function holdTurnBarHeight(node: HTMLDivElement | null) {
  if (!node || typeof ResizeObserver === 'undefined') return
  const root = document.documentElement
  const observer = new ResizeObserver(() =>
    root.style.setProperty('--combat-turn-bar-h', `${node.offsetHeight}px`),
  )
  observer.observe(node)
  return () => {
    observer.disconnect()
    root.style.removeProperty('--combat-turn-bar-h')
  }
}

function DmConsoleBody({
  campaignId,
  state,
  stale,
  connected,
  retry,
  onStarted,
}: {
  campaignId: string
  state: CombatState
  stale: boolean
  connected: boolean
  retry: () => void
  /** RYT-282: the DM started this fight here, so its map comes along. */
  onStarted?: () => void
}) {
  const { t } = useTranslation()
  const wide = usePageAtLeast(62)
  const navigate = useNavigate()
  const encounter = state.encounter!
  const reduceMotion = useReducedMotion()
  const { run, pending, error, trigger, clear } = useRunner(campaignId)
  const activeId = encounter.active_combatant ?? null
  // The detail follows the turn: a row the DM picks stays shown only during the turn it was
  // picked in, so starting the fight and every turn change show whoever acts.
  const [picked, setPicked] = useState<{ id: string; turn: string | null } | null>(null)
  const selectedId =
    picked && picked.turn === activeId ? picked.id : (activeId ?? picked?.id ?? null)
  // Focus (also inside the detail's dialogs, which bubble through portals) means the DM is using
  // the detail: a turn change then keeps it on the same combatant instead of swapping it away.
  const [detailBusy, setDetailBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  // RYT-137: the DM clears or re-rolls a Player's initiative roll where the server holds one.
  // Nothing is requested while the table rolls with physical dice: no roll can be held.
  const { mode: diceMode } = useDiceMode(campaignId)
  const initiativeRoll = useResetInitiative(
    campaignId,
    run,
    encounter.status,
    diceMode !== 'physical',
    (characterId) => {
      const name = state.combatants.find((c) => c.character_id === characterId)?.name
      if (name) setAnnouncement(t('combat.reset.rerolled', { name }))
    },
  )
  // The row moves in the order when its initiative changes, which can drop the focus the menu gave
  // back: the menu's button takes it once more (and keeps it) when the action is done.
  const resetRoll = async (combatant: Combatant, mode: 'clear' | 'reroll', returnId: string) => {
    const from = document.activeElement
    const done = await initiativeRoll.reset(combatant, mode)
    // The menu that was open is still closing: focus inside it is focus that fell, not a choice.
    focusWhenReady(`[data-return-focus="${returnId}"]`, {
      from,
      preventScroll: true,
      leaving: from?.closest('[role="menu"]') ?? null,
    })
    if (done)
      setAnnouncement(
        t(mode === 'clear' ? 'combat.reset.cleared' : 'combat.reset.rerolled', {
          name: combatant.name,
        }),
      )
  }
  const [seenActive, setSeenActive] = useState(activeId)
  if (seenActive !== activeId) {
    setSeenActive(activeId)
    const shown =
      picked && picked.turn === seenActive ? picked.id : (seenActive ?? picked?.id ?? null)
    if (detailBusy && shown) setPicked({ id: shown, turn: activeId })
    const name = state.combatants.find((c) => c.id === activeId)?.name
    // Screen readers hear the turn change; keyboard focus stays on the control the DM used.
    if (name) setAnnouncement(t('combat.turn.announce', { name, round: encounter.round }))
  }
  const followsTurn = activeId !== null && selectedId === activeId
  // Turn buttons stay focusable while a turn change is saving (a disabled button drops focus).
  const atFirstTurn =
    encounter.round <= 1 && state.combatants.find((c) => c.in_turn_order)?.is_active === true
  const prevBlocked = pending || atFirstTurn
  // Phones show the detail in a sheet that opens only when the DM asks for it.
  const [sheetOpen, setSheetOpen] = useState(false)
  const [removing, setRemoving] = useState<Combatant | null>(null)
  // Dialogs opened from a menu item lose their opener when the menu closes: they hand focus back
  // to the menu's button instead. The sheet returns focus to whatever opened it.
  const returnTo = useRef<string | null>(null)
  const [sheetOpener, setSheetOpener] = useState<string | null>(null)
  const restoreFocus = () => {
    const id = returnTo.current
    returnTo.current = null
    if (id)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-return-focus="${id}"]`)?.focus(),
      )
  }
  const fromMenu = (id: string, open: () => void) => {
    returnTo.current = id
    open()
  }
  const [multi, setMulti] = useState<ReadonlySet<string> | null>(null)
  const [amount, setAmount] = useState<{ mode: HpMode; targets: Combatant[] } | null>(null)
  const [conditionTarget, setConditionTarget] = useState<Combatant | null>(null)
  const [initiativeFor, setInitiativeFor] = useState<Combatant | null>(null)
  const [panel, setPanel] = useState<Panel>(encounter.status === 'draft' ? 'add' : 'detail')
  const [confirm, setConfirm] = useState<'end' | 'delete' | 'rename' | null>(null)
  // Leaving preparation hands the side panel to the fight (render-phase adjustment).
  const [seenStatus, setSeenStatus] = useState(encounter.status)
  const [recapFocus, setRecapFocus] = useState(0)
  if (seenStatus !== encounter.status) {
    setSeenStatus(encounter.status)
    if (seenStatus === 'draft' || encounter.status === 'ended') setPanel('detail')
    // Choosing targets only exists in a live fight: leaving it (end, back to draft) drops the
    // selection, its bar and any open damage/heal dialog (RYT-042 F1).
    if (!isLive(encounter.status)) {
      setMulti(null)
      setAmount(null)
      setConditionTarget(null)
      if (confirm === 'end') setConfirm(null)
    }
    // The fight ended (here or on another device) while the DM was inside it: a dialog that closes
    // with it would drop focus to the page, so the recap heading takes it (RYT-042 R2-2).
    if (isLive(seenStatus) && encounter.status === 'ended') setRecapFocus((n) => n + 1)
  }
  const consoleRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (recapFocus === 0) return
    const frame = requestAnimationFrame(() => {
      const root = consoleRef.current
      const focused = document.activeElement
      // Only when focus was lost (never steal it, and never into a console hidden behind the table).
      const lost = !focused || focused === document.body || !focused.isConnected
      if (!root || !lost || root.closest('[hidden]')) return
      root.querySelector<HTMLElement>('.combat-recap-title')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [recapFocus])
  const [rename, setRename] = useState(encounter.name)
  const combatants = state.combatants
  const active = combatants.find((c) => c.is_active) ?? null
  // A removed selection falls back to whoever is acting.
  const selected = combatants.find((c) => c.id === selectedId) ?? (wide ? active : null)
  const upNext = nextUp(combatants)
  const missing = missingInitiative(combatants)
  const status = encounter.status
  const conditionCombatant = combatants.find((c) => c.id === conditionTarget?.id)
  const multiTargets = multi ? combatants.filter((c) => multi.has(c.id) && c.can_act) : []
  const canApplyAmount = amount?.targets.every((target) =>
    combatants.some((c) => c.id === target.id && c.can_act),
  )
  const begin = async (next: 'initiative' | 'active') => {
    if (await run({ kind: 'status', encounterId: encounter.id, status: next })) onStarted?.()
  }
  const closeEnd = () => {
    setConfirm(null)
    restoreFocus()
  }
  // Keep the acting row in view when the turn moves (without moving keyboard focus).
  useEffect(() => {
    if (!activeId || !followsTurn) return
    // The whole row: what can be done to whoever acts is under their name.
    document
      .getElementById(`combatant-${activeId}`)
      ?.closest('.combat-row')
      ?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [activeId, followsTurn, reduceMotion])
  // While collecting initiative, a row without a total opens the initiative keypad directly.
  const pick = (combatant: Combatant) => {
    if (status === 'initiative' && combatant.initiative === undefined) {
      setInitiativeFor(combatant)
      return
    }
    setPicked({ id: combatant.id, turn: activeId })
    if (wide) setPanel('detail')
    else if (status !== 'active') {
      setSheetOpener(`combatant-${combatant.id}`)
      setSheetOpen(true)
    }
  }
  const showActive = () => {
    if (!active) return
    setPicked(null)
    if (wide) setPanel('detail')
    else {
      setSheetOpener('combat-turn-now')
      setSheetOpen(true)
    }
  }
  // Closing the sheet hands focus back to what opened it (a row or the turn bar).
  const closeSheet = onlyTopDialog(() => {
    const id = sheetOpener ?? `combatant-${selectedId}`
    setSheetOpen(false)
    requestAnimationFrame(() => document.getElementById(id)?.focus())
  })
  const removeNow = async () => {
    if (!removing) return
    const index = combatants.findIndex((c) => c.id === removing.id)
    const neighbour = combatants[index + 1] ?? combatants[index - 1] ?? null
    if (await run({ kind: 'remove', combatantId: removing.id })) {
      returnTo.current = null
      setRemoving(null)
      if (selectedId === removing.id) setSheetOpen(false)
      // The row is gone: focus lands on its neighbour in the order (or on the list title).
      requestAnimationFrame(() => {
        const row = neighbour && document.getElementById(`combatant-${neighbour.id}`)
        ;(row ?? document.getElementById('combat-order-title'))?.focus()
      })
    }
  }
  const detailFocus = {
    onFocus: () => setDetailBusy(true),
    onBlur: (event: FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget
      if (!(next instanceof Node && event.currentTarget.contains(next))) setDetailBusy(false)
    },
  }
  const detail = selected && (
    <CombatantDetail
      key={selected.id}
      encounterId={encounter.id}
      status={status}
      combatant={selected}
      combatants={combatants}
      effects={state.effects}
      dm
      activeId={activeId}
      run={run}
      pending={pending}
      onAmount={(mode) => setAmount({ mode, targets: [selected] })}
      onInitiative={status !== 'ended' ? () => setInitiativeFor(selected) : undefined}
      onClearRoll={
        initiativeRoll.canReset(selected)
          ? () => void resetRoll(selected, 'clear', `detail-menu-${selected.id}`)
          : undefined
      }
      onRerollInitiative={
        initiativeRoll.canReset(selected)
          ? () => void resetRoll(selected, 'reroll', `detail-menu-${selected.id}`)
          : undefined
      }
      onRemove={
        status !== 'ended'
          ? () => fromMenu(`detail-menu-${selected.id}`, () => setRemoving(selected))
          : undefined
      }
    />
  )
  const rail = (
    <section className="combat-rail-section" aria-labelledby="combat-order-title">
      <div className="combat-order-head">
        <Title order={2} id="combat-order-title" className="combat-section-title" tabIndex={-1}>
          {t('combat.order.title')}
        </Title>
        {status === 'active' || status === 'initiative' ? (
          <Button
            size="sm"
            variant="default"
            leftSection={<ListChecks size={16} aria-hidden="true" />}
            onClick={() => setMulti(multi ? null : new Set())}
            aria-pressed={multi !== null}
          >
            {t(multi ? 'combat.select.done' : 'combat.select.mode')}
          </Button>
        ) : null}
      </div>
      <InitiativeRail
        combatants={combatants}
        mode={
          multi
            ? {
                kind: 'multi',
                selected: multi,
                onToggle: (c) => {
                  const next = new Set(multi)
                  if (next.has(c.id)) next.delete(c.id)
                  else next.add(c.id)
                  setMulti(next)
                },
              }
            : { kind: 'pick', selectedId: selected?.id ?? null, onPick: pick }
        }
        rowExtra={(combatant) =>
          status === 'active' &&
          !multi &&
          selected?.id === combatant.id &&
          (!wide || (combatant.can_act && combatant.kind !== 'lair')) ? (
            <div ref={tabRow} className="key-strip combat-keys" data-grow>
              {combatant.can_act && combatant.kind !== 'lair' && (
                <>
                  <Button
                    variant="default"
                    leftSection={<CrossedSwordsGlyph size={18} className="combat-glyph-damage" />}
                    disabled={pending}
                    aria-label={t('combat.target.damage', { name: combatant.name })}
                    onClick={() => setAmount({ mode: 'damage', targets: [combatant] })}
                  >
                    {t('sheet.damage')}
                  </Button>
                  <Button
                    variant="default"
                    leftSection={<HeartGlyph size={18} className="combat-glyph-heal" />}
                    disabled={pending}
                    aria-label={t('combat.target.heal', { name: combatant.name })}
                    onClick={() => setAmount({ mode: 'heal', targets: [combatant] })}
                  >
                    {t('sheet.heal')}
                  </Button>
                  {combatant.conditions !== undefined && (
                    <Button
                      variant="default"
                      disabled={pending}
                      aria-label={t('combat.target.condition', { name: combatant.name })}
                      onClick={() => setConditionTarget(combatant)}
                    >
                      {t('combat.target.conditionLabel')}
                    </Button>
                  )}
                </>
              )}
              {!wide && (
                <Button
                  variant="default"
                  aria-label={t('combat.target.detail', { name: combatant.name })}
                  id={`combatant-detail-${combatant.id}`}
                  onClick={() => {
                    setPicked({ id: combatant.id, turn: activeId })
                    setSheetOpener(`combatant-detail-${combatant.id}`)
                    setSheetOpen(true)
                  }}
                >
                  {t('combat.detail.title')}
                </Button>
              )}
            </div>
          ) : null
        }
        rowMenu={
          status !== 'ended'
            ? (combatant, control) => (
                <RowActions
                  combatant={combatant}
                  {...control}
                  onJump={
                    status === 'active' &&
                    !combatant.is_active &&
                    !combatant.hidden &&
                    !combatant.defeated
                      ? () =>
                          void run({
                            kind: 'jump',
                            encounterId: encounter.id,
                            target: combatant.id,
                            expected: activeId,
                          })
                      : undefined
                  }
                  onInitiative={() =>
                    fromMenu(`row-menu-${combatant.id}`, () => setInitiativeFor(combatant))
                  }
                  onClearRoll={
                    initiativeRoll.canReset(combatant)
                      ? () => void resetRoll(combatant, 'clear', `row-menu-${combatant.id}`)
                      : undefined
                  }
                  onRerollInitiative={
                    initiativeRoll.canReset(combatant)
                      ? () => void resetRoll(combatant, 'reroll', `row-menu-${combatant.id}`)
                      : undefined
                  }
                  onRemove={() =>
                    fromMenu(`row-menu-${combatant.id}`, () => setRemoving(combatant))
                  }
                />
              )
            : undefined
        }
        reorder={
          status !== 'ended'
            ? (ids) => void run({ kind: 'order', encounterId: encounter.id, ids })
            : undefined
        }
      />
      {multi && multi.size > 0 && (
        <div
          className="combat-multi-bar"
          role="region"
          aria-label={t('combat.amount.targets')}
          ref={footRoom}
        >
          <Text size="sm" fw={600}>
            {t('combat.select.count', { count: multi.size })}
          </Text>
          <Button variant="subtle" onClick={() => setMulti(new Set())}>
            {t('combat.select.clear')}
          </Button>
          <div ref={tabRow} className="key-strip combat-keys" data-grow={!wide || undefined}>
            <Button
              variant="default"
              leftSection={<CrossedSwordsGlyph size={18} className="combat-glyph-damage" />}
              disabled={pending || multiTargets.length !== multi.size}
              onClick={() => setAmount({ mode: 'damage', targets: multiTargets })}
            >
              {t('combat.select.damage')}
            </Button>
            <Button
              variant="default"
              leftSection={<HeartGlyph size={18} className="combat-glyph-heal" />}
              disabled={pending || multiTargets.length !== multi.size}
              onClick={() => setAmount({ mode: 'heal', targets: multiTargets })}
            >
              {t('combat.select.heal')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
  const side = (
    <Tabs
      value={!wide && panel === 'detail' ? 'log' : panel}
      onChange={(value) => setPanel((value as Panel) ?? 'detail')}
      keepMounted={false}
      className="combat-tabs"
    >
      <Tabs.List aria-label={t('combat.tabs')}>
        {wide && <Tabs.Tab value="detail">{t('combat.detail.title')}</Tabs.Tab>}
        <Tabs.Tab value="log">{t('combat.log.title')}</Tabs.Tab>
        {status !== 'ended' && <Tabs.Tab value="add">{t('combat.add.title')}</Tabs.Tab>}
      </Tabs.List>
      {wide && (
        <Tabs.Panel value="detail" pt="md">
          <div className="page-card" {...detailFocus}>
            {detail ?? <Text c="dimmed">{t('combat.detail.empty')}</Text>}
          </div>
        </Tabs.Panel>
      )}
      <Tabs.Panel value="log" pt="md" className={wide ? 'page-card' : undefined}>
        <CombatLog
          events={state.events}
          run={run}
          pending={pending}
          canUndo
          present={new Set(combatants.map((c) => c.id))}
        />
      </Tabs.Panel>
      {status !== 'ended' && (
        <Tabs.Panel value="add" pt="md" className={wide ? 'page-card' : undefined}>
          <AddCombatants
            campaignId={campaignId}
            encounterId={encounter.id}
            combatants={combatants}
            status={status}
            round={encounter.round}
            run={run}
            pending={pending}
          />
        </Tabs.Panel>
      )}
    </Tabs>
  )
  return (
    <Stack
      ref={consoleRef}
      gap="md"
      className={`combat-console${status === 'active' ? ' has-turn-bar' : ''}`}
    >
      <VisuallyHidden aria-live="polite">{announcement}</VisuallyHidden>
      <header className="combat-header">
        <Group justify="space-between" align="flex-start" gap="xs">
          <div className="combat-header-words">
            <Title order={1} className="combat-title">
              {encounter.name}
            </Title>
            <Group gap={8} className="combat-status">
              <span className="combat-mark-word">{t(`combat.status.${status}`)}</span>
              {status === 'active' && (
                <Text fw={700} className="tabular">
                  {t('combat.round', { round: encounter.round })}
                </Text>
              )}
              {status !== 'ended' && (
                <NetworkState stale={stale} connected={connected} retry={retry} />
              )}
            </Group>
          </div>
          <Group gap="xs" wrap="nowrap">
            {status !== 'active' && <NoteSlot place="head" />}
            <Menu position="bottom-end" withInitialFocusPlaceholder={false}>
              <Menu.Target>
                <ActionIcon
                  variant="default"
                  size={44}
                  aria-label={t('combat.menu')}
                  data-return-focus="encounter-menu"
                >
                  <Ellipsis size={18} aria-hidden="true" />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown className="combat-menu">
                <Menu.Item
                  data-autofocus
                  leftSection={<Pencil size={16} aria-hidden="true" />}
                  onClick={() => {
                    setRename(encounter.name)
                    setConfirm('rename')
                  }}
                >
                  {t('combat.rename')}
                </Menu.Item>
                {status === 'initiative' && (
                  <Menu.Item
                    leftSection={<Undo2 size={16} aria-hidden="true" />}
                    onClick={() =>
                      void run({ kind: 'status', encounterId: encounter.id, status: 'draft' })
                    }
                  >
                    {t('combat.flow.backToDraft')}
                  </Menu.Item>
                )}
                {status !== 'draft' && (
                  <Menu.Item
                    component={Link}
                    to={`/campaign/${campaignId}/session?encounter=${encounter.id}`}
                    leftSection={<NotebookPen size={16} aria-hidden="true" />}
                  >
                    {t('combat.session.close')}
                  </Menu.Item>
                )}
                {status === 'active' && (
                  <Menu.Item
                    className="combat-menu-danger"
                    disabled={pending}
                    leftSection={<Flag size={16} aria-hidden="true" />}
                    onClick={() => fromMenu('encounter-menu', () => setConfirm('end'))}
                  >
                    {t('combat.flow.end')}
                  </Menu.Item>
                )}
                {(status === 'draft' || status === 'ended') && (
                  <Menu.Item
                    color="red"
                    leftSection={<Trash2 size={16} aria-hidden="true" />}
                    onClick={() => setConfirm('delete')}
                  >
                    {t('combat.delete')}
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </header>

      <RunnerError error={error} trigger={trigger} onClose={clear} />

      {status === 'draft' && (
        <div className="combat-flow">
          <Text size="sm">{t('combat.flow.draftHint')}</Text>
          {combatants.length > 0 && (
            <Text fw={700} role="status">
              {missing.length > 0
                ? t('combat.flow.missing', { count: missing.length })
                : t('combat.flow.ready')}
            </Text>
          )}
          <Group gap="xs">
            <Button
              leftSection={<DiceGlyph size={18} aria-hidden="true" />}
              disabled={pending || combatants.length === 0}
              onClick={() => void begin('initiative')}
            >
              {t('combat.flow.askInitiative')}
            </Button>
            <Button
              variant="default"
              leftSection={<Play size={16} aria-hidden="true" />}
              disabled={pending || combatants.length === 0}
              onClick={() => void begin('active')}
            >
              {t('combat.flow.startNow')}
            </Button>
          </Group>
        </div>
      )}
      {status === 'initiative' && (
        <div className="combat-flow">
          <Text size="sm">{t('combat.flow.initiativeHint')}</Text>
          <Text fw={700} role="status">
            {missing.length > 0
              ? t('combat.flow.missing', { count: missing.length })
              : t('combat.flow.ready')}
          </Text>
          <Group gap="xs">
            <Button
              variant="default"
              leftSection={<DiceGlyph size={18} aria-hidden="true" />}
              disabled={pending || !missing.some((c) => c.kind !== 'character')}
              onClick={() => void run({ kind: 'roll', encounterId: encounter.id })}
            >
              {t('combat.flow.rollNpcs')}
            </Button>
            <Button
              leftSection={<Play size={16} aria-hidden="true" />}
              disabled={pending}
              onClick={() =>
                void run({ kind: 'status', encounterId: encounter.id, status: 'active' })
              }
            >
              {t('combat.flow.start')}
            </Button>
          </Group>
        </div>
      )}
      {(status === 'draft' || status === 'initiative') && (
        <EncounterBalance
          draftRevision={status === 'draft' ? encounter.revision : undefined}
          campaignId={campaignId}
          encounterId={encounter.id}
          encounterName={encounter.name}
          combatants={combatants}
          run={run}
          pending={pending}
        />
      )}
      {status === 'ended' && <CombatSummary encounter={encounter} combatants={state.combatants} />}
      {status === 'ended' && (
        <div className="combat-reward">
          <CombatReward
            campaignId={campaignId}
            encounterId={encounter.id}
            combatants={combatants}
          />
        </div>
      )}

      {wide ? (
        <div className="combat-columns">
          {rail}
          <div className="combat-side">{side}</div>
        </div>
      ) : (
        <>
          {rail}
          {side}
          <Drawer
            opened={sheetOpen && selected !== null && !initiativeFor && !removing && multi === null}
            onClose={closeSheet}
            position="bottom"
            size="85%"
            title={selected?.name}
            closeButtonProps={{ 'aria-label': t('combat.detail.close'), size: 44 }}
            className="combat-drawer"
          >
            <div {...detailFocus}>{detail}</div>
          </Drawer>
        </>
      )}

      {status === 'active' && (
        <div
          ref={holdTurnBarHeight}
          className="combat-turn-bar"
          role="region"
          aria-label={t('combat.turn.bar')}
        >
          <ActionIcon
            variant="default"
            size={52}
            className="combat-turn-prev"
            aria-label={t('combat.turn.prev')}
            data-disabled={prevBlocked || undefined}
            aria-disabled={prevBlocked || undefined}
            onClick={() => {
              if (!prevBlocked)
                void run({
                  kind: 'turn',
                  encounterId: encounter.id,
                  direction: -1,
                  expected: activeId,
                })
            }}
          >
            <ChevronLeft size={24} aria-hidden="true" />
          </ActionIcon>
          <UnstyledButton
            id="combat-turn-now"
            className="combat-turn-now"
            onClick={showActive}
            disabled={!active}
            // The visible lines plus the action, read as one sentence.
            aria-label={
              active
                ? [
                    `${t('combat.turn.now')} · ${t('combat.round', { round: encounter.round })}`,
                    active.name,
                    upNext ? `${t('combat.turn.upNext')}: ${upNext.name}` : null,
                  ]
                    .filter(Boolean)
                    .join(', ') + `. ${t('combat.turn.show')}`
                : undefined
            }
          >
            {active && <CombatantToken combatant={active} size={36} />}
            <span className="combat-turn-lines">
              <Text size="xs" c="dimmed" component="span" display="block">
                <span className="combat-turn-now-word">{t('combat.turn.now')} · </span>
                {t('combat.round', { round: encounter.round })}
              </Text>
              <Text fw={800} className="combat-turn-name" component="span" display="block">
                {active?.name ?? '—'}
              </Text>
              {upNext && (
                <Text
                  size="xs"
                  c="dimmed"
                  component="span"
                  display="block"
                  className="combat-turn-after"
                >
                  {t('combat.turn.upNext')}: {upNext.name}
                </Text>
              )}
            </span>
          </UnstyledButton>
          <NoteSlot place="turn" />
          <Button
            size="lg"
            className="combat-turn-next"
            aria-label={t('combat.turn.next')}
            rightSection={<ChevronRight size={20} aria-hidden="true" />}
            data-disabled={pending || undefined}
            aria-disabled={pending || undefined}
            onClick={() => {
              if (!pending)
                void run({
                  kind: 'turn',
                  encounterId: encounter.id,
                  direction: 1,
                  expected: activeId,
                })
            }}
          >
            <span className="combat-turn-next-long">{t('combat.turn.next')}</span>
            <span className="combat-turn-next-short">{t('combat.turn.nextShort')}</span>
          </Button>
        </div>
      )}

      {removing && (
        <RemoveCombatantDialog
          combatant={removing}
          next={removing.is_active ? nextUp(combatants) : null}
          pending={pending}
          close={() => {
            setRemoving(null)
            restoreFocus()
          }}
          confirm={() => void removeNow()}
        />
      )}
      {initiativeFor && (
        <InitiativeDialog
          name={initiativeFor.name}
          initial={initiativeFor.initiative}
          bonus={null}
          dm
          pending={pending}
          close={() => {
            setInitiativeFor(null)
            restoreFocus()
          }}
          save={async (total) => {
            if (
              await run({ kind: 'initiative', combatantId: initiativeFor.id, total, bonus: null })
            ) {
              setInitiativeFor(null)
              restoreFocus()
            }
          }}
        />
      )}
      {amount && isLive(status) && (
        <AmountDialog
          targets={amount.targets}
          initialMode={amount.mode}
          pending={pending}
          targetUnavailable={!canApplyAmount}
          close={() => setAmount(null)}
          apply={async (mode, hits) => {
            if (await run({ kind: 'hp', encounterId: encounter.id, mode, hits })) {
              // Cleared first, so the same sentence twice in a row is announced again.
              const said = appliedText(t, mode, hits, amount.targets)
              setAnnouncement('')
              window.setTimeout(() => setAnnouncement(said), 60)
              setAmount(null)
              if (multi) setMulti(new Set())
            }
          }}
        />
      )}
      {conditionTarget && isLive(status) && (
        <Modal
          opened
          onClose={() => setConditionTarget(null)}
          title={t('combat.target.condition', { name: conditionTarget.name })}
          closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
        >
          {conditionCombatant?.can_act ? (
            <ConditionPicker combatant={conditionCombatant} run={run} pending={pending} />
          ) : (
            <Text role="status">{t('combat.target.unavailable')}</Text>
          )}
        </Modal>
      )}
      <Modal
        opened={confirm === 'end' && status === 'active'}
        onClose={closeEnd}
        returnFocus={false}
        title={t('combat.flow.endTitle')}
        closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
      >
        <Stack gap="xs">
          <Text fw={700}>{encounter.name}</Text>
          <Text>{t('combat.round', { round: encounter.round })}</Text>
          {active && <Text>{t('combat.flow.endActing', { name: active.name })}</Text>}
          <Text>{t('combat.flow.endBody')}</Text>
        </Stack>
        <div className="combat-dialog-actions">
          <Button variant="subtle" data-autofocus onClick={closeEnd}>
            {t('action.cancel')}
          </Button>
          <Button
            color="red"
            leftSection={<Flag size={16} aria-hidden="true" />}
            loading={pending}
            onClick={async () => {
              if (await run({ kind: 'status', encounterId: encounter.id, status: 'ended' })) {
                returnTo.current = null
                setConfirm(null)
              }
            }}
          >
            {t('combat.flow.end')}
          </Button>
        </div>
      </Modal>
      <Modal
        opened={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={t('combat.deleteTitle', { name: encounter.name })}
        closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
      >
        <Text>{t('combat.deleteBody')}</Text>
        <Group justify="flex-end" mt="md">
          <Button variant="subtle" onClick={() => setConfirm(null)}>
            {t('action.cancel')}
          </Button>
          <Button
            color="red"
            loading={pending}
            onClick={async () => {
              if (!(await run({ kind: 'delete', encounterId: encounter.id }))) return
              void navigate('..', { relative: 'path' })
              // The page takes the focus, as on every change of place. The last fight gone, the list
              // is the invitation to name another once it has been read again (RYT-269).
              focusWhenReady(
                () =>
                  document.querySelector<HTMLElement>('.empty-page .combat-create input') ??
                  document.getElementById('main-content'),
                { leaving: '[role="dialog"]', settle: 3000 },
              )
            }}
          >
            {t('combat.delete')}
          </Button>
        </Group>
      </Modal>
      <Modal
        opened={confirm === 'rename'}
        onClose={() => setConfirm(null)}
        title={t('combat.renameTitle')}
        closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
      >
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            if (!rename.trim()) return
            if (await run({ kind: 'rename', encounterId: encounter.id, name: rename.trim() }))
              setConfirm(null)
          }}
        >
          <TextInput
            data-autofocus
            label={t('combat.name')}
            value={rename}
            maxLength={80}
            onChange={(event) => setRename(event.currentTarget.value)}
          />
          <Group justify="flex-end" mt="md">
            <Button variant="subtle" onClick={() => setConfirm(null)}>
              {t('action.cancel')}
            </Button>
            <Button type="submit" loading={pending} disabled={!rename.trim()}>
              {t('combat.rename')}
            </Button>
          </Group>
        </form>
      </Modal>
    </Stack>
  )
}

/** RYT-150: the turn key that clears confirmed health changes when the turn moves on. */
export function DmConsole(props: Parameters<typeof DmConsoleBody>[0]) {
  const encounter = props.state.encounter
  return (
    <TurnKey.Provider value={encounter ? turnKey(encounter.round, encounter.active_combatant) : ''}>
      <DmConsoleBody {...props} />
    </TurnKey.Provider>
  )
}
