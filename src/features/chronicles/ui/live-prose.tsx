import { useEffect, useRef, useState } from 'react'
import { Button } from '@mantine/core'
import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AiCallError, callAi } from '@/shared/api/ai'
import { useChronicleAccess } from '../api'
import type { BookDoc, ChapterPage } from '../domain/book'
import { composeProse, prosePartsSchema } from '../domain/live'
import { BookBody, type BookContext } from './book-render'

/** "Pasar a prosa" on the page bar. */
export function ProseButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" className="chr-book-tool live-prose-tool" onClick={onClick}>
      <Sparkles aria-hidden="true" />
      <span className="chr-book-tool-label">{t('live.prose.ask')}</span>
    </button>
  )
}

const forgeCodes = [
  'unauthorized',
  'forbidden',
  'ai_disabled',
  'ai_unconfigured',
  'ai_rate',
  'ai_budget',
  'network',
  'bad_output',
  'too_long',
  'refused',
  'invalid_request',
  'unavailable',
] as const
type ForgeCode = (typeof forgeCodes)[number]
/** Refusals another request cannot change: no Retry, which would only spend again. */
const final = new Set(['forbidden', 'ai_disabled', 'ai_unconfigured', 'ai_budget', 'pen_taken'])

type Phase =
  | { kind: 'confirm' }
  | { kind: 'running' }
  | { kind: 'proposal'; doc: BookDoc; revision: number; cost: number }
  | { kind: 'error'; code: string }

/**
 * RYT-218 (S11 A, S13 A): the Forge's prose for the chapter, asked for by the pen holder. The
 * proposal shows on the page, marked as written by the AI and unsaved; only "Use this version"
 * saves it, as a new version. The page's own text is saved first, so the request reads it.
 */
export function ChapterProse({
  chapterId,
  flush,
  snapshot,
  context,
  onUse,
  onProposing,
  onClose,
}: {
  chapterId: string
  /** Saves what the writer has typed; false when it could not. */
  flush: () => Promise<boolean>
  snapshot: () => ChapterPage | undefined
  context: BookContext
  onUse: (doc: BookDoc, revision: number) => Promise<boolean>
  onProposing: (proposing: boolean) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { campaign } = useChronicleAccess()
  const [phase, setPhase] = useState<Phase>({ kind: 'confirm' })
  const [using, setUsing] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const retried = useRef(false)
  const region = useRef<HTMLDivElement>(null)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    onProposing(phase.kind === 'proposal')
  }, [onProposing, phase.kind])
  useEffect(() => {
    region.current?.focus()
  }, [phase.kind])

  const run = async () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setPhase({ kind: 'running' })
    if (!(await flush())) return setPhase({ kind: 'error', code: 'unsaved' })
    const page = snapshot()
    if (!page) return setPhase({ kind: 'error', code: 'unavailable' })
    try {
      const done = await callAi({
        assistant: 'forge',
        requestId: crypto.randomUUID(),
        campaignId: campaign.id,
        input: {
          purpose: 'chapter-prose',
          language: i18n.language.startsWith('en') ? 'en' : 'es',
          chapterId,
          revision: page.revision,
        },
        signal: controller.signal,
      })
      const parsed = prosePartsSchema.safeParse(done.result)
      if (!parsed.success) throw new AiCallError('bad_output')
      retried.current = false
      setPhase({
        kind: 'proposal',
        doc: composeProse(page.body, parsed.data.parts),
        revision: page.revision,
        cost: done.costUsd,
      })
    } catch (error) {
      if (controller.signal.aborted) return
      const code = error instanceof AiCallError ? error.code : 'unavailable'
      if (code === 'bad_output' && !retried.current) {
        retried.current = true
        return run()
      }
      retried.current = false
      setPhase({ kind: 'error', code })
    }
  }
  const stop = () => {
    abort.current?.abort()
    setPhase({ kind: 'confirm' })
  }

  const errorText = (code: string) =>
    code === 'pen_taken' || code === 'stale'
      ? t(`live.prose.${code}`)
      : code === 'unsaved'
        ? t('book.saveError.unavailable')
        : t(
            `aiForge.error.${(forgeCodes as readonly string[]).includes(code) ? (code as ForgeCode) : 'unavailable'}`,
          )
  const cost = (usd: number) =>
    new Intl.NumberFormat(i18n.language, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: usd < 0.1 ? 3 : 2,
    }).format(usd)

  if (phase.kind === 'proposal')
    return (
      <div
        ref={region}
        tabIndex={-1}
        className="live-proposal"
        role="region"
        aria-label={t('live.prose.head')}
      >
        <p className="live-proposal-head">
          <Sparkles aria-hidden="true" />
          <strong>{t('live.prose.head')}</strong>
          <small>
            {t('live.prose.unsaved')}
            {phase.cost > 0 ? ` · ${t('live.prose.cost', { cost: cost(phase.cost) })}` : ''}
          </small>
        </p>
        <BookBody doc={phase.doc} context={context} />
        <div className="live-proposal-acts">
          <Button
            className="live-proposal-use"
            size="compact-md"
            loading={using}
            onClick={async () => {
              setUsing(true)
              const ok = await onUse(phase.doc, phase.revision)
              setUsing(false)
              if (ok) onClose()
              else setPhase({ kind: 'error', code: 'stale' })
            }}
          >
            {t('live.prose.use')}
          </Button>
          <Button variant="default" size="compact-md" disabled={using} onClick={() => void run()}>
            {t('live.prose.again')}
          </Button>
          <Button
            variant="subtle"
            color="gray"
            size="compact-md"
            disabled={using}
            onClick={onClose}
          >
            {t('live.prose.discard')}
          </Button>
        </div>
      </div>
    )
  return (
    <div
      ref={region}
      tabIndex={-1}
      className="live-prose-ask"
      role="group"
      aria-label={t('live.prose.ask')}
    >
      {phase.kind === 'running' ? (
        <p className="live-writing" role="status">
          <i aria-hidden="true" />
          {t('live.prose.writing')}
        </p>
      ) : (
        <p>{phase.kind === 'error' ? errorText(phase.code) : t('live.prose.confirm')}</p>
      )}
      <div className="live-prose-acts">
        {phase.kind === 'running' ? (
          <Button variant="default" onClick={stop}>
            {t('live.prose.stop')}
          </Button>
        ) : (
          <>
            {(phase.kind !== 'error' || !final.has(phase.code)) && (
              <Button className="live-proposal-use" onClick={() => void run()}>
                {phase.kind === 'error' ? t('live.retry') : t('live.prose.run')}
              </Button>
            )}
            <Button variant="subtle" color="gray" onClick={onClose}>
              {t('live.prose.cancel')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
