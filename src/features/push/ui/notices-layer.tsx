import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Loader, UnstyledButton } from '@mantine/core'
import { Bell, BellOff, BellRing } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoticeSwitch } from '@/shared/api/push-functions'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusLost } from '@/shared/ui/focus-lost'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { ReminderSlotContext, type ReminderPlace } from '@/shared/ui/reminder-slot-context'
import { usePush } from '../api'
import type { PushState } from '../domain/state'
import { eveReminder } from './eve'
import { elsewhere, lineLook, type LineLook } from './line-look'
import { useDeviceWords } from './use-device-words'
import './push.css'

const InstallSheet = lazyPart(() =>
  import('./install-sheet').then((module) => ({ default: module.InstallSheet })),
)

type Offered = Extract<NoticeSwitch, 'turn' | 'next'>

const controlOf = (kind: Offered) => () =>
  document.querySelector<HTMLElement>(`[data-notice-line="${kind}"] button`)

/**
 * RYT-264 (A3, A4): the offers of a notice, drawn in the slots that a fight and the next session
 * keep for them. `on` is false for whoever has nothing to be told there: a DM, or the DM's Player
 * view. `at` names the visit: what was just turned on, or refused, is said until it changes.
 */
export function NoticesLayer({
  on,
  at,
  openSettings,
  children,
}: {
  on: boolean
  at: string
  /** Opens Ajustes at a notice; `back` says where the keyboard returns. */
  openSettings: (kind: NoticeSwitch, back: () => HTMLElement | null) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [visit, setVisit] = useState<{ at: string; asked: readonly Offered[] }>({ at, asked: [] })
  if (visit.at !== at) setVisit({ at, asked: [] })
  const [sheet, setSheet] = useState<{ kind: Offered; open: boolean } | null>(null)
  const [keyboard] = useState(keyboardHeld)
  const settings = useRef(openSettings)
  useEffect(() => {
    settings.current = openSettings
  })

  const { asked } = visit
  const ask = useCallback(
    (kind: Offered) =>
      setVisit((now) => (now.asked.includes(kind) ? now : { ...now, asked: [...now.asked, kind] })),
    [],
  )
  const draw = useMemo(() => {
    if (!on) return null
    const line = (kind: Offered, done: string) => (
      <Offer
        kind={kind}
        done={done}
        asked={asked.includes(kind)}
        keyboard={keyboard}
        onAsk={() => ask(kind)}
        onInstall={() => setSheet({ kind, open: true })}
        onSettings={() => settings.current(kind, controlOf(kind))}
      />
    )
    return (place: ReminderPlace) => {
      if (place.place === 'turn') return line('turn', t('notices.turn.done'))
      const eve = place.going === false ? null : eveReminder(place)
      if (eve === null) return null
      return (
        <Until key={eve} at={eve}>
          {line('next', t(place.going ? 'notices.next.done' : 'notices.next.doneIf'))}
        </Until>
      )
    }
  }, [on, asked, ask, keyboard, t])

  return (
    <ReminderSlotContext.Provider value={draw}>
      {children}
      {sheet && (
        <PartBoundary
          look="sheet"
          name={t('notices.install.title')}
          onClose={() => {
            controlOf(sheet.kind)()?.focus()
            setSheet(null)
          }}
        >
          <Suspense fallback={null}>
            <InstallSheet
              open={sheet.open}
              last={t('notices.install.openHelp', { offer: t(`notices.${sheet.kind}.offer`) })}
              onClose={() => setSheet((now) => now && { ...now, open: false })}
              onClosed={() => setSheet(null)}
              finalFocus={controlOf(sheet.kind)}
            />
          </Suspense>
        </PartBoundary>
      )}
    </ReminderSlotContext.Provider>
  )
}

/** The line had the keyboard when its card was drawn again: the new one takes it. */
function keyboardHeld() {
  let held: Offered | null = null
  return {
    leave(kind: Offered) {
      held = kind
      requestAnimationFrame(() => {
        held = null
        // Nobody took it: the turn came, or the signal went. Never onto a control that acts.
        if (focusLost()) document.getElementById('main-content')?.focus({ preventScroll: true })
      })
    },
    take(kind: Offered) {
      const mine = held === kind
      held = null
      return mine
    },
  }
}

/** Draws until a moment comes: afterwards the reminder has already left. */
function Until({ at, children }: { at: number; children: ReactNode }) {
  const [past, setPast] = useState(() => Date.now() >= at)
  useEffect(() => {
    if (past) return
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      const left = at - Date.now()
      // In steps: a phone that slept does not count the time it was asleep.
      timer = setTimeout(() => (Date.now() >= at ? setPast(true) : look()), Math.min(left, 60_000))
    }
    look()
    return () => clearTimeout(timer)
  }, [at, past])
  return past ? null : children
}

type OfferProps = {
  kind: Offered
  /** What it says once it is on. */
  done: string
  asked: boolean
  keyboard: ReturnType<typeof keyboardHeld>
  onAsk: () => void
  onInstall: () => void
  onSettings: () => void
}

function Offer(props: OfferProps) {
  const { kind, asked } = props
  const { state, turnOn } = usePush(kind)
  const [steady, setSteady] = useState<PushState>(state)
  const kept = elsewhere(state, steady, asked)
  if (!kept && steady !== state) setSteady(state)
  const shown = kept ? steady : state
  const look = lineLook(shown, asked)
  return look && <Line {...props} look={look} state={shown} turnOn={turnOn} />
}

function Line({
  kind,
  done,
  keyboard,
  look,
  state,
  turnOn,
  onAsk,
  onInstall,
  onSettings,
}: OfferProps & { look: LineLook; state: PushState; turnOn: () => Promise<void> }) {
  const { t } = useTranslation()
  const words = useDeviceWords()
  const line = useRef<HTMLDivElement>(null)
  const touched = useRef(false)

  // What was touched goes with each step: the keyboard follows to the control that took its place.
  useLayoutEffect(() => {
    if (touched.current && focusLost())
      line.current?.querySelector('button')?.focus({ preventScroll: true })
    if (look !== 'working') touched.current = false
  }, [look])

  useLayoutEffect(() => {
    const drawn = line.current
    if (keyboard.take(kind)) drawn?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      if (drawn?.contains(document.activeElement)) keyboard.leave(kind)
    }
  }, [kind, keyboard])

  const start = () => {
    if (look === 'working') return
    if (state.at === 'install') return onInstall()
    touched.current = true
    // Before anything else: the phone only asks straight from the tap.
    void turnOn()
    onAsk()
  }

  return (
    <div ref={line} className="notice-line" data-notice-line={kind} data-look={look}>
      {(look === 'offer' || look === 'working') && (
        <UnstyledButton
          className="quiet-word notice-offer"
          aria-disabled={look === 'working' || undefined}
          aria-busy={look === 'working' || undefined}
          aria-haspopup={state.at === 'install' ? 'dialog' : undefined}
          onClick={start}
        >
          <span className="notice-icon" aria-hidden="true">
            {look === 'working' ? <Loader size={20} color="currentColor" /> : <Bell size={20} />}
          </span>
          {t(`notices.${kind}.offer`)}
        </UnstyledButton>
      )}
      {/* Always here, so what it comes to say is read out. */}
      <div className="notice-said" role="status">
        {look === 'on' && (
          <>
            <BellRing size={20} aria-hidden="true" />
            <span>{done}</span>
          </>
        )}
        {look === 'refused' && (
          <>
            <BellOff size={20} aria-hidden="true" />
            <span>{t('notices.refused.short')}</span>
          </>
        )}
      </div>
      {state.at === 'error' && (
        <>
          <p className="notice-said is-error" role="alert">
            {words.failed[state.why]}
          </p>
          <UnstyledButton className="quiet-word notice-action" onClick={start}>
            {t('common.retry')}
          </UnstyledButton>
        </>
      )}
      {look === 'on' && (
        <UnstyledButton
          className="quiet-word notice-action"
          aria-label={t('notices.changeLabel')}
          aria-haspopup="dialog"
          onClick={onSettings}
        >
          {t('notices.change')}
        </UnstyledButton>
      )}
      {look === 'refused' && (
        <UnstyledButton
          className="quiet-word notice-action"
          aria-haspopup="dialog"
          onClick={onSettings}
        >
          {t('notices.refused.how')}
        </UnstyledButton>
      )}
    </div>
  )
}
