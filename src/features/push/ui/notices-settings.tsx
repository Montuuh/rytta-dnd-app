import { Suspense, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Loader, Switch, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { BellOff, CalendarDays, Moon, SmartphoneNfc, UserRoundPlus, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoticeSwitch } from '@/shared/api/push-functions'
import { lazyPart } from '@/shared/lib/failed-parts'
import { focusLost } from '@/shared/ui/focus-lost'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { usePushSettings } from '../api'
import { pushDevice } from '../data/device'
import { noticeSwitches } from '../domain/device'
import { useDeviceWords } from './use-device-words'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import '@/shared/ui/rows.css'
import './push.css'

const InstallSheet = lazyPart(() =>
  import('./install-sheet').then((module) => ({ default: module.InstallSheet })),
)

const icons = {
  turn: CrossedSwordsGlyph,
  gift: GiftGlyph,
  show: SmartphoneNfc,
  next: CalendarDays,
  join: UserRoundPlus,
}
type Change = { about: NoticeSwitch | 'mute'; on: boolean }

type Props = {
  /** Whether they are the DM of some campaign: only then somebody can ask them to join. */
  directs: boolean
  /** The notice they came to change, from its own line. */
  focus: NoticeSwitch | null
  onDialogChange?: (opened: boolean) => void
  /** The section around it, with this device's title. */
  frame: (title: string, content: ReactNode) => ReactNode
}

/** RYT-264 (A6): what this device tells, one switch per kind. Nothing while notices are closed. */
export function NoticesSettings({ frame, ...props }: Props) {
  const { title } = useDeviceWords()
  const settings = usePushSettings()
  return settings.state.at === 'hidden'
    ? null
    : frame(title, <Block {...props} settings={settings} />)
}

function Block({
  directs,
  focus,
  onDialogChange,
  settings: { state, device, set, mute },
}: Omit<Props, 'frame'> & { settings: ReturnType<typeof usePushSettings> }) {
  const { t } = useTranslation()
  const id = useId()
  const words = useDeviceWords()
  const block = useRef<HTMLDivElement>(null)
  /** The last change asked for here: what is drawn while it travels, and what failed. */
  const [last, setLast] = useState<Change | null>(null)
  const [sheet, setSheet] = useState<{ kind: NoticeSwitch; open: boolean } | null>(null)
  const follow = useRef<Change['about'] | null>(null)

  const find = (what: Change['about']) =>
    block.current?.querySelector<HTMLElement>(`[data-notice="${what}"]`) ?? null

  // Opened from a line of the page: the heading comes into view with its switch.
  useLayoutEffect(() => {
    if (focus) block.current?.closest('section')?.scrollIntoView({ block: 'start' })
  }, [focus])
  // "Reintentar" goes when it is pressed, and the switches when the phone refuses.
  useLayoutEffect(() => {
    if (!follow.current || !focusLost()) return
    const next = find(follow.current) ?? block.current
    next?.focus({ preventScroll: true })
    follow.current = null
  })

  const working = state.at === 'working'
  const still = working || state.at === 'offline'
  const isOn = (kind: NoticeSwitch) =>
    working && last?.about === kind ? last.on : (device?.switches[kind] ?? false)
  const change = (next: Change) => {
    if (still) return
    if (state.at === 'install') {
      if (next.about === 'mute') return
      setSheet({ kind: next.about, open: true })
      onDialogChange?.(true)
      return
    }
    follow.current = next.about
    // Before anything else: turning one on makes the phone ask, straight from the tap.
    void (next.about === 'mute' ? mute(next.on) : set(next.about, next.on))
    setLast(next)
  }

  const reason =
    state.at === 'unsupported'
      ? t(state.old ? 'notices.unsupportedOld' : 'notices.unsupported')
      : state.at === 'refused'
        ? t(
            pushDevice.snapshot().apple === 'installed'
              ? 'notices.refused.apple'
              : 'notices.refused.browser',
          )
        : null
  if (reason)
    return (
      <div
        ref={block}
        className="notice-settings"
        tabIndex={-1}
        data-autofocus={focus ? true : undefined}
      >
        <p className="notice-reason">
          <BellOff size={20} aria-hidden="true" />
          {reason}
        </p>
      </div>
    )

  const failure = (about: Change['about'] | null) =>
    state.at === 'error' &&
    (last?.about ?? null) === about && (
      <div className="notice-failure">
        <p className="notice-said is-error" role="alert">
          {words.failed[state.why]}
        </p>
        {last && (
          <UnstyledButton className="quiet-word notice-action" onClick={() => change(last)}>
            {t('common.retry')}
          </UnstyledButton>
        )}
      </div>
    )

  // One left on by somebody who no longer directs can still be turned off.
  const kinds = noticeSwitches.filter((kind) => kind !== 'join' || directs || isOn('join'))
  const anyOn = device !== null && Object.values(device.switches).some(Boolean)
  // The store says it again when the silence ends, with its own clock.
  const muted =
    device?.muted_until != null && Date.parse(device.muted_until) > pushDevice.snapshot().now
  const muting = working && last?.about === 'mute'
  return (
    <div ref={block} className="notice-settings" tabIndex={-1}>
      {state.at === 'offline' && (
        <p className="notice-reason" role="status">
          <WifiOff size={20} aria-hidden="true" />
          {t('notices.offline')}
        </p>
      )}
      {failure(null)}
      <ul className="rows notice-kinds">
        {kinds.map((kind) => {
          const Icon = icons[kind]
          return (
            <li key={kind}>
              <div className="notice-row" data-still={still || undefined}>
                <Switch
                  size="md"
                  labelPosition="left"
                  data-notice={kind}
                  data-autofocus={focus === kind ? true : undefined}
                  checked={isOn(kind)}
                  aria-disabled={still || undefined}
                  aria-label={t(`notices.kind.${kind}`)}
                  aria-describedby={kind === 'join' ? `${id}-join` : undefined}
                  thumbIcon={
                    working && last?.about === kind ? (
                      <Loader size={12} color="currentColor" />
                    ) : undefined
                  }
                  label={
                    <>
                      <Icon size={20} aria-hidden="true" />
                      <span>
                        <b>{t(`notices.kind.${kind}`)}</b>
                        {kind === 'join' && (
                          <small id={`${id}-join`}>{t('notices.kind.joinHelp')}</small>
                        )}
                      </span>
                    </>
                  }
                  onChange={() => change({ about: kind, on: !isOn(kind) })}
                />
              </div>
              {failure(kind)}
            </li>
          )
        })}
      </ul>
      {anyOn && (
        <UnstyledButton
          className="btn btn-leather notice-mute"
          data-notice="mute"
          aria-disabled={still || undefined}
          aria-busy={muting || undefined}
          data-muted={muted || undefined}
          onClick={() => change({ about: 'mute', on: !muted })}
        >
          <span className="notice-icon" aria-hidden="true">
            {muting ? <Loader size={20} color="currentColor" /> : <Moon size={20} />}
          </span>
          <span>
            <b>{t(muted ? 'notices.muted' : 'notices.mute')}</b>
            <small>{t(muted ? 'notices.unmute' : 'notices.muteHelp')}</small>
          </span>
        </UnstyledButton>
      )}
      <VisuallyHidden role="status">
        {last?.about === 'mute' && state.at === 'on' && muted === last.on
          ? t(muted ? 'notices.muted' : 'notices.unmuted')
          : null}
      </VisuallyHidden>
      {failure('mute')}
      {sheet && (
        <PartBoundary
          look="sheet"
          name={t('notices.install.title')}
          onClose={() => {
            find(sheet.kind)?.focus()
            setSheet(null)
            onDialogChange?.(false)
          }}
        >
          <Suspense fallback={null}>
            <InstallSheet
              open={sheet.open}
              last={t('notices.install.openSettings')}
              onClose={() => setSheet((now) => now && { ...now, open: false })}
              onClosed={() => {
                setSheet(null)
                onDialogChange?.(false)
              }}
              finalFocus={() => find(sheet.kind)}
            />
          </Suspense>
        </PartBoundary>
      )}
    </div>
  )
}
