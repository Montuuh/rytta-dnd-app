import { useEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Minus,
  Play,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { withMinus } from '@/shared/lib/signed'
import { tabRow } from '@/shared/ui/tab-row'
import { Modal } from '@/shared/ui/overlays'
import { HealthTube } from '@/shared/ui/health-tube'
import { DiceGlyph } from '@/shared/ui/glyphs/drawings/dice'
import {
  healthBand,
  initiativeProgress,
  isLive,
  missingInitiative,
  nextUp,
  type CombatState,
  type Combatant,
  type Encounter,
  type HpMode,
} from '../domain/combat'
import { AmountDialog } from './amount-dialog'
import { appliedText } from './applied-text'
import { CombatantDetail, ConditionPicker } from './combatant-detail'
import type { Run } from './helpers'
import { ConditionBadges, HpMeter } from './parts'
import { CombatantToken } from './token'
import './map-fight.css'

// RYT-281: the fight on the DM's map. Whose turn it is, the order and one creature's health are read and
// changed without leaving the board; every write is the one the combat console sends.

/** The hit points of the DM's projection as a tube; nothing for a lair or a combatant without them. */
export function CombatantTube({
  combatant,
  size = 'line',
}: {
  combatant: Combatant
  size?: 'line' | 'row' | 'card'
}) {
  const band = healthBand(combatant)
  if (!combatant.hp || band === null) return null
  return (
    <HealthTube
      current={combatant.hp.current}
      max={combatant.hp.max}
      temp={combatant.hp.temp}
      tone={combatant.defeated || band === 'unknown' ? 'down' : band}
      size={size}
    />
  )
}

/** A name whose number is never cut: it is what tells one goblin from another. */
function NameWithNumber({ name }: { name: string }) {
  const [, head, tail] = /^(.*\S)\s+(\d{1,4})$/u.exec(name) ?? [null, name, null]
  return (
    <span className="map-order-name">
      <span className="map-order-word">{head}</span>
      {tail && <span className="map-order-tail">{tail}</span>}
    </span>
  )
}

/** The order of the fight as a row of faces: a tap finds that creature on the map. */
export function MapOrder({
  combatants,
  selectedId,
  onPick,
}: {
  combatants: readonly Combatant[]
  selectedId: string | null
  /** `byKey`: from the keyboard, so focus goes on to what it opens. */
  onPick: (combatant: Combatant, byKey: boolean) => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLOListElement>(null)
  const still = useReducedMotion()
  const activeId = combatants.find((c) => c.is_active)?.id
  // Whoever acts stays in sight as the turn moves; the row scrolls, never the page.
  useEffect(() => {
    const row = list.current
    const face = row?.querySelector<HTMLElement>('[aria-current="true"]')?.parentElement
    if (!row || !face) return
    row.scrollTo({
      left: face.offsetLeft - (row.clientWidth - face.clientWidth) / 2,
      behavior: still ? 'auto' : 'smooth',
    })
  }, [activeId, still])
  return (
    <ol className="map-order" ref={list} aria-label={t('combat.order.title')}>
      {combatants.map((c) => {
        const down = c.defeated || c.hp_band === 'down'
        const words = [
          c.name,
          c.is_active ? t('combat.turn.current') : '',
          down ? t(c.kind === 'character' ? 'combat.dead' : 'combat.defeated') : '',
          c.hp && !down ? t('combat.hp.value', { current: c.hp.current, max: c.hp.max }) : '',
          c.hidden ? t('tabletop.token.hidden') : '',
        ]
        return (
          <li key={c.id}>
            <button
              type="button"
              className="map-order-face"
              aria-current={c.is_active ? 'true' : undefined}
              aria-pressed={selectedId === c.id}
              data-down={down || undefined}
              data-hidden={c.hidden || undefined}
              aria-label={words.filter(Boolean).join(', ')}
              onClick={(event) => onPick(c, event.detail === 0)}
            >
              <CombatantToken combatant={c} size={c.is_active ? 44 : 36} />
              <CombatantTube combatant={c} />
              <NameWithNumber name={c.name} />
              {c.hidden && <EyeOff className="map-order-hidden" size={14} aria-hidden="true" />}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** The turn under the DM's thumb: who acts, who follows, and the one key that moves it on. */
export function MapTurnBar({
  encounter,
  combatants,
  run,
  pending,
  onShowActive,
}: {
  encounter: Encounter
  combatants: readonly Combatant[]
  run: Run
  pending: boolean
  onShowActive: (combatant: Combatant) => void
}) {
  const { t } = useTranslation()
  const active = combatants.find((c) => c.is_active) ?? null
  const next = nextUp(combatants)
  const missing = missingInitiative(combatants)
  const progress = initiativeProgress(combatants)
  const first = encounter.round <= 1 && combatants.find((c) => c.in_turn_order)?.is_active === true
  // A hit on its way does not hold the turn, which goes after it; two quick taps still move one turn.
  const [turning, setTurning] = useState(false)
  const turn = async (direction: 1 | -1) => {
    setTurning(true)
    await run({
      kind: 'turn',
      encounterId: encounter.id,
      direction,
      expected: encounter.active_combatant ?? null,
    })
    setTurning(false)
  }
  if (encounter.status === 'active')
    return (
      <div className="map-turn" role="region" aria-label={t('combat.turn.bar')}>
        <button
          type="button"
          className="map-turn-back"
          aria-label={t('combat.turn.prev')}
          aria-disabled={turning || first || undefined}
          onClick={() => {
            if (!turning && !first) void turn(-1)
          }}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="map-turn-now"
          disabled={!active}
          onClick={() => active && onShowActive(active)}
        >
          <span className="map-turn-round">
            {t('combat.round', { round: encounter.round })}
            {next && (
              <span className="map-turn-then">{t('tabletop.fight.then', { name: next.name })}</span>
            )}
          </span>
          <span className="map-turn-name">{active?.name ?? '—'}</span>
        </button>
        <Button
          className="map-turn-next"
          rightSection={<ChevronRight size={20} aria-hidden="true" />}
          aria-label={t('combat.turn.next')}
          aria-disabled={turning || undefined}
          data-disabled={turning || undefined}
          onClick={() => {
            if (!turning) void turn(1)
          }}
        >
          <span className="map-turn-long">{t('combat.turn.next')}</span>
          <span className="map-turn-short">{t('combat.turn.nextShort')}</span>
        </Button>
      </div>
    )
  if (encounter.status === 'ended') return null
  const draft = encounter.status === 'draft'
  return (
    <div className="map-turn is-before" role="region" aria-label={t('combat.turn.bar')}>
      <span className="map-turn-now">
        <span className="map-turn-round">
          {draft
            ? t('tabletop.fight.ready', { count: combatants.length })
            : t('tabletop.fight.initiative', progress)}
        </span>
        <span className="map-turn-name">{encounter.name}</span>
      </span>
      {!draft && missing.some((c) => c.kind !== 'character') && (
        <Button
          variant="default"
          leftSection={<DiceGlyph size={18} aria-hidden="true" />}
          disabled={pending}
          onClick={() => void run({ kind: 'roll', encounterId: encounter.id })}
        >
          {t('combat.flow.rollNpcs')}
        </Button>
      )}
      <Button
        className="map-turn-next"
        leftSection={
          draft ? <DiceGlyph size={18} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />
        }
        disabled={pending || combatants.length === 0}
        onClick={() =>
          void run({
            kind: 'status',
            encounterId: encounter.id,
            status: draft ? 'initiative' : 'active',
          })
        }
      >
        {t(draft ? 'combat.flow.askInitiative' : 'combat.flow.start')}
      </Button>
    </div>
  )
}

export interface MapHit {
  mode: HpMode
  hits: { combatant_id: string; amount: number }[]
  /** One sentence for the notice and for assistive technology. */
  said: string
}

/** Damage, healing or temporary points for the creatures of the map, one or all that an area reaches. */
export function MapAmount({
  targets,
  encounterId,
  run,
  pending,
  mode = 'damage',
  onApplied,
  onClose,
}: {
  targets: Combatant[]
  encounterId: string
  run: Run
  pending: boolean
  mode?: HpMode
  onApplied: (hit: MapHit) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <AmountDialog
      targets={targets}
      initialMode={mode}
      pending={pending}
      targetUnavailable={!targets.length || targets.some((c) => !c.can_act)}
      close={onClose}
      apply={async (chosen, hits) => {
        if (!(await run({ kind: 'hp', encounterId, mode: chosen, hits }))) return
        onApplied({ mode: chosen, hits, said: appliedText(t, chosen, hits, targets) })
        onClose()
      }}
    />
  )
}

const quick = [1, 5, 10] as const

/** One creature beside its token: health, a hit, its conditions and whether the table sees it. */
export function MapCombatCard({
  combatant,
  encounter,
  run,
  pending,
  busyHiding,
  onApplied,
  onHide,
  onDetail,
  onClose,
}: {
  combatant: Combatant
  encounter: Encounter
  run: Run
  pending: boolean
  busyHiding: boolean
  onApplied: (hit: MapHit) => void
  onHide: (hidden: boolean) => void
  onDetail: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState<'amount' | 'conditions' | null>(null)
  const live = isLive(encounter.status)
  const canAct = live && combatant.can_act && combatant.kind !== 'lair'
  // Taps add up while a hit is on its way, and go together after it: none is lost.
  const owed = useRef(0)
  const sending = useRef(false)
  const [waiting, setWaiting] = useState(0)
  const hit = async (amount: number) => {
    owed.current += amount
    setWaiting(owed.current)
    if (sending.current) return
    sending.current = true
    while (owed.current > 0) {
      const hits = [{ combatant_id: combatant.id, amount: owed.current }]
      owed.current = 0
      const done = await run({ kind: 'hp', encounterId: encounter.id, mode: 'damage', hits })
      setWaiting(owed.current)
      if (!done) break
      onApplied({ mode: 'damage', hits, said: appliedText(t, 'damage', hits, [combatant]) })
    }
    owed.current = 0
    sending.current = false
    setWaiting(0)
  }
  return (
    <section className="map-card" aria-labelledby={`map-card-${combatant.id}`}>
      <header className="map-card-head">
        <h2 id={`map-card-${combatant.id}`} className="map-card-name" tabIndex={-1}>
          {combatant.name}
        </h2>
        {waiting > 0 && (
          <span className="map-card-owed" aria-hidden="true">
            {withMinus(-waiting)}
          </span>
        )}
        {combatant.armor_class !== undefined && (
          <span className="map-card-ac">{t('combat.ac', { value: combatant.armor_class })}</span>
        )}
        <button
          type="button"
          className="map-card-close"
          onClick={onClose}
          aria-label={t('tabletop.inspector.close')}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <HpMeter combatant={combatant} />
      {(combatant.conditions?.length || combatant.concentration) && (
        <ConditionBadges combatant={combatant} />
      )}
      {canAct && (
        <div
          ref={tabRow}
          className="key-strip map-card-keys"
          data-grow
          role="group"
          aria-label={t('sheet.damage')}
        >
          {quick.map((amount) => (
            <button
              key={amount}
              type="button"
              aria-label={t('tabletop.fight.hit', { count: amount, name: combatant.name })}
              onClick={() => void hit(amount)}
            >
              <Minus size={14} aria-hidden="true" />
              {amount}
            </button>
          ))}
          <button
            type="button"
            aria-label={t('tabletop.fight.amountOf', { name: combatant.name })}
            onClick={() => setAsking('amount')}
          >
            {t('tabletop.fight.amount')}
          </button>
        </div>
      )}
      <div
        ref={tabRow}
        className="key-strip map-card-keys"
        data-grow
        role="group"
        aria-label={combatant.name}
      >
        {canAct && combatant.conditions !== undefined && (
          <button type="button" onClick={() => setAsking('conditions')}>
            {t('combat.conditions')}
          </button>
        )}
        {combatant.kind !== 'lair' && encounter.status !== 'ended' && (
          <button
            type="button"
            aria-pressed={Boolean(combatant.hidden)}
            aria-disabled={busyHiding || undefined}
            onClick={() => {
              if (!busyHiding) onHide(!combatant.hidden)
            }}
          >
            {combatant.hidden ? (
              <Eye size={18} aria-hidden="true" />
            ) : (
              <EyeOff size={18} aria-hidden="true" />
            )}
            {t(combatant.hidden ? 'tabletop.fight.show' : 'tabletop.fight.hide')}
          </button>
        )}
        <button type="button" onClick={onDetail}>
          <SlidersHorizontal size={18} aria-hidden="true" />
          {t('combat.detail.title')}
        </button>
      </div>
      {asking === 'amount' && canAct && (
        <MapAmount
          targets={[combatant]}
          encounterId={encounter.id}
          run={run}
          pending={pending}
          onApplied={onApplied}
          onClose={() => setAsking(null)}
        />
      )}
      <Modal
        opened={asking === 'conditions' && canAct}
        onClose={() => setAsking(null)}
        title={t('combat.target.condition', { name: combatant.name })}
        closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
      >
        <ConditionPicker combatant={combatant} run={run} pending={pending} />
      </Modal>
    </section>
  )
}

/** Everything the console shows of one combatant, for the panel beside the map. */
export function MapCombatantDetail({
  combatant,
  state,
  run,
  pending,
}: {
  combatant: Combatant
  state: CombatState & { encounter: Encounter }
  run: Run
  pending: boolean
}) {
  return (
    <CombatantDetail
      key={combatant.id}
      encounterId={state.encounter.id}
      status={state.encounter.status}
      combatant={combatant}
      combatants={state.combatants}
      effects={state.effects}
      dm
      activeId={state.encounter.active_combatant ?? null}
      run={run}
      pending={pending}
    />
  )
}
