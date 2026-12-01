import { useRef, useState } from 'react'
import { rememberJob } from '@/shared/lib/ai-jobs'
import type { ImportLanguage, ImportTarget } from '../domain/entries'
import type { SourceFile } from './read-file'
import { selectable, sourceLabel, useImport, type ImportCard } from './use-import'

const linkPattern = /^https:\/\/\S+$/i

export type RunnerFooter = {
  cards: ImportCard[]
  /** The source each entry keeps (P8 A). */
  source: string
  busy: boolean
  mark: ReturnType<typeof useImport>['mark']
  reset: () => void
}

/**
 * RYT-191: one import as its host holds it: the box, the attachment, the read and its cards. The
 * host keeps it, so it can pin the footer, ask before closing over unsaved proposals and end the
 * read when it closes.
 */
export function useImportSession(options: {
  campaignId: string | null
  target: ImportTarget
  language: ImportLanguage
  hint?: string
}) {
  const run = useImport(options)
  const [text, setText] = useState('')
  const [file, setFile] = useState<SourceFile | null>(null)
  const [fileError, setFileError] = useState<'too_large' | 'unreadable_file' | null>(null)
  const [source, setSource] = useState('')
  const { phase, cards } = run.state
  const busy = phase === 'reading' || phase === 'checking'
  // Set by Detener so the runner can give focus to what replaces the status line.
  const stopped = useRef(false)

  const read = (labels: { pasted: string; photo: string }) => {
    const trimmed = text.trim()
    const input = file
      ? { file: { name: file.name, mediaType: file.mediaType, data: file.data } }
      : linkPattern.test(trimmed)
        ? { url: trimmed }
        : { text: trimmed }
    setFileError(null)
    const label = sourceLabel(input, labels.pasted, labels.photo)
    setSource(label)
    void run.start(input, (requestId) =>
      rememberJob(requestId, { title: label, kind: 'import', campaignId: options.campaignId }),
    )
  }
  /** RYT-195: reviews the entries of a long import that ran as a batch job. */
  const load = (entries: unknown[], label: string) => {
    setSource(label)
    void run.start({ entries })
  }
  const reset = () => {
    run.reset()
    setText('')
    setFile(null)
    setFileError(null)
  }
  const stop = () => {
    stopped.current = true
    run.stop()
  }
  const footer: RunnerFooter = { cards, source, busy, mark: run.mark, reset }
  return {
    run,
    text,
    setText: (next: string) => {
      setText(next)
      setFileError(null)
    },
    file,
    setFile,
    fileError,
    setFileError,
    read,
    load,
    stop,
    /** True once after Detener ended the read; the runner moves focus then. */
    takeStopped: () => {
      const was = stopped.current
      stopped.current = false
      return was
    },
    reset,
    busy,
    footer,
    /** Proposals that were paid for and not added yet: closing would lose them. */
    unsaved: busy || cards.some(selectable),
    /** Cards ticked to add, a failed save included. */
    ticked: cards.filter((card) => card.ticked && selectable(card)),
    /** Whether anything can be ticked at all. */
    choosable: cards.some(selectable),
  }
}

export type ImportSession = ReturnType<typeof useImportSession>
