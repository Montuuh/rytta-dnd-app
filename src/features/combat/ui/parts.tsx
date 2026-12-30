import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Alert, Button, Group, Loader, Portal, Text } from '@mantine/core'
import { Check, EyeOff, Radio, Sparkles, WifiOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import { signed } from '@/shared/lib/signed'
import { HealthTube } from '@/shared/ui/health-tube'
import { deathState, healthBand, type Combatant, type CombatErrorCode } from '../domain/combat'
import { useOnline } from './helpers'
import { BandMark } from './token'
import { TurnKey } from './turn-key'
import { HeartbeatGlyph } from '@/shared/ui/glyphs/drawings/heartbeat'
import { SkullGlyph } from '@/shared/ui/glyphs/drawings/skull'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'

/** The body of the topmost open dialog or drawer, if any (nested ones portal last). */
function topDialogBody() {
  const bodies = document.querySelectorAll<HTMLElement>('.mantine-Modal-body, .mantine-Drawer-body')
  return bodies[bodies.length - 1] ?? null
}

/** Floating errors leave after this long unless the pointer or focus is on them. */
const toastMs = 8_000

/**
 * Action errors are never silent. Inside an open dialog they appear next to its actions; inside a
 * drawer they stick to the visible part of the drawer, so the control that failed stays in view;
 * otherwise they float (top on tablets, above the turn bar and navigation on phones) and dismiss
 * themselves after a while.
 */
export function RunnerError({
  error,
  trigger = null,
  onClose,
  outside,
}: {
  error: CombatErrorCode | null
  /** The control that started the failed action. */
  trigger?: HTMLElement | null
  onClose: () => void
  /** How the screen says it when no dialog is open; by default it floats over the page. */
  outside?: ReactNode
}) {
  const { t } = useTranslation()
  // Resolved once per error: the dialog that was open when the write failed.
  const host = useMemo(() => (error ? topDialogBody() : null), [error])
  if (!error) return null
  const sticky = host?.matches('.mantine-Drawer-body') ?? false
  // Dismissing with the keyboard (or a tap on the close button) returns focus to that control.
  const dismiss = (alert: HTMLElement | null) => {
    const returnFocus = alert?.contains(document.activeElement) ?? false
    onClose()
    if (returnFocus && trigger?.isConnected) requestAnimationFrame(() => trigger.focus())
  }
  const alert = (
    <ErrorAlert sticky={sticky} trigger={trigger} onDismiss={dismiss}>
      {t(`combat.error.${error}`)}
    </ErrorAlert>
  )
  if (host)
    return (
      <Portal target={host}>
        <div className={`combat-inline-error${sticky ? ' is-sticky' : ''}`}>{alert}</div>
      </Portal>
    )
  if (outside !== undefined) return outside
  return (
    <Portal>
      <FloatingError onClose={onClose}>{alert}</FloatingError>
    </Portal>
  )
}

/** The alert itself. Placement work runs once per error (not on every poll re-render). */
export function ErrorAlert({
  sticky,
  trigger,
  onDismiss,
  children,
}: {
  sticky: boolean
  trigger: HTMLElement | null
  onDismiss: (alert: HTMLElement | null) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    if (!sticky) {
      node.scrollIntoView?.({ block: 'nearest' })
      return
    }
    // The sticky error must not cover the control that failed: reserve its height at the bottom
    // of the drawer's scroll area and bring that control into view above it, once.
    const scroller = node.closest<HTMLElement>('.mantine-Drawer-content')
    if (!scroller) return
    scroller.style.scrollPaddingBottom = `${node.offsetHeight + 24}px`
    if (trigger && scroller.contains(trigger)) trigger.scrollIntoView?.({ block: 'nearest' })
    return () => {
      scroller.style.scrollPaddingBottom = ''
    }
  }, [sticky, trigger])
  return (
    <Alert
      ref={ref}
      color="red"
      role="alert"
      withCloseButton
      closeButtonLabel={t('combat.close')}
      onClose={() => onDismiss(ref.current)}
      className="combat-alert"
    >
      {children}
    </Alert>
  )
}

/** Auto-dismisses; hovering, touching or focusing the toast pauses the countdown. */
function FloatingError({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const [paused, setPaused] = useState(false)
  // The parent re-renders on every poll; keep the timer independent of its callback identity.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (paused) return
    const timer = window.setTimeout(() => close.current(), toastMs)
    return () => window.clearTimeout(timer)
  }, [paused])
  return (
    <div
      className="combat-toast"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false)
      }}
    >
      {children}
    </div>
  )
}

/** Seconds since `since` (ms), refreshed every second on its own so the host does not re-render. */
export function Elapsed({ since, format }: { since: number; format: (seconds: number) => string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(tick)
  }, [])
  return <>{format(Math.max(0, Math.round((now - since) / 1000)))}</>
}

/**
 * Connection state of a combat screen. Stale data is said once: offline, the app shell already
 * shows its connection line (RYT-013), so this is a quiet "updated N s ago" and the retry (RYT-126 J4-13);
 * online but failing, it is the alert. Retry shows a busy state and, if it fails, a visible result.
 */
export function NetworkState({
  stale,
  connected,
  retry,
  updatedAt = 0,
}: {
  stale: boolean
  connected: boolean
  retry: () => unknown
  /** When the screen last got fresh data (ms), for "N s ago". */
  updatedAt?: number
}) {
  const { t } = useTranslation()
  const online = useOnline()
  const [attempt, setAttempt] = useState<'idle' | 'busy' | 'failed'>('idle')
  if (!stale && attempt !== 'idle') setAttempt('idle')
  const again = async () => {
    if (attempt === 'busy') return
    setAttempt('busy')
    const result = await retry()
    setAttempt(result === false ? 'failed' : 'idle')
  }
  if (stale) {
    const button = (
      <Button
        size="sm"
        variant="light"
        className="combat-retry"
        onClick={() => void again()}
        aria-disabled={attempt === 'busy' || undefined}
        leftSection={attempt === 'busy' ? <Loader size={14} color="currentColor" /> : null}
      >
        {attempt === 'busy' ? t('combat.network.retrying') : t('combat.network.retry')}
      </Button>
    )
    const result = attempt === 'failed' && (
      <Text size="sm" className="combat-stale-result" role="status">
        {t('combat.network.stillOffline')}
      </Text>
    )
    if (!online)
      return (
        <div className="combat-stale is-inline">
          <WifiOff size={18} aria-hidden="true" />
          <Text size="sm" fw={600}>
            {updatedAt > 0 ? (
              <>
                {/* Counting seconds must not be read out every second. */}
                <span aria-hidden="true">
                  <Elapsed
                    since={updatedAt}
                    format={(seconds) => t('combat.network.offline', { seconds })}
                  />
                </span>
                <span className="visually-hidden">{t('combat.network.offlineNow')}</span>
              </>
            ) : (
              t('combat.network.offlineNow')
            )}
          </Text>
          {button}
          {result}
        </div>
      )
    return (
      <Alert
        color="yellow"
        role="status"
        icon={<WifiOff size={18} aria-hidden="true" />}
        className="combat-stale"
      >
        <Group justify="space-between" gap="sm">
          <Text size="sm">{t('combat.network.stale')}</Text>
          {button}
        </Group>
        {result}
      </Alert>
    )
  }
  // Quiet polling is the normal fallback, not news: only a live link or a stale one is worth saying.
  if (!connected) return null
  return (
    <Text size="sm" c="dimmed" className="combat-live" role="status">
      <Radio size={14} aria-hidden="true" />
      {t('combat.network.live')}
    </Text>
  )
}

/**
 * Hit points. Exact numbers (the DM, the own character, teammates who share, revealed creatures) get
 * a tube with the numbers and the band word. Everyone else sees only the named band as a
 * seal and a word (RYT-043): no bar, so nothing looks more precise than it is. Never colour alone.
 */
export function HpMeter({
  combatant,
  compact = false,
  large = false,
}: {
  combatant: Combatant
  compact?: boolean
  large?: boolean
}) {
  const { t } = useTranslation()
  const band = healthBand(combatant)
  // RYT-150: the signed change of the last confirmed update (hit points and temporary ones
  // together), kept until the next change on this row or the next turn. Derived from server
  // state, so it never claims a change the server did not confirm; no animation.
  const turn = useContext(TurnKey)
  const total = combatant.hp ? combatant.hp.current + combatant.hp.temp : null
  const [seen, setSeen] = useState({ total, turn, delta: 0 })
  if (seen.total !== total || seen.turn !== turn) {
    const changed = seen.turn === turn && seen.total !== null && total !== null
    setSeen({ total, turn, delta: changed ? total - seen.total! : 0 })
  }
  if (band === null) return null
  // A defeated creature or a dead character says so in the status word itself (one word, icon +
  // text, full contrast) instead of "Down" plus a separate pill (RYT-042 F2).
  const word = combatant.defeated
    ? t(combatant.kind === 'character' ? 'combat.dead' : 'combat.defeated')
    : t(`combat.hp.${band}`)
  const hp = combatant.hp
  if (!hp) return <BandMark band={band} word={word} defeated={combatant.defeated} large={large} />
  const label = `${t('combat.hp.value', { current: hp.current, max: hp.max })}${
    hp.temp > 0 ? ` ${t('combat.hp.temp', { temp: hp.temp })}` : ''
  }`
  return (
    <div className="combat-hp">
      <HealthTube
        className="combat-hp-bar"
        current={hp.current}
        max={hp.max}
        temp={hp.temp}
        tone={combatant.defeated || band === 'unknown' ? 'down' : band}
        size={compact ? 'row' : 'card'}
      />
      <Text component="span" className="combat-hp-text">
        {combatant.defeated && (
          <SkullGlyph size={16} aria-hidden="true" className="combat-hp-icon" />
        )}
        {seen.delta !== 0 && (
          <span
            className={`combat-hp-delta ${seen.delta < 0 ? 'is-damage' : 'is-heal'}`}
            aria-hidden="true"
          >
            {signed(seen.delta)}
          </span>
        )}
        <span className="combat-hp-value">{label}</span>{' '}
        {/* The band phrase never splits; a narrow row wraps before the dot instead. */}
        <Text component="span" className="combat-hp-status">
          · {word}
        </Text>
      </Text>
    </div>
  )
}

export function ConditionBadges({
  combatant,
  limit,
  terms = false,
}: {
  combatant: Combatant
  limit?: number
  /** Conditions open their glossary definition (not inside another control). */
  terms?: boolean
}) {
  const { t } = useTranslation()
  const conditions = combatant.conditions ?? []
  if (conditions.length === 0 && !combatant.concentration) return null
  const shown = limit ? conditions.slice(0, limit) : conditions
  return (
    <div className="combat-badges">
      {combatant.concentration && (
        <span className="combat-badge">
          <WordGlyph icon={TargetGlyph} />
          {t('combat.concentration.on', { spell: combatant.concentration })}
        </span>
      )}
      {shown.map((key) => (
        <span key={key} className="combat-badge">
          <WordGlyph icon={conditionGlyphs[key]} />
          {terms ? (
            <GlossaryTerm id={glossaryIds.condition(key)}>{t(`srd.condition.${key}`)}</GlossaryTerm>
          ) : (
            t(`srd.condition.${key}`)
          )}
        </span>
      ))}
      {limit && conditions.length > limit && (
        <span className="combat-badge tabular">+{conditions.length - limit}</span>
      )}
    </div>
  )
}

export function StateBadge({
  combatant,
  notches = true,
}: {
  combatant: Combatant
  /** The detail has its own death save panel. */
  notches?: boolean
}): ReactNode {
  const { t } = useTranslation()
  // Defeat is carried by the hit point status word (HpMeter), not by a pill; stable, revived and
  // the dying notches are the death line (RYT-045).
  return (
    <>
      <DeathLine combatant={combatant} notches={notches} />
      {combatant.hidden && (
        <span className="combat-badge">
          <WordGlyph icon={EyeOff} />
          {t('combat.hidden')}
        </span>
      )}
    </>
  )
}

/**
 * Where a character at 0 hit points stands (RYT-045), readable by the whole table: stable and
 * revived as an icon and a word for everyone; while dying, the death save notches for those who see
 * the character's vitals (the DM, the own Player, teammates who share). Dead is the HpMeter word.
 */
export function DeathLine({
  combatant,
  notches = true,
}: {
  combatant: Combatant
  notches?: boolean
}): ReactNode {
  const { t } = useTranslation()
  const state = deathState(combatant)
  if (state === 'stable' || state === 'revived')
    return (
      <span className={`combat-death-line is-${state}`}>
        {state === 'stable' ? (
          <HeartbeatGlyph size={18} aria-hidden="true" />
        ) : (
          <Sparkles size={16} aria-hidden="true" />
        )}
        {t(state === 'stable' ? 'combat.stable' : 'combat.death.revived')}
      </span>
    )
  const saves = combatant.death_saves
  if (state !== 'dying' || !saves || !notches) return null
  const row = (count: number, kind: 'success' | 'failure') =>
    [0, 1, 2].map((index) => (
      <span
        key={index}
        className={`combat-notch is-${kind}${index < count ? ' is-filled' : ''}`}
        data-mark={index < count ? kind : 'empty'}
      >
        {index < count &&
          (kind === 'success' ? (
            <Check strokeWidth={4} aria-hidden="true" />
          ) : (
            <X strokeWidth={4} aria-hidden="true" />
          ))}
      </span>
    ))
  return (
    <span
      className="combat-death-notches"
      role="img"
      aria-label={t('combat.death.marks', {
        successes: saves.successes,
        failures: saves.failures,
      })}
    >
      <span>{row(saves.successes, 'success')}</span>
      <span>{row(saves.failures, 'failure')}</span>
    </span>
  )
}

export function Pips({ filled, total, label }: { filled: number; total: number; label: string }) {
  return (
    <span className="combat-pips" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={index < filled ? 'is-filled' : undefined} />
      ))}
    </span>
  )
}
