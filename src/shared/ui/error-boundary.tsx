import {
  Component,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ErrorInfo,
  type ReactNode,
} from 'react'
import { Check, CircleAlert, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  addWords,
  failureState,
  noteCrash,
  onFailureState,
  takesWords,
} from '@/shared/lib/failures'
import { ArtPlate } from './art'

/** Rendered outside the router and providers: plain elements, a hash link back to the start. */
function FatalError({ report }: { report: string | null }) {
  const { t } = useTranslation()
  const sent = useSyncExternalStore(onFailureState, () => failureState(report))
  const [words, setWords] = useState('')
  const [added, setAdded] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = `${t('error.title')} · Rytta`
  }, [t])
  // What was focused has gone with the screen.
  useEffect(() => title.current?.focus(), [])
  const told = report !== null && sent !== null
  const takes = told && sent !== 'refused' && !added && takesWords(report)
  // The field goes when the report is refused: whoever was writing in it is not left nowhere.
  useEffect(() => {
    if (sent === 'refused' && document.activeElement === document.body) title.current?.focus()
  }, [sent])
  const leaving = () => {
    if (report && !added) addWords(report, words)
  }
  return (
    <main className="fatal-error">
      <ArtPlate name="empty/error" size={200} />
      <h1 ref={title} tabIndex={-1}>
        {t('error.title')}
      </h1>
      {told && (
        <p className="fatal-error-sent" data-state={sent} role="status">
          {sent === 'sent' && <Check size={20} aria-hidden="true" />}
          {sent === 'waiting' && <Clock size={20} aria-hidden="true" />}
          {sent === 'refused' && <CircleAlert size={20} aria-hidden="true" />}
          {t(`failure.${sent}`)}
        </p>
      )}
      <p>{t('error.help')}</p>
      <div className="fatal-error-actions">
        <button
          type="button"
          className="btn btn-metal"
          onClick={() => {
            leaving()
            window.location.reload()
          }}
        >
          {t('error.reload')}
        </button>
        <a className="btn btn-leather" href={import.meta.env.BASE_URL} onClick={leaving}>
          {t('error.home')}
        </a>
      </div>
      {takes && (
        <form
          className="fatal-error-words"
          onSubmit={(event) => {
            event.preventDefault()
            if (!words.trim()) return
            addWords(report, words)
            setAdded(true)
            title.current?.focus()
          }}
        >
          <label htmlFor="fatal-error-words">{t('failure.doing')}</label>
          <textarea
            id="fatal-error-words"
            className="hollow"
            rows={3}
            maxLength={1000}
            value={words}
            onChange={(event) => setWords(event.currentTarget.value)}
          />
          <button type="submit" className="btn btn-leather" aria-disabled={!words.trim()}>
            {t('failure.add')}
          </button>
        </form>
      )}
    </main>
  )
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; report: string | null }
> {
  state = { failed: false, report: null }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ report: noteCrash(error, info.componentStack) })
  }
  render() {
    return this.state.failed ? <FatalError report={this.state.report} /> : this.props.children
  }
}
