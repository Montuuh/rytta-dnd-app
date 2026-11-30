import { useCallback, useEffect, useRef, useState } from 'react'
import { newRequestId } from '@/shared/lib/request-id'
import { callImporter, ImportError } from '../data/repository'
import {
  checkProposal,
  type ImportEntry,
  type ImportLanguage,
  type ImportTarget,
  type ProposalProblem,
} from '../domain/entries'
import { firstCheck, parsedCreature, translationGroups, uniqueKeys } from '../domain/flow'

export type ImportSource =
  { text: string } | { url: string } | { file: { name: string; mediaType: string; data: string } }

export type CardState = 'ready' | 'refused' | 'fixing' | 'saved' | 'failed'
export type ImportCard = {
  id: string
  raw: unknown
  entry: ImportEntry | null
  state: CardState
  problem?: ProposalProblem
  detail?: string
  ticked: boolean
  /** Why saving it failed, as an error code. */
  error?: string
}
export type Phase = 'idle' | 'reading' | 'checking' | 'review'
export type RunState = {
  phase: Phase
  cards: ImportCard[]
  error: string | null
  costUsd: number
  truncated: boolean
}

/** A card the person can tick: ready, or ready but its save failed. */
export const selectable = (card: ImportCard) => card.state === 'ready' || card.state === 'failed'

const idle: RunState = { phase: 'idle', cards: [], error: null, costUsd: 0, truncated: false }
const codeOf = (error: unknown) => (error instanceof ImportError ? error.code : 'unavailable')
let counter = 0
const cardId = () => `card-${++counter}`

/** The label of a source, kept with every entry it produced (P8 A). */
export function sourceLabel(source: ImportSource, pasted: string, photo: string): string {
  if ('url' in source) return source.url
  if ('file' in source)
    return source.file.mediaType === 'application/pdf' ? source.file.name : photo
  return pasted
}

/**
 * RYT-191: one import from a source to reviewable cards. The model's entries arrive one by one;
 * an entry that fails the app's checks is sent back once with the reason (repair), and missing
 * languages are filled by one fast request per language (P6 A).
 */
export function useImport({
  campaignId,
  target,
  language,
  hint,
}: {
  campaignId: string | null
  target: ImportTarget
  language: ImportLanguage
  hint?: string
}) {
  const [state, setState] = useState<RunState>(idle)
  const abort = useRef<AbortController | null>(null)
  // Closing the sheet or leaving the mode ends a read as Stop does: nothing more is billed.
  useEffect(() => () => abort.current?.abort(), [])

  const patch = (id: string, change: Partial<ImportCard>) =>
    setState((current) => ({
      ...current,
      cards: current.cards.map((card) => (card.id === id ? { ...card, ...change } : card)),
    }))

  const request = useCallback(
    async (input: Record<string, unknown>, onEntry: (entry: unknown) => void) => {
      const controller = abort.current!
      const done = await callImporter({
        requestId: newRequestId(),
        campaignId,
        input: { target, language, ...(hint ? { hint } : {}), ...input },
        signal: controller.signal,
        onEntry,
      })
      setState((current) => ({
        ...current,
        costUsd: current.costUsd + done.costUsd,
        truncated: current.truncated || done.truncated,
      }))
      return done
    },
    [campaignId, target, language, hint],
  )

  const start = useCallback(
    async (source: ImportSource) => {
      abort.current?.abort()
      abort.current = new AbortController()
      setState({ ...idle, phase: 'reading' })
      const cards: ImportCard[] = []
      const add = (raw: unknown) => {
        const proposal = firstCheck(raw, target, language)
        const card: ImportCard = proposal.ok
          ? { id: cardId(), raw, entry: proposal.entry, state: 'ready', ticked: true }
          : {
              id: cardId(),
              raw,
              entry: null,
              state: proposal.problem === 'shape' ? 'fixing' : 'refused',
              problem: proposal.problem,
              detail: proposal.detail,
              ticked: false,
            }
        cards.push(card)
        setState((current) => ({ ...current, cards: [...current.cards, card] }))
      }
      try {
        const parsed = 'text' in source ? parsedCreature(source.text, language) : null
        if (parsed) add(parsed)
        else await request({ mode: 'read', ...source }, add)
        if (cards.length === 0) {
          setState((current) => ({ ...current, phase: 'idle', error: 'empty' }))
          return
        }

        setState((current) => ({ ...current, phase: 'checking' }))
        // One repair per entry that failed the checks; a second failure is final.
        for (const card of cards.filter((item) => item.state === 'fixing')) {
          try {
            const fixed = await request(
              { mode: 'repair', entries: [card.raw], problem: card.detail ?? 'invalid entry' },
              () => {},
            )
            const proposal = firstCheck(fixed.entries[0], target, language)
            if (proposal.ok) {
              Object.assign(card, { entry: proposal.entry, state: 'ready', ticked: true })
              patch(card.id, { entry: proposal.entry, state: 'ready', ticked: true })
            } else {
              Object.assign(card, { state: 'refused' })
              patch(card.id, {
                state: 'refused',
                problem: proposal.problem,
                detail: proposal.detail,
              })
            }
          } catch (error) {
            if (codeOf(error) === 'stopped') throw error
            patch(card.id, { state: 'refused' })
          }
        }

        const ready = uniqueKeys(
          cards
            .filter((card) => card.state === 'ready' && card.entry)
            .map((card) => ({ id: card.id, entry: card.entry! })),
        )
        for (const item of ready) patch(item.id, { entry: item.entry })
        for (const group of translationGroups(ready, target, language)) {
          try {
            const done = await request(
              {
                mode: 'translate',
                language: group.language,
                entries: group.items.map((item) => item.entry),
              },
              () => {},
            )
            group.items.forEach((item, position) => {
              const proposal = checkProposal(done.entries[position], target, group.language)
              if (proposal.ok && proposal.entry.key === item.entry.key) {
                item.entry = proposal.entry
                patch(item.id, { entry: proposal.entry })
              }
            })
          } catch (error) {
            if (codeOf(error) === 'stopped') throw error
          }
        }
        // A campaign entry still without the reader's language cannot be saved.
        if (target === 'campaign')
          for (const item of ready)
            if (!checkProposal(item.entry, target, language).ok)
              patch(item.id, { state: 'refused', problem: 'language', ticked: false })
        setState((current) => ({ ...current, phase: 'review' }))
      } catch (error) {
        const code = codeOf(error)
        setState((current) => ({
          ...current,
          phase: current.cards.length ? 'review' : 'idle',
          error: code === 'stopped' ? null : code,
          cards: current.cards.map((card) =>
            card.state === 'fixing' ? { ...card, state: 'refused' as const } : card,
          ),
        }))
      }
    },
    [request, target, language],
  )

  const stop = useCallback(() => abort.current?.abort(), [])
  const reset = useCallback(() => {
    abort.current?.abort()
    setState(idle)
  }, [])
  const toggle = useCallback(
    (id: string) =>
      setState((current) => ({
        ...current,
        cards: current.cards.map((card) =>
          card.id === id && selectable(card) ? { ...card, ticked: !card.ticked } : card,
        ),
      })),
    [],
  )
  const replace = useCallback((id: string, entry: ImportEntry) => patch(id, { entry }), [])
  // A card that failed to save stays ticked, so the same "Add" tries it again.
  const mark = useCallback(
    (id: string, state: CardState, error?: string) =>
      patch(id, { state, error, ticked: state === 'failed' }),
    [],
  )
  return { state, start, stop, reset, toggle, replace, mark }
}
