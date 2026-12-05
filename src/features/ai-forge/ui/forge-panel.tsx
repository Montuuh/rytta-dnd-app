import { Alert, Button, Group, Loader, Select, Stack, Text, Textarea } from '@mantine/core'
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import {
  bodyText,
  checkProposal,
  toDefinition,
  toHomebrew,
  toTemplate,
  type ImportEntry,
} from '@/features/ai-import'
import { challengeRatings, StatBlockView, type Baseline, type StatBlock } from '@/features/bestiary'
import type { EntryBody } from '@/features/glossary'
import { ItemIcon, rarities } from '@/features/inventory'
import type { ForgeContentKind, ForgedDraft, ForgePanelProps } from '@/shared/ui/ai-tools-context'
import {
  checkCr,
  crCorrection,
  itemEntry,
  roles,
  schools,
  type BaseItem,
  type CrCheck,
} from '../domain/forge'
import type { ForgeRequest } from '../data/repository'
import { aiErrorKey } from './error-text'
import { useForgeRequest } from './use-forge'
import './forge.css'

type Fields = Record<string, string>

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1)

const defaultFields = (kind: ForgeContentKind, partyCr: string): Fields =>
  kind === 'creature'
    ? { cr: partyCr, role: 'brute' }
    : kind === 'spell'
      ? { level: '1', school: 'evocation' }
      : kind === 'item'
        ? { rarity: 'uncommon' }
        : {}

/** The tool a request is running, as the reader understands it. */
export function StepLine({ step, correcting }: { step: string | null; correcting: boolean }) {
  const { t } = useTranslation()
  const text = correcting
    ? t('aiForge.step.correcting')
    : step
      ? t(`aiForge.step.${step}` as 'aiForge.step.party', {
          defaultValue: t('aiForge.step.reading'),
        })
      : t('aiForge.step.writing')
  return (
    <Group gap="xs" wrap="nowrap" role="status" aria-live="polite" className="afg-step">
      <Loader size="xs" aria-hidden="true" />
      <Text size="sm">{text}</Text>
    </Group>
  )
}

function Preview({
  entry,
  language,
  check,
}: {
  entry: ImportEntry
  language: 'es' | 'en'
  check: CrCheck | null
}) {
  const { t } = useTranslation()
  const name = (language === 'es' ? entry.name_es : entry.name_en) || entry.name_en || entry.name_es
  if (entry.kind === 'creature')
    return (
      <div className="afg-preview">
        <StatBlockView block={entry.data[language] as StatBlock} level={3} />
        {check?.low && (
          <Text
            size="sm"
            className={check.off ? 'afg-cr afg-cr-off' : 'afg-cr'}
            role={check.off ? 'alert' : undefined}
          >
            {check.off
              ? t('aiForge.cr.off', {
                  low: check.low,
                  high: check.high,
                  requested: check.requested,
                })
              : t('aiForge.cr.ok', {
                  cr: check.low === check.high ? check.low : `${check.low}–${check.high}`,
                  requested: check.requested,
                })}
          </Text>
        )}
      </div>
    )
  if (entry.kind === 'item') {
    const body = entry.data[language] as { description?: string } | undefined
    const index = entry.data.index as { icon?: string; rarity?: string }
    return (
      <div className="afg-preview afg-item">
        <ItemIcon icon={index.icon ?? 'gift'} size={44} />
        <div className="tw:min-w-0">
          <h3 className="afg-name">{name}</h3>
          {index.rarity && (
            <Text size="sm" c="dimmed">
              {t(`inventory.rarity.${index.rarity}` as 'inventory.rarity.rare')}
            </Text>
          )}
          <Text size="sm" className="afg-text">
            {body?.description}
          </Text>
        </div>
      </div>
    )
  }
  const body = entry.data[language] as EntryBody | undefined
  return (
    <div className="afg-preview">
      <h3 className="afg-name">{name}</h3>
      {body && (
        <>
          <Text size="sm" fw={600}>
            {body.summary}
          </Text>
          <Text size="sm" className="afg-text">
            {bodyText(body)}
          </Text>
        </>
      )}
    </div>
  )
}

/**
 * RYT-192 (ADR 062, P1 A to P6 A): "Describe" as one more way to create. A description and the
 * kind's fields, a preview Rytta checks (a creature's CR against the request, corrected once),
 * "Change…" to revise it, "Another version" and "Open in the editor".
 */
export function ForgePanel({
  campaignId,
  target = 'campaign',
  partyCr,
  spend,
  kind: firstKind,
  kinds,
  onDraft,
  onBack,
  baselines,
  embedded = false,
  onPending,
  purpose,
  base,
}: ForgePanelProps & {
  campaignId: string | null
  target?: 'campaign' | 'library'
  partyCr: string
  spend?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const language: 'es' | 'en' = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const [kind, setKind] = useState<ForgeContentKind>(firstKind)
  const [text, setText] = useState('')
  const [fields, setFields] = useState<Fields>(() => defaultFields(firstKind, partyCr))
  const [entry, setEntry] = useState<ImportEntry | null>(null)
  // RYT-221: the Forge's word to the DM on why a Player's item is fair.
  const [balanceNote, setBalanceNote] = useState('')
  const [check, setCheck] = useState<CrCheck | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [change, setChange] = useState('')
  const forge = useForgeRequest(campaignId)
  const box = useRef<HTMLTextAreaElement>(null)
  const changeBox = useRef<HTMLTextAreaElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const stop = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const lines = (baselines ?? []) as Baseline[]
  // Every new or revised draft takes focus once, so a screen reader hears what came back.
  const shown = useRef<ImportEntry | null>(null)
  useEffect(() => {
    if (entry && shown.current !== entry) {
      shown.current = entry
      result.current?.focus()
    }
  }, [entry])
  // The pressed control goes away while the Forge works or when it fails: focus moves to "Stop",
  // then to the box the person writes in.
  const phase = forge.state.phase
  useEffect(() => {
    const inside = panel.current?.contains(document.activeElement)
    if (phase === 'working' && !inside) stop.current?.focus()
    if ((phase === 'error' || problem) && !inside) (changeBox.current ?? box.current)?.focus()
  }, [phase, problem])
  // A paid draft on screen, or one being written, makes the editor ask before it closes.
  const pending = entry !== null || phase === 'working'
  useEffect(() => onPending?.(pending), [pending, onPending])
  /** "Stop" goes away with the request: focus returns to the box the person writes in. */
  const stopNow = () => {
    forge.stop()
    requestAnimationFrame(() => (changeBox.current ?? box.current)?.focus())
  }

  const request = (extra: Partial<ForgeRequest> = {}): ForgeRequest => ({
    kind,
    target,
    language,
    request: text.trim(),
    fields,
    ...(purpose ? { purpose } : {}),
    ...extra,
  })

  /** Reads the reply's entry, checks it and, for a creature off its CR, asks once for a fix. */
  const finish = async (raw: unknown, input: ForgeRequest, corrected: boolean) => {
    const entries = (raw as { entries?: unknown[] } | null)?.entries ?? []
    const checked = entries.length ? checkProposal(entries[0], target, language) : null
    if (!checked?.ok || checked.entry.kind !== kind) {
      setProblem(checked && !checked.ok ? checked.problem : 'empty')
      return
    }
    const next = checked.entry
    const note = (entries[0] as { balance_note?: unknown } | null)?.balance_note
    setBalanceNote(typeof note === 'string' ? note.trim().slice(0, 1000) : '')
    if (next.kind === 'creature' && fields.cr && lines.length) {
      const block = next.data[language] as StatBlock
      const result = checkCr(block, fields.cr, lines)
      if (result.off && !corrected) {
        const fixed = await forge.run(
          { ...input, previous: next, change: crCorrection(result, block, lines) },
          { correcting: true },
        )
        if (fixed) return finish(fixed.result, input, true)
      }
      setCheck(result)
    } else setCheck(null)
    setEntry(next)
  }

  // RYT-224: a change revises the item as it is; the box says what to change.
  const baseEntry = base && kind === 'item' ? itemEntry(base as BaseItem, language) : null
  const create = async (extra: Partial<ForgeRequest> = {}) => {
    setProblem(null)
    const input = baseEntry
      ? request({ request: '', fields: {}, previous: baseEntry, change: text.trim(), ...extra })
      : request(extra)
    const done = await forge.run(input)
    if (done) await finish(done.result, request(), false)
  }

  const open = () => {
    if (!entry) return
    const source = t('aiForge.source')
    let draft: ForgedDraft
    if (target === 'library') draft = { kind: 'entry', entry }
    else if (entry.kind === 'creature') {
      const template = toTemplate(entry, language, source)
      const index = entry.data.index as { size?: string[]; type: string; cr: string }
      draft = {
        kind: 'creature',
        block: template.stat_block,
        core: {
          size: index.size?.[0] ?? 'medium',
          type: index.type,
          cr: index.cr,
          legendary: template.legendary_max,
        },
        requestedCr: check?.off ? check.requested : null,
      }
    } else if (entry.kind === 'item')
      draft = {
        kind: 'item',
        draft: toDefinition(entry, language, source),
        ...(purpose && balanceNote ? { balanceNote } : {}),
      }
    else draft = { kind: 'glossary', draft: toHomebrew(entry, language, source) }
    onDraft(draft)
  }

  const working = forge.state.phase === 'working'
  const primary = embedded ? 'light' : 'filled'
  // A Player's Forge sits inside the proposal form: a form of its own would submit that one.
  const nested = purpose === 'proposal'
  // Typed as a form: the div gets no submit handler.
  const Shell = (nested ? 'div' : 'form') as 'form'
  const revise = () => {
    if (!change.trim()) return
    const previous = entry
    void (async () => {
      setProblem(null)
      const done = await forge.run(request({ previous, change: change.trim() }))
      if (done) {
        setChange('')
        await finish(done.result, request(), false)
      }
    })()
  }
  const failure =
    problem !== null
      ? t(`aiForge.problem.${problem}` as 'aiForge.problem.empty', {
          defaultValue: t('aiForge.problem.empty'),
        })
      : forge.state.phase === 'error'
        ? t(aiErrorKey(forge.state.code))
        : null
  const select = (name: string, label: string, data: { value: string; label: string }[]) => (
    <Select
      label={label}
      value={fields[name] ?? null}
      onChange={(value) => value && setFields((current) => ({ ...current, [name]: value }))}
      data={data}
      allowDeselect={false}
      disabled={working}
      comboboxProps={{ zIndex: 420 }}
      className="afg-field"
    />
  )

  if (entry)
    return (
      <Stack gap="md" className="afg-panel" ref={panel}>
        <div ref={result} tabIndex={-1} className="afg-result" aria-label={t('aiForge.draft')}>
          <Preview entry={entry} language={language} check={check} />
        </div>
        {working ? (
          <Group justify="space-between" wrap="nowrap">
            <StepLine
              step={forge.state.phase === 'working' ? forge.state.step : null}
              correcting={false}
            />
            <Button ref={stop} variant="default" onClick={stopNow}>
              {t('aiImport.stop')}
            </Button>
          </Group>
        ) : (
          <Shell
            className="afg-change"
            {...(nested
              ? {}
              : {
                  onSubmit: (event: FormEvent) => {
                    event.preventDefault()
                    revise()
                  },
                })}
          >
            <Textarea
              ref={changeBox}
              label={t('aiForge.change')}
              placeholder={t('aiForge.changeHint')}
              value={change}
              onChange={(event) => setChange(event.currentTarget.value)}
              autosize
              minRows={2}
              maxRows={4}
              maxLength={800}
            />
            <Button
              type={nested ? 'button' : 'submit'}
              variant="default"
              disabled={!change.trim()}
              onClick={nested ? revise : undefined}
            >
              {t('aiForge.changeRun')}
            </Button>
          </Shell>
        )}
        {failure && (
          <Alert color="red" role="alert">
            {failure}
          </Alert>
        )}
        <Group justify="space-between" gap="xs" className="afg-actions">
          <Button
            variant="subtle"
            disabled={working}
            // The current draft stays until the new one arrives, so "Stop" keeps it. The pressed
            // button goes away while it works: "Stop" takes the focus.
            onClick={() => {
              void create()
              requestAnimationFrame(() => stop.current?.focus())
            }}
          >
            {t('aiForge.another')}
          </Button>
          <Button variant={primary} disabled={working} onClick={open}>
            {target === 'library' ? t('aiForge.use') : t('aiForge.open')}
          </Button>
        </Group>
      </Stack>
    )

  return (
    <Shell
      ref={panel as unknown as RefObject<HTMLFormElement>}
      className="afg-panel"
      {...(nested
        ? {}
        : {
            onSubmit: (event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              // Only "Create draft" submits: a click on "Stop" must never start a request.
              const submitter = (event.nativeEvent as SubmitEvent).submitter
              if (submitter && submitter.dataset.create === undefined) return
              if (text.trim() && !working) void create()
            },
          })}
    >
      <Stack gap="md">
        {kinds && kinds.length > 1 && (
          <Select
            label={t('aiForge.kind')}
            value={kind}
            onChange={(value) => {
              if (!value) return
              setKind(value as ForgeContentKind)
              setFields(defaultFields(value as ForgeContentKind, partyCr))
            }}
            data={kinds.map((value) => ({ value, label: t(`aiForge.kinds.${value}`) }))}
            allowDeselect={false}
            disabled={working}
            comboboxProps={{ zIndex: 420 }}
          />
        )}
        <Textarea
          ref={box}
          data-autofocus
          label={baseEntry ? t('aiForge.describe.change') : t(`aiForge.describe.${kind}`)}
          placeholder={
            baseEntry ? t('aiForge.placeholder.change') : t(`aiForge.placeholder.${kind}`)
          }
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          autosize
          minRows={3}
          maxRows={10}
          maxLength={baseEntry ? 800 : 2000}
          readOnly={working}
        />
        {kind === 'creature' && (
          <Group grow gap="sm" align="flex-start" wrap="wrap">
            {select(
              'cr',
              t('bestiary.cr'),
              challengeRatings.map((cr) => ({ value: cr, label: cr })),
            )}
            {select(
              'role',
              t('aiForge.role'),
              roles.map((role) => ({ value: role, label: t(`bestiary.arch.${role}`) })),
            )}
          </Group>
        )}
        {kind === 'spell' && (
          <Group grow gap="sm" align="flex-start" wrap="wrap">
            {select(
              'level',
              t('aiForge.level'),
              Array.from({ length: 10 }, (_, level) => ({
                value: String(level),
                label: level === 0 ? t('aiImport.cantrip') : String(level),
              })),
            )}
            {select(
              'school',
              t('aiForge.school'),
              schools.map((school) => ({
                value: school,
                label: capitalize(t(`glossary.school.${school}`)),
              })),
            )}
          </Group>
        )}
        {kind === 'item' &&
          !baseEntry &&
          select(
            'rarity',
            t('aiForge.rarity'),
            rarities.map((rarity) => ({ value: rarity, label: t(`inventory.rarity.${rarity}`) })),
          )}
        {kind === 'creature' && target === 'campaign' && (
          <Text size="sm" c="dimmed">
            {t('aiForge.partyCr', { cr: partyCr })}
          </Text>
        )}
        {failure && (
          <Alert color="red" role="alert">
            {failure}
          </Alert>
        )}
        {working ? (
          <Group key="working" justify="space-between" wrap="nowrap">
            <StepLine
              step={forge.state.phase === 'working' ? forge.state.step : null}
              correcting={forge.state.phase === 'working' && forge.state.correcting}
            />
            <Button ref={stop} type="button" variant="default" onClick={stopNow}>
              {t('aiImport.stop')}
            </Button>
          </Group>
        ) : (
          <Group key="idle" justify="space-between" gap="xs" className="afg-actions">
            {onBack ? (
              <Button variant="subtle" onClick={onBack}>
                {t('bestiary.start.back')}
              </Button>
            ) : (
              <span />
            )}
            <Button
              type={nested ? 'button' : 'submit'}
              data-create=""
              variant={primary}
              disabled={!text.trim()}
              onClick={nested ? () => !working && void create() : undefined}
            >
              {t('aiForge.create')}
            </Button>
          </Group>
        )}
        {spend}
      </Stack>
    </Shell>
  )
}
