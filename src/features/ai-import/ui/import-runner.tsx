import {
  Alert,
  Button,
  CloseButton,
  FileButton,
  Group,
  Loader,
  Stack,
  Text,
  Textarea,
} from '@mantine/core'
import { Camera, FileText } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import type { ImportEntry, ImportLanguage, ImportTarget } from '../domain/entries'
import { ProposalCard } from './proposal-card'
import { readFile, type SourceFile } from './read-file'
import { sourceLabel, useImport, type ImportCard } from './use-import'
import './import.css'

const linkPattern = /^https:\/\/\S+$/i
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export type RunnerFooter = {
  cards: ImportCard[]
  /** The source each entry keeps (P8 A). */
  source: string
  busy: boolean
  mark: ReturnType<typeof useImport>['mark']
  reset: () => void
}

/**
 * RYT-191 (ADR 062, P2 A, P3 A, P4 A): one box for pasted text or a link, a photo or a PDF as an
 * attachment, and the proposals as cards that arrive while the model writes. The place that opens
 * it renders the footer that adds what is ticked.
 */
export function ImportRunner({
  campaignId,
  target,
  language,
  hint,
  spend,
  existingCreatures,
  footer,
}: {
  campaignId: string | null
  target: ImportTarget
  language: ImportLanguage
  hint?: string
  spend?: ReactNode
  existingCreatures?: string[]
  footer: (run: RunnerFooter) => ReactNode
}) {
  const { t } = useTranslation()
  const run = useImport({ campaignId, target, language, hint })
  const [text, setText] = useState('')
  const [file, setFile] = useState<SourceFile | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [source, setSource] = useState('')
  const { phase, cards, error, truncated } = run.state
  const busy = phase === 'reading' || phase === 'checking'
  const known = new Set((existingCreatures ?? []).map(fold))

  const pick = async (next: File | null, kind: 'photo' | 'pdf') => {
    setFileError(null)
    if (!next) return
    try {
      setFile(await readFile(next, kind))
    } catch {
      setFileError(t('aiImport.error.too_large'))
    }
  }
  const read = () => {
    const trimmed = text.trim()
    const input = file
      ? { file: { name: file.name, mediaType: file.mediaType, data: file.data } }
      : linkPattern.test(trimmed)
        ? { url: trimmed }
        : { text: trimmed }
    setSource(sourceLabel(input, t('aiImport.pasted'), t('aiImport.photoSource')))
    void run.start(input)
  }
  const reset = () => {
    run.reset()
    setText('')
    setFile(null)
  }

  return (
    <Stack gap="md">
      {phase === 'idle' && (
        <Stack gap="sm">
          <Textarea
            data-autofocus
            label={t('aiImport.source')}
            description={t('aiImport.sourceHint')}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            autosize
            minRows={4}
            maxRows={12}
            disabled={file !== null}
          />
          {file ? (
            <div className="aii-file">
              {file.mediaType === 'application/pdf' ? (
                <FileText size={18} aria-hidden="true" />
              ) : (
                <Camera size={18} aria-hidden="true" />
              )}
              <Text size="sm" className="tw:min-w-0 tw:flex-1 tw:truncate">
                {file.name}
              </Text>
              <CloseButton
                size={44}
                aria-label={t('aiImport.removeFile', { name: file.name })}
                onClick={() => setFile(null)}
              />
            </div>
          ) : (
            <Group gap="xs">
              <FileButton
                onChange={(next) => void pick(next, 'photo')}
                accept="image/*"
                capture="environment"
              >
                {(props) => (
                  <Button
                    {...props}
                    variant="default"
                    leftSection={<Camera size={18} aria-hidden="true" />}
                  >
                    {t('aiImport.photo')}
                  </Button>
                )}
              </FileButton>
              <FileButton onChange={(next) => void pick(next, 'pdf')} accept="application/pdf">
                {(props) => (
                  <Button
                    {...props}
                    variant="default"
                    leftSection={<FileText size={18} aria-hidden="true" />}
                  >
                    {t('aiImport.pdf')}
                  </Button>
                )}
              </FileButton>
            </Group>
          )}
          {fileError && (
            <Text size="sm" c="red" role="alert">
              {fileError}
            </Text>
          )}
          <Button onClick={read} disabled={!file && !text.trim()}>
            {t('aiImport.read')}
          </Button>
          {spend}
        </Stack>
      )}

      {busy && (
        <Group justify="space-between" wrap="nowrap" className="aii-status">
          <Group gap="xs" wrap="nowrap" role="status" aria-live="polite">
            <Loader size="xs" aria-hidden="true" />
            <Text size="sm">
              {t(phase === 'reading' ? 'aiImport.step.read' : 'aiImport.step.check')}
              {cards.length > 0 && ` · ${t('aiImport.found', { count: cards.length })}`}
            </Text>
          </Group>
          <Button variant="default" onClick={run.stop}>
            {t('aiImport.stop')}
          </Button>
        </Group>
      )}

      {error && (
        <Alert color="red" role="alert">
          {t(`aiImport.error.${error}` as 'aiImport.error.unavailable', {
            defaultValue: t('aiImport.error.unavailable'),
          })}
        </Alert>
      )}

      {cards.length > 0 && (
        <ol className="aii-cards" aria-label={t('aiImport.found', { count: cards.length })}>
          {cards.map((card) => (
            <li key={card.id}>
              <ProposalCard
                card={card}
                target={target}
                language={language}
                duplicate={
                  card.entry?.kind === 'creature' &&
                  known.has(
                    fold((language === 'es' ? card.entry.name_es : card.entry.name_en) || ''),
                  )
                }
                onToggle={() => run.toggle(card.id)}
                onEdit={(entry: ImportEntry) => run.replace(card.id, entry)}
              />
            </li>
          ))}
          {phase === 'reading' && (
            <li aria-hidden="true">
              <Skeleton className="aii-skeleton" />
            </li>
          )}
        </ol>
      )}
      {phase === 'reading' && cards.length === 0 && (
        <Skeleton className="aii-skeleton" aria-hidden="true" />
      )}

      {truncated && phase === 'review' && <Text size="sm">{t('aiImport.truncated')}</Text>}

      {phase === 'review' && footer({ cards, source, busy, mark: run.mark, reset })}
    </Stack>
  )
}
