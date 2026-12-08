import { useEffect, useRef, useState } from 'react'
import {
  Button,
  Checkbox,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Text,
  TextInput,
} from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useChronicleWrites } from '../api'
import {
  certainties,
  factLimit,
  statusValues,
  type Certainty,
  type Fact,
  type FactDraft,
  type StatusValue,
} from '../domain/chronicle'
import { useSaveFailed } from './feedback'
import { factText } from './words'

type Kind = Fact['kind']

/**
 * Adds a status or a milestone to a life line, or edits one where it stands (F1 A): the kind can
 * change while editing, and what happened reads before how sure it is.
 */
export function FactComposer({
  personId,
  episode,
  dm,
  editing,
  onDone,
  initialKind = 'status',
  initialBody = '',
  initialSecret = false,
  onSaved,
  focusFirst = false,
  cancellable = false,
}: {
  personId: string
  episode: number
  dm: boolean
  editing: Fact | null
  /** After a save (with the saved fact) or a cancel (with what was typed). */
  onDone: (saved?: Fact, typed?: string) => void
  /** RYT-217: the book opens it on a status or a milestone, and hears what was saved. */
  initialKind?: Kind
  onSaved?: (fact: Fact) => void
  /** M1 A: what was typed on the quick line before «More» opened the whole composer. */
  initialBody?: string
  /** R2 A: a new fact starts with the DM's last choice. */
  initialSecret?: boolean
  /** RYT-217: opened from a mention's action, the composer takes focus on its kind. */
  focusFirst?: boolean
  /** A new fact's composer opened on request offers Cancel too. */
  cancellable?: boolean
}) {
  const { t } = useTranslation()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  // A new fact keeps its id until it is saved, so a retried Add never makes two.
  const [newId, setNewId] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<Kind>(editing?.kind ?? initialKind)
  const [from, setFrom] = useState<number | null>(editing?.from_episode ?? null)
  const [until, setUntil] = useState<number | null>(editing?.until_episode ?? null)
  const [status, setStatus] = useState<StatusValue>(editing?.status ?? 'alive')
  const [body, setBody] = useState(editing?.body ?? initialBody)
  const [certainty, setCertainty] = useState<Certainty>(editing?.certainty ?? 'confirmed')
  const [secret, setSecret] = useState(editing?.dm_only ?? initialSecret)
  const [problem, setProblem] = useState<'until' | 'body' | 'other' | null>(null)
  const start = from ?? episode
  const saving = writes.fact.isPending
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!focusFirst) return
    const form = formRef.current
    const typed = form?.querySelector<HTMLInputElement>('input[data-body]')
    if (typed?.value) typed.focus()
    else form?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus()
    form?.scrollIntoView({ block: 'nearest' })
  }, [focusFirst])

  const submit = async () => {
    const text = body.trim()
    if (kind === 'status' && until !== null && until <= start) return setProblem('until')
    if (kind === 'milestone' && !text) return setProblem('body')
    if (kind === 'status' && status === 'other' && !text) return setProblem('other')
    setProblem(null)
    const draft: FactDraft = {
      person_id: personId,
      kind,
      status: kind === 'status' ? status : null,
      body: kind === 'status' && status !== 'other' ? '' : text,
      certainty,
      from_episode: start,
      until_episode: kind === 'status' ? until : null,
      dm_only: dm && secret,
    }
    try {
      const saved = await writes.fact.mutateAsync({
        id: editing?.id ?? newId,
        revision: editing?.revision ?? null,
        draft,
      })
      onSaved?.(saved)
      setNewId(crypto.randomUUID())
      setBody('')
      setUntil(null)
      setFrom(null)
      onDone(saved)
    } catch (error) {
      failed(error)
    }
  }

  const bodyField = kind === 'milestone' || status === 'other'
  const title = editing
    ? t('chronicles.add.editing', { text: factText(t, editing) })
    : t('chronicles.add.title')
  const untilError = `chr-until-error-${editing?.id ?? newId}`
  const bodyInput = (
    <TextInput
      data-body
      autoFocus={editing?.kind === 'milestone'}
      label={kind === 'milestone' ? t('chronicles.add.milestone') : t('chronicles.add.other')}
      placeholder={
        kind === 'milestone'
          ? t('chronicles.add.milestonePlaceholder')
          : t('chronicles.add.otherPlaceholder')
      }
      value={body}
      maxLength={factLimit}
      error={
        problem === 'body'
          ? t('chronicles.add.bodyError')
          : problem === 'other'
            ? t('chronicles.add.otherError')
            : undefined
      }
      onChange={(event) => setBody(event.currentTarget.value)}
    />
  )
  return (
    <form
      ref={formRef}
      className="chr-composer"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      // M3: Escape cancels the composer alone; an open list closes first, the sheet stays.
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        if ((event.target as HTMLElement).getAttribute('aria-expanded') === 'true') return
        if (!editing && !cancellable) return
        event.preventDefault()
        event.stopPropagation()
        onDone(undefined, body.trim())
      }}
    >
      <Text component="h3" className="chr-composer-title user-copy">
        {title}
      </Text>
      <Group gap="xs" align="flex-end" wrap="wrap">
        <SegmentedControl
          aria-label={t('chronicles.add.kind')}
          value={kind}
          onChange={(value) => {
            setKind(value as Kind)
            setProblem(null)
          }}
          data={[
            { value: 'status', label: t('chronicles.kind.status') },
            { value: 'milestone', label: t('chronicles.kind.milestone') },
          ]}
        />
        <Group gap="xs" align="flex-end" wrap="nowrap" className="chr-episodes">
          <NumberInput
            className="chr-episode-input"
            label={t('chronicles.add.from')}
            value={start}
            min={1}
            max={999}
            allowDecimal={false}
            allowNegative={false}
            hideControls
            autoFocus={editing?.kind === 'status'}
            onChange={(value) => setFrom(typeof value === 'number' ? value : null)}
          />
          {kind === 'status' && (
            <NumberInput
              className="chr-episode-input"
              label={t('chronicles.add.until')}
              placeholder="—"
              value={until ?? ''}
              min={2}
              max={1000}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              error={problem === 'until'}
              aria-describedby={problem === 'until' ? untilError : undefined}
              onChange={(value) => setUntil(typeof value === 'number' ? value : null)}
            />
          )}
        </Group>
      </Group>
      {problem === 'until' && (
        <Text id={untilError} c="red" size="sm" role="alert">
          {t('chronicles.add.untilError', { from: start })}
        </Text>
      )}
      {kind === 'milestone' && bodyInput}
      <Group gap="xs" align="flex-end" wrap="wrap">
        {kind === 'status' && (
          <Select
            className="chr-select"
            label={t('chronicles.add.status')}
            value={status}
            allowDeselect={false}
            onChange={(value) => value && setStatus(value as StatusValue)}
            data={statusValues.map((value) => ({
              value,
              label: t(`chronicles.status.${value}`),
            }))}
          />
        )}
        <Select
          className="chr-select"
          label={t('chronicles.add.certainty')}
          value={certainty}
          allowDeselect={false}
          onChange={(value) => value && setCertainty(value as Certainty)}
          data={certainties.map((value) => ({
            value,
            label: t(`chronicles.certainty.${value}`),
          }))}
        />
      </Group>
      {kind === 'status' && bodyField && bodyInput}
      <Group gap="xs" align="center" wrap="wrap">
        {dm && (
          <Checkbox
            className="chr-secret"
            label={t('chronicles.dmOnly')}
            checked={secret}
            onChange={(event) => setSecret(event.currentTarget.checked)}
          />
        )}
        <Group gap="xs" ml="auto">
          {(editing || cancellable) && (
            <Button variant="default" onClick={() => onDone(undefined, body.trim())}>
              {t('chronicles.add.cancel')}
            </Button>
          )}
          <Button type="submit" variant="light" loading={saving}>
            {editing ? t('chronicles.add.save') : t('chronicles.add.submit')}
          </Button>
        </Group>
      </Group>
    </form>
  )
}
