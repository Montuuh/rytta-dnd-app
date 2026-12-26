import { useEffect, useRef, useState } from 'react'
import {
  ActionIcon,
  Group,
  Loader,
  Stack,
  Text,
  Title,
  UnstyledButton,
  VisuallyHidden,
} from '@mantine/core'
import { ChevronsRight, EyeOff, Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TurnKey, turnKey } from './turn-key'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { NoteSlot } from '@/shared/ui/note-slot'
import { ReminderSlot } from '@/shared/ui/reminder-slot'
import {
  canEndTurn,
  canRollDeathSave,
  canEnterInitiative,
  deathState,
  initiativeProgress,
  initiativeTies,
  isHiddenTurn,
  nextUp,
  turnsUntil,
  type CombatState,
  type Combatant,
} from '../domain/combat'
import { useCampaign } from '@/features/campaigns'
import { CombatSummary } from './combat-summary'
import { DeathSaveTracker } from './death-saves'
import { useDeathSaveAnnouncements, useResuming, useRunner } from './helpers'
import { InitiativeEntry } from './initiative-entry'
import { InitiativeRail } from './initiative-rail'
import { OwnNews } from './own-news'
import { OwnStrip } from './own-strip'
import { NetworkState, Pips, RunnerError } from './parts'
import { RecentEvents } from './recent-events'
import { TableScreenLink } from './table-screen-link'
import { CombatantToken } from './token'
import { useOwnNews } from './use-own-news'
import { withMinus } from '@/shared/lib/signed'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'

/**
 * The table view (RYT-038, RYT-042): the one combat screen Players have, and the DM's default.
 * Large type for a shared screen. The DM and the shared screen get the table projection (as_table,
 * never DM secrets); a Player gets the own Player projection, whose only extra is the own
 * character. Its writes are the Player's own: initiative while it is collected (RYT-042), and on
 * the own turn the death save at 0 hit points and ending the turn (RYT-045). The server enforces
 * all three; the DM's table view never has them (the table projection has no own character).
 */
function TableDisplayBody({
  campaignId,
  state,
  stale,
  connected,
  retry,
  updatedAt = 0,
}: {
  campaignId: string
  state: CombatState
  stale: boolean
  connected: boolean
  retry: () => unknown
  /** When the state last arrived (ms): "offline for N s" and the "updating" cue after a wake-up. */
  updatedAt?: number
}) {
  const { t } = useTranslation()
  const isDm = useCampaign().role === 'dm'
  const encounter = state.encounter!
  const status = encounter.status
  const combatants = state.combatants
  const active = combatants.find((c) => c.is_active) ?? null
  const upNext = nextUp(combatants)
  const own = combatants.filter((c) => c.is_own)
  const ownInOrder = own.find((c) => c.in_turn_order) ?? null
  const until = ownInOrder ? turnsUntil(combatants, ownInOrder.id) : null
  const hiddenTurn = isHiddenTurn(encounter, combatants)
  const resuming = useResuming(updatedAt)
  const yours = status === 'active' && active?.is_own === true && !resuming
  const ownStrip = own.find((c) => c.hp) ?? null
  const ties = status === 'initiative' ? initiativeTies(combatants) : undefined
  const ownNews = useOwnNews(state)
  // RYT-126 J4-33: whoever owns the document title can prefix it on the own turn: the root carries
  // `data-own-turn` and a `rytta:own-turn` event announces each change.
  useEffect(() => {
    const root = document.documentElement
    root.toggleAttribute('data-own-turn', yours)
    window.dispatchEvent(new CustomEvent('rytta:own-turn', { detail: { yours } }))
    return () => {
      root.removeAttribute('data-own-turn')
      window.dispatchEvent(new CustomEvent('rytta:own-turn', { detail: { yours: false } }))
    }
  }, [yours])
  const { run, pending, error, trigger, clear } = useRunner(campaignId)
  const announcement = useTurnAnnouncement(state)
  const deathNews = useDeathSaveAnnouncements(state)
  // Ending the turn: a double tap inside one frame must not send twice (the server also refuses).
  const endLock = useRef(false)
  const [ending, setEnding] = useState(false)
  // Rows reopened over a saved total, and the last save to announce.
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set())
  const [saved, setSaved] = useState('')
  const entryOpen = (c: Combatant) =>
    canEnterInitiative(status, c) && (c.initiative === undefined || editing.has(c.id))
  const stopEditing = (id: string) =>
    setEditing((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
  // The target may only appear once the saved state is refetched.
  const focusLater = (selector: string, preventScroll = false, from?: Element | null) =>
    focusWhenReady(selector, { preventScroll, ...(from !== undefined && { from }) })
  const progress = initiativeProgress(combatants)
  return (
    <Stack gap="lg" className={`combat-table-view${yours ? ' is-your-turn' : ''}`}>
      <OwnNews news={ownNews.news} dismiss={ownNews.dismiss} />
      <VisuallyHidden aria-live="polite">{announcement.text}</VisuallyHidden>
      <VisuallyHidden aria-live="polite">{saved}</VisuallyHidden>
      <VisuallyHidden aria-live="polite">{deathNews}</VisuallyHidden>
      <header className="combat-table-head">
        <div>
          <Title order={1} className="combat-table-title">
            {encounter.name}
          </Title>
          <Group gap="sm" mt={4}>
            <Text fw={700} className="combat-table-round">
              {status === 'active'
                ? t('combat.round', { round: encounter.round })
                : t(`combat.status.${status}`)}
            </Text>
            {status !== 'ended' && (
              <NetworkState
                stale={stale}
                connected={connected}
                retry={retry}
                updatedAt={updatedAt}
              />
            )}
          </Group>
        </div>
        <div className="combat-table-tools">
          <NoteSlot place="head" />
          {(status === 'active' || status === 'initiative') &&
            // RYT-131: every member opens the same chrome-less table screen from here.
            // (the DM has it in the bar above both views).
            !isDm && <TableScreenLink campaignId={campaignId} />}
        </div>
      </header>
      <RunnerError error={error} trigger={trigger} onClose={clear} />

      {status === 'initiative' && (
        <div className="combat-table-now is-rolling" role="status">
          <div>
            <Text className="combat-table-label">{t('combat.table.rolling')}</Text>
            <Text className="combat-table-active">
              {t('combat.table.ready', { ready: progress.ready, total: progress.total })}
            </Text>
          </div>
          {/* The count above already says it; the pips repeat it visually. */}
          <div aria-hidden="true">
            <Pips filled={progress.ready} total={progress.total} label="" />
          </div>
        </div>
      )}

      {status === 'active' && resuming && (
        // RYT-126 J4-27: the phone just woke up; what was on screen is the old state.
        <div className="combat-table-now is-updating" role="status">
          <Loader size={28} color="currentColor" />
          <Text className="combat-table-active">{t('combat.turn.updating')}</Text>
        </div>
      )}

      {status === 'active' && !resuming && hiddenTurn && (
        // RYT-126 J4-06: the creature acting is hidden from this viewer. No guess at who is next,
        // no countdown: only that a turn is running out of sight.
        <div className="combat-table-now is-hidden-turn">
          <div className="combat-table-actor">
            <div className="combat-table-actor-grid is-text">
              <Text className="combat-table-label">{t('combat.turn.now')}</Text>
              <Text className="combat-table-active">
                <EyeOff size={28} aria-hidden="true" className="combat-hidden-icon" />
                {t('combat.turn.hidden')}
              </Text>
            </div>
          </div>
          <Text className="combat-table-help">{t('combat.turn.hiddenHelp')}</Text>
          {ownStrip && <OwnStrip combatant={ownStrip} effects={state.effects} />}
          {ownInOrder && <ReminderSlot place="turn" />}
        </div>
      )}

      {status === 'active' && !resuming && !hiddenTurn && (
        // The Player's own status is the dominant line (RYT-042 F3): on the own turn "Your turn!"
        // replaces the (already known) own name at display size; while waiting, the countdown
        // has its own full-width band, not a line under "Up next".
        <div className={`combat-table-now${yours ? ' is-yours' : ''}`}>
          {/* Token, label and name share one grid: when the name needs the full width (large
              text, narrow banner) it moves under them and the token stays by the label (F7). */}
          <div className="combat-table-actor">
            <div className="combat-table-actor-grid">
              {active && <CombatantToken combatant={active} viewable />}
              <Text className="combat-table-label">{t('combat.turn.now')}</Text>
              <Text
                className="combat-table-active"
                data-long={(active?.name.length ?? 0) > 16 || undefined}
              >
                {yours ? t('combat.turn.yours') : (active?.name ?? '—')}
              </Text>
            </div>
          </div>
          {yours && active ? (
            // RYT-045: on the own turn, "Up next" becomes the hand-off itself. A character at 0 hit
            // points gets the death save first: the hand-off follows the tracks (DOM and visual
            // order) and stays secondary until this round's roll is recorded (review F1).
            <>
              {deathState(active) !== null && (
                <div className="combat-table-saves">
                  <DeathSaveTracker
                    state={state}
                    combatant={active}
                    run={run}
                    pending={pending}
                    stale={stale}
                    afterRoll={() => focusLater('#combat-end-turn')}
                  />
                </div>
              )}
              {canEndTurn(status, active) && (
                <EndTurn
                  upNext={upNext}
                  secondary={canRollDeathSave(state, active)}
                  disabled={pending || stale}
                  pending={ending}
                  end={async () => {
                    if (endLock.current || pending || stale) return
                    endLock.current = true
                    setEnding(true)
                    const ok = await run({
                      kind: 'turn',
                      encounterId: encounter.id,
                      direction: 1,
                      expected: encounter.active_combatant ?? null,
                    })
                    endLock.current = false
                    setEnding(false)
                    // The control leaves with the turn; the order's heading takes focus.
                    if (ok) focusLater('#combat-table-order')
                  }}
                />
              )}
            </>
          ) : (
            <div className="combat-table-actor is-next">
              <div className="combat-table-actor-grid">
                {upNext && <CombatantToken combatant={upNext} showActive={false} viewable />}
                <Text className="combat-table-label">{t('combat.turn.upNext')}</Text>
                <Text
                  className="combat-table-next"
                  data-long={(upNext?.name.length ?? 0) > 16 || undefined}
                >
                  {upNext?.name ?? '—'}
                </Text>
              </div>
            </div>
          )}
          {ownInOrder && !yours && until !== null && (
            <p className="combat-table-countdown">
              <HourglassGlyph size={28} aria-hidden="true" />
              <span>{t('combat.turn.in', { count: until })}</span>
            </p>
          )}
          {ownStrip && <OwnStrip combatant={ownStrip} effects={state.effects} />}
          {ownInOrder && !yours && <ReminderSlot place="turn" />}
        </div>
      )}

      {status !== 'ended' && <RecentEvents events={state.events} />}

      {status === 'ended' ? (
        <CombatSummary encounter={encounter} combatants={combatants} large />
      ) : (
        <section aria-labelledby="combat-table-order">
          <Title order={2} id="combat-table-order" className="combat-section-title" tabIndex={-1}>
            {t('combat.order.title')}
          </Title>
          <InitiativeRail
            combatants={combatants}
            mode={{ kind: 'read' }}
            ties={ties}
            flash={ownNews.flash}
            large
            rowAction={(c) =>
              canEnterInitiative(status, c) && !entryOpen(c) ? (
                <ActionIcon
                  variant="subtle"
                  size={44}
                  id={`initiative-edit-${c.id}`}
                  aria-label={t('combat.initiative.edit', { name: c.name })}
                  onClick={() => {
                    setEditing((current) => new Set(current).add(c.id))
                    // The entry scrolls itself fully into view when it opens.
                    focusLater(`[data-entry-for="${c.id}"] h3`, true)
                  }}
                >
                  <Pencil size={20} aria-hidden="true" />
                </ActionIcon>
              ) : null
            }
            rowExtra={(c) =>
              entryOpen(c) ? (
                <InitiativeEntry
                  campaignId={campaignId}
                  combatant={c}
                  encounterId={encounter.id}
                  editing={c.initiative !== undefined}
                  pending={pending}
                  cancel={() => {
                    stopEditing(c.id)
                    focusLater(`#initiative-edit-${c.id}`)
                  }}
                  save={async (total, bonus) => {
                    // Whoever moves focus elsewhere during the save keeps it there.
                    const from = document.activeElement
                    if (await run({ kind: 'initiative', combatantId: c.id, total, bonus })) {
                      stopEditing(c.id)
                      setSaved(
                        t('combat.initiative.savedValue', {
                          name: c.name,
                          total: withMinus(total),
                        }),
                      )
                      // While initiative is collected the row keeps a way back in; later it
                      // has none, so the order's heading takes focus.
                      focusLater(
                        status === 'initiative'
                          ? `#initiative-edit-${c.id}`
                          : '#combat-table-order',
                        false,
                        from,
                      )
                    }
                  }}
                />
              ) : null
            }
          />
        </section>
      )}
    </Stack>
  )
}

/**
 * RYT-045: the Player hands the turn on. A wide, heavy tile at the foot of the "Your turn!" banner
 * (the side column on tablets) that names who acts next, readable and reachable from the table.
 * No confirmation: the server takes the expected active combatant, so a repeated tap never moves
 * the turn twice, and the DM can move it back from the console. While this round's death save is
 * still to roll, the key is the outlined secondary one (still enabled) so the roll leads.
 */
function EndTurn({
  upNext,
  secondary,
  disabled,
  pending,
  end,
}: {
  upNext: Combatant | null
  secondary: boolean
  disabled: boolean
  pending: boolean
  end: () => void
}) {
  const { t } = useTranslation()
  return (
    <UnstyledButton
      id="combat-end-turn"
      className="combat-handoff"
      data-emphasis={secondary ? 'secondary' : 'primary'}
      // aria-disabled keeps focus on the control while the turn is being passed.
      aria-disabled={disabled || undefined}
      aria-busy={pending || undefined}
      onClick={() => {
        if (!disabled) end()
      }}
    >
      <span className="combat-handoff-label">{t('combat.turn.end')}</span>
      {upNext && (
        <span className="combat-handoff-next">
          <CombatantToken combatant={upNext} showActive={false} size={32} />
          <span>{t('combat.turn.handoff', { name: upNext.name })}</span>
        </span>
      )}
      <span className="combat-handoff-icon" aria-hidden="true">
        {pending ? <Loader size={22} color="currentColor" /> : <ChevronsRight size={30} />}
      </span>
      {pending && <VisuallyHidden>{t('combat.turn.ending')}</VisuallyHidden>}
    </UnstyledButton>
  )
}

/** Announces turn changes to assistive tech and buzzes the device on the Player's own turn. */
function useTurnAnnouncement(state: CombatState) {
  const { t } = useTranslation()
  const encounter = state.encounter
  const activeId = encounter?.status === 'active' ? (encounter.active_combatant ?? null) : null
  const [seen, setSeen] = useState(activeId)
  const [message, setMessage] = useState({ text: '', yours: false, turn: 0 })
  if (seen !== activeId) {
    setSeen(activeId)
    const active = state.combatants.find((c) => c.id === activeId)
    // The first state after mounting is not a change; only later turns are announced.
    if (active && seen !== null && encounter) {
      const yours = active.is_own
      setMessage((previous) => ({
        text: yours
          ? t('combat.turn.announceYours', { name: active.name, round: encounter.round })
          : t('combat.turn.announce', { name: active.name, round: encounter.round }),
        yours,
        turn: previous.turn + 1,
      }))
    }
  }
  useEffect(() => {
    if (message.yours && 'vibrate' in navigator) navigator.vibrate?.([120, 60, 120])
  }, [message])
  return message
}

/** RYT-150: the turn key that clears confirmed health changes when the turn moves on. */
export function TableDisplay(props: Parameters<typeof TableDisplayBody>[0]) {
  const encounter = props.state.encounter
  return (
    <TurnKey.Provider value={encounter ? turnKey(encounter.round, encounter.active_combatant) : ''}>
      <TableDisplayBody {...props} />
    </TurnKey.Provider>
  )
}
