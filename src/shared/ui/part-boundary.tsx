import { Component, startTransition, type ReactNode } from 'react'
import { Button, Loader } from '@mantine/core'
import { CloudOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { askForFailedParts, isLoadError, renewFailedParts } from '@/shared/lib/failed-parts'
import { ArtPlate } from './art'
import { Modal } from './overlays'
import './part-boundary.css'

/** Where the failure stands: in a page's place, inside a panel, as one line where a small part
 * would be, in a dialog where a sheet would open, or alone before the app has a frame. */
type Look = 'page' | 'panel' | 'line' | 'sheet' | 'start'

type Props = {
  children: ReactNode
  look?: Look
  /** What could not open, in the reader's words ("Tiendas"). */
  name?: string
  /** The address: another one forgets the failure of the last. */
  at?: string
  /** A small extra that is not missed: shown in place of the failure. The next visit asks again. */
  fallback?: ReactNode
  /** `sheet` only: the reader gives up. */
  onClose?: () => void
}
type State = { error: unknown; at: string | undefined; failures: number; trying: boolean }
const whole: Omit<State, 'at'> = { error: null, failures: 0, trying: false }

/**
 * Around parts that load on demand: one that cannot load says so here and offers one retry, and
 * the rest of the app stays. A part that crashes is not a failed load and goes on to the app's own
 * error page.
 */
export class PartBoundary extends Component<Props, State> {
  state: State = { ...whole, at: this.props.at }
  /** The failure the reader asked to try again. */
  private asked: unknown = null

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error, trying: false }
  }
  static getDerivedStateFromProps({ at }: Props, state: State): Partial<State> | null {
    return at === state.at ? null : { ...whole, at }
  }

  componentDidCatch(error: unknown) {
    if (!isLoadError(error)) return
    renewFailedParts()
    // A part made with `React.lazy` answers with the failure it keeps: only the page renews it, and
    // its file has just been fetched again.
    if (this.asked === error) window.location.reload()
    else this.setState(({ failures }) => ({ failures: failures + 1 }))
  }

  componentDidUpdate(_: Props, before: State) {
    if (!before.error || this.state.error || !this.asked) return
    this.asked = null
    // Retry left with the failure: the part it brought takes the focus, never the page's body.
    if (this.props.look !== 'sheet' && document.activeElement === document.body)
      document.getElementById('main-content')?.focus({ preventScroll: true })
  }

  private retry = () => {
    const { error, trying, failures } = this.state
    if (trying) return
    // After an update the old part is gone for good: only the page brings the new one.
    if (failures > 1) return window.location.reload()
    this.setState({ trying: true })
    void askForFailedParts().then((back) => {
      if (this.state.error !== error) return
      if (!back) return this.setState({ trying: false, failures: failures + 1 })
      this.asked = error
      // A transition: the failure stays in sight, busy, until the part is here.
      startTransition(() => this.setState({ error: null, trying: false }))
    })
  }

  render() {
    const { error, failures, trying } = this.state
    if (!error) return this.props.children
    if (!isLoadError(error)) throw error
    if (this.props.fallback !== undefined) return this.props.fallback
    return (
      <PartFailure
        look={this.props.look ?? 'page'}
        name={this.props.name}
        reloads={failures > 1}
        trying={trying}
        onRetry={this.retry}
        onClose={this.props.onClose}
      />
    )
  }
}

function PartFailure({
  look,
  name,
  reloads,
  trying,
  onRetry,
  onClose = () => {},
}: {
  look: Look
  name?: string
  reloads: boolean
  trying: boolean
  onRetry: () => void
  onClose?: () => void
}) {
  const { t } = useTranslation()
  const title = name ? t('part.errorNamed', { name }) : t('part.error')
  const help = t(reloads ? 'error.help' : 'query.hint')
  const retry = (
    <Button
      variant={look === 'line' ? 'subtle' : 'light'}
      className="part-failure-retry"
      // Not `loading`: a disabled button would drop the focus while it waits.
      aria-disabled={trying || undefined}
      rightSection={trying ? <Loader size={16} aria-hidden="true" /> : undefined}
      onClick={onRetry}
    >
      {t(reloads ? 'error.reload' : 'common.retry')}
    </Button>
  )
  if (look === 'line')
    return (
      <div className="part-failure-line" role="alert">
        <span>{title}</span>
        {retry}
      </div>
    )
  if (look === 'sheet')
    return (
      <Modal
        opened
        onClose={onClose}
        title={title}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <div className="part-failure-sheet">
          <p role="alert">{help}</p>
          {retry}
        </div>
      </Modal>
    )
  if (look === 'start')
    return (
      <main className="fatal-error">
        <ArtPlate name="empty/error" size={200} />
        <div className="part-failure-start" role="alert">
          <h1>{title}</h1>
          <p>{help}</p>
        </div>
        {retry}
      </main>
    )
  const Title = look === 'page' ? 'h1' : 'p'
  return (
    <div className="part-failure" role="alert">
      <CloudOff size={28} aria-hidden="true" className="part-failure-icon" />
      <Title className="part-failure-title">{title}</Title>
      <p>{help}</p>
      {retry}
    </div>
  )
}
