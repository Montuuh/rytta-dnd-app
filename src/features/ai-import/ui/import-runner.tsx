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
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import type { ImportEntry, ImportLanguage, ImportTarget } from '../domain/entries'
import { ProposalCard } from './proposal-card'
import { readFile } from './read-file'
import type { ImportSession } from './use-import-session'
import './import.css'

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** What the importer is doing, with Detener; the sheet keeps it in view above the cards. */
export function ImportStatus({ session }: { session: ImportSession }) {
  const { t } = useTranslation()
  const { phase, cards } = session.run.state
  if (!session.busy) return null
  return (
    <Group justify="space-between" wrap="nowrap" className="aii-status">
      <Group gap="xs" wrap="nowrap" role="status" aria-live="polite">
        <Loader size="xs" aria-hidden="true" />
        <Text size="sm">
          {t(phase === 'reading' ? 'aiImport.step.read' : 'aiImport.step.check')}
          {cards.length > 0 && ` · ${t('aiImport.found', { count: cards.length })}`}
        </Text>
      </Group>
      <Button variant="default" onClick={session.stop}>
        {t('aiImport.stop')}
      </Button>
    </Group>
  )
}

/**
 * RYT-191 (ADR 062, P2 A, P3 A, P4 A): one box for pasted text or a link, a photo or a PDF as an
 * attachment, and the proposals as cards that arrive while the model writes. The host holds the
 * session and adds what is ticked; `inlineStatus` and `footer` render here when the host has no
 * pinned slots for them.
 */
export function ImportRunner({
  session,
  target,
  language,
  spend,
  existingCreatures,
  inlineStatus = false,
  footer,
}: {
  session: ImportSession
  target: ImportTarget
  language: ImportLanguage
  spend?: ReactNode
  existingCreatures?: string[]
  inlineStatus?: boolean
  footer?: ReactNode
}) {
  const { t } = useTranslation()
  const { run, text, file, fileError } = session
  const { phase, cards, error, truncated } = run.state
  const known = new Set((existingCreatures ?? []).map(fold))
  const box = useRef<HTMLTextAreaElement>(null)
  const photo = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  // "Quitar" unmounts itself: focus goes to "Foto" once it is back.
  const removed = useRef(false)
  useEffect(() => {
    if (file || !removed.current) return
    removed.current = false
    photo.current?.focus()
  }, [file])

  // After Detener the status line goes away: focus moves to the cards, or back to the box.
  const { busy, takeStopped } = session
  useEffect(() => {
    if (busy || !takeStopped()) return
    ;(phase === 'review' ? list.current : box.current)?.focus()
  }, [phase, busy, takeStopped])

  const pick = async (next: File | null, kind: 'photo' | 'pdf') => {
    session.setFileError(null)
    if (!next) return
    try {
      session.setFile(await readFile(next, kind))
    } catch (caught) {
      session.setFileError(
        caught instanceof Error && caught.message === 'too_large' ? 'too_large' : 'unreadable_file',
      )
    }
  }

  return (
    <Stack gap="md">
      {phase === 'idle' && (
        <Stack gap="sm">
          <Textarea
            ref={box}
            label={t('aiImport.source')}
            description={t('aiImport.sourceHint')}
            value={text}
            onChange={(event) => session.setText(event.currentTarget.value)}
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
                onClick={() => {
                  removed.current = true
                  session.setFile(null)
                }}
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
                    ref={photo}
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
              {t(`aiImport.error.${fileError}`)}
            </Text>
          )}
          <Button
            onClick={() =>
              session.read({ pasted: t('aiImport.pasted'), photo: t('aiImport.photoSource') })
            }
            disabled={!file && !text.trim()}
          >
            {t('aiImport.read')}
          </Button>
          {spend}
        </Stack>
      )}

      {inlineStatus && <ImportStatus session={session} />}

      {run.state.queued && (
        <Alert color="blue" role="status">
          {t('aiImport.queued')}
        </Alert>
      )}

      {error && (
        <Alert color="red" role="alert">
          {t(`aiImport.error.${error}` as 'aiImport.error.unavailable', {
            defaultValue: t('aiImport.error.unavailable'),
          })}
        </Alert>
      )}

      {cards.length > 0 && (
        <ol
          ref={list}
          tabIndex={-1}
          className="aii-cards"
          aria-label={t('aiImport.found', { count: cards.length })}
        >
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

      {phase === 'review' && footer}
    </Stack>
  )
}
