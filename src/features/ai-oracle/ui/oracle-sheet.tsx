import { Alert, Anchor, Button, Group, Loader, Stack, Text, Textarea } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ContentSheet } from '@/shared/ui/content-sheet'
import { askOracle, OracleError } from '../data/repository'
import {
  clearHistory,
  contextTurns,
  markNoticeSeen,
  noticeSeen,
  questionsLeft,
  readHistory,
  saveHistory,
  type OracleTurn,
} from '../domain/history'
import './oracle.css'

const errorCodes = [
  'unauthorized',
  'forbidden',
  'ai_disabled',
  'ai_rate',
  'ai_budget',
  'network',
  'bad_output',
  'too_long',
] as const
const oracleErrorKey = (code: string) =>
  `aiOracle.error.${(errorCodes as readonly string[]).includes(code) ? (code as (typeof errorCodes)[number]) : 'unavailable'}` as const

/**
 * RYT-194 (ADR 062, P13 A to P17 A): a member's questions about the rules and their own character.
 * A short answer with the entries it rests on, which open the reference sheet; the last 20 stay on
 * this device. The first opening says the text goes to the model provider.
 */
export function OracleSheet({
  campaignId,
  userId,
  open,
  seed,
  remainingUsd,
  onClose,
  onClosed,
  onSpent,
}: {
  campaignId: string
  userId: string
  open: boolean
  seed: { question?: string; about?: 'character' } | null
  remainingUsd: number | null
  onClose: () => void
  onClosed: () => void
  onSpent: () => void
}) {
  const { t, i18n } = useTranslation()
  const language: 'es' | 'en' = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const [turns, setTurns] = useState<OracleTurn[]>(() => readHistory(userId, campaignId))
  const [question, setQuestion] = useState(
    () => seed?.question ?? (seed?.about === 'character' ? t('aiOracle.characterSeed') : ''),
  )
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState(() => !noticeSeen())
  // The questions just cleared, kept until the next question so "Undo" can bring them back.
  const [cleared, setCleared] = useState<OracleTurn[] | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const latest = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  // The box keeps focus while a question runs; after the notice or an error it takes it back.
  const focusBox = useRef(false)
  useEffect(() => {
    if (!focusBox.current || !box.current) return
    focusBox.current = false
    box.current.focus()
  })
  const left = questionsLeft(remainingUsd)
  const out = left === 0

  const ask = async () => {
    const text = question.trim()
    if (!text || asking || out) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    // "Preguntar" goes busy: the box keeps the keyboard while the answer comes.
    focusBox.current = true
    setAsking(true)
    setError(null)
    setCleared(null)
    try {
      const answer = await askOracle({
        requestId: crypto.randomUUID(),
        campaignId,
        language,
        question: text,
        history: turns
          .slice(0, contextTurns)
          .map((turn) => ({ q: turn.q.slice(0, 2_000), a: turn.a.slice(0, 2_000) })),
        signal: controller.signal,
      })
      const next = [{ q: text, a: answer.answer, cites: answer.cites, at: Date.now() }, ...turns]
      setTurns(next)
      saveHistory(userId, campaignId, next)
      setQuestion('')
      requestAnimationFrame(() => latest.current?.focus())
    } catch (failure) {
      const code = failure instanceof OracleError ? failure.code : 'unavailable'
      if (code !== 'stopped') {
        focusBox.current = true
        setError(code)
      }
    } finally {
      setAsking(false)
      onSpent()
    }
  }

  const footer = notice ? (
    <div className="aor-notice" role="note">
      <Text size="sm">{t('aiOracle.notice')}</Text>
      <Group justify="flex-end">
        <Button
          variant="default"
          onClick={() => {
            markNoticeSeen()
            focusBox.current = true
            setNotice(false)
          }}
        >
          {t('aiOracle.noticeOk')}
        </Button>
      </Group>
    </div>
  ) : (
    <form
      className="aor-ask"
      onSubmit={(event) => {
        event.preventDefault()
        void ask()
      }}
    >
      <Textarea
        ref={box}
        data-autofocus
        label={t('aiOracle.question')}
        placeholder={t('aiOracle.questionHint')}
        value={question}
        onChange={(event) => setQuestion(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void ask()
          }
        }}
        autosize
        minRows={1}
        maxRows={5}
        maxLength={1000}
        readOnly={asking}
        disabled={out}
      />
      {asking ? (
        <Button
          key="stop"
          type="button"
          variant="default"
          onClick={() => {
            abort.current?.abort()
            focusBox.current = true
          }}
        >
          {t('aiImport.stop')}
        </Button>
      ) : (
        <Button key="send" type="submit" disabled={!question.trim() || out}>
          {t('aiOracle.send')}
        </Button>
      )}
      {left !== null && (
        <Text size="sm" c="dimmed" className="aor-left">
          {out ? t('aiOracle.none') : t('aiOracle.remaining', { count: left })}
        </Text>
      )}
    </form>
  )

  return (
    <ContentSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      title={t('aiOracle.title')}
      tall
      footer={footer}
    >
      <Stack gap="md">
        {asking && (
          <Group gap="xs" role="status" aria-live="polite" className="aor-thinking">
            <Loader size="xs" aria-hidden="true" />
            <Text size="sm">{t('aiOracle.thinking')}</Text>
          </Group>
        )}
        {error && (
          <Alert color="red" role="alert">
            {t(oracleErrorKey(error))}
          </Alert>
        )}
        {cleared && (
          <Group justify="space-between" gap="xs" role="status">
            <Text size="sm">{t('aiOracle.cleared')}</Text>
            <Button
              variant="subtle"
              onClick={() => {
                setTurns(cleared)
                saveHistory(userId, campaignId, cleared)
                setCleared(null)
              }}
            >
              {t('aiOracle.undo')}
            </Button>
          </Group>
        )}
        {turns.length > 0 && (
          <ol className="aor-turns" aria-label={t('aiOracle.history')}>
            {turns.map((turn, at) => (
              <li key={turn.at} className="aor-turn">
                <div
                  ref={at === 0 ? latest : undefined}
                  tabIndex={at === 0 ? -1 : undefined}
                  className="aor-turn-body"
                >
                  <Text fw={650} className="aor-q">
                    {turn.q}
                  </Text>
                  <Text className="aor-a">{turn.a}</Text>
                  {turn.cites.length > 0 && (
                    <div className="aor-cites">
                      <Text size="sm" c="dimmed">
                        {t('aiOracle.cites')}
                      </Text>
                      <ul>
                        {turn.cites.map((cite) => (
                          <li key={cite.id}>
                            {/* The entry opens on the glossary page; the sheet closes so it shows. */}
                            <Anchor
                              component={Link}
                              to={`/campaign/${campaignId}/glossary/${encodeURIComponent(cite.id)}`}
                              className="quiet-word aor-cite"
                              onClick={onClose}
                            >
                              {cite.name}
                            </Anchor>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        <Text size="sm" c="dimmed">
          {t('aiOracle.defer')}
        </Text>
        {turns.length > 0 && (
          <Group>
            <Button
              variant="subtle"
              color="red"
              onClick={() => {
                clearHistory(userId, campaignId)
                setCleared(turns)
                setTurns([])
              }}
            >
              {t('aiOracle.clear')}
            </Button>
          </Group>
        )}
      </Stack>
    </ContentSheet>
  )
}
