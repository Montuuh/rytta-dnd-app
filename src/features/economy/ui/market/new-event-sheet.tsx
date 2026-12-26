import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Chip, Radio, Switch, Textarea, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { newRequestId } from '@/shared/lib/request-id'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/kit/empty'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { errorCode, type MarketErrorCode } from '../../data/market-repository'
import {
  ACTIVE_LIMIT,
  LINE_LIMIT,
  MAX_PERCENT,
  MIN_PERCENT,
  NAME_LIMIT,
  draftIssue,
  emptyDraft,
  marketCategories,
  percentPresets,
  previewStart,
  startPayload,
  templates,
  type Draft,
  type MarketCategory,
  type TemplateKey,
} from '../../domain/market'
import type { Snapshot } from '../../domain/snapshot'
import { useStartMarketEvent } from '../../market-api'
import { Stepper } from '../stepper'
import { PriceRows } from './price-rows'
import { useMarketText } from './use-market-text'
import { ShopGlyph } from '@/shared/ui/glyphs/drawings/shop'
import { tabRow } from '@/shared/ui/tab-row'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './market.css'

type Choice = TemplateKey | 'blank'

/**
 * Start a market event (RYT-212). One sheet, top to bottom: a starting point, the name, the
 * categories and shops it touches, the percent, the notice Players read, and what that changes
 * before→after. The preview is the same arithmetic the server runs; the one primary action starts
 * the event in a single step. A bottom sheet on phones, a side drawer from 48em.
 */
export function NewEventSheet({
  campaignId,
  snapshot,
  opened,
  onClose,
}: {
  campaignId: string
  snapshot: Snapshot
  opened: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const text = useMarketText()
  const start = useStartMarketEvent(campaignId)
  const shops = snapshot.shops
  const only = shops.length === 1 ? [shops[0]!.id] : []
  const [choice, setChoice] = useState<Choice>('blank')
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft, shopIds: only })
  const [lineOn, setLineOn] = useState(false)
  const [line, setLine] = useState('')
  // Once the DM flips the switch, a template leaves it alone.
  const [switchTouched, setSwitchTouched] = useState(false)

  // A sheet opened again starts clean: the previous draft belongs to the previous event.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (opened && !wasOpen.current) {
      setChoice('blank')
      setDraft({ ...emptyDraft, shopIds: only })
      setLineOn(false)
      setLine('')
      setSwitchTouched(false)
      start.reset()
    }
    wasOpen.current = opened
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the sheet opens
  }, [opened])

  const pick = (next: Choice) => {
    const previous = choice
    setChoice(next)
    if (next === 'blank') return
    const template = templates.find((entry) => entry.key === next)!
    const nameOf = (key: Choice) =>
      key === 'blank' ? '' : t(`market.template.${key}` as 'market.template.siege')
    const lineOf = (key: Choice) =>
      key === 'blank' ? '' : t(`market.template.${key}.line` as 'market.template.siege.line')
    // A template fills what is empty or still the previous template own wording, never typing.
    setDraft((current) => ({
      ...current,
      name:
        current.name.trim() === '' || current.name === nameOf(previous)
          ? nameOf(next)
          : current.name,
      percent: template.percent,
      categories: [...template.categories],
    }))
    // The notice text is replaced only while it is empty or still the previous template own
    // wording; the switch is turned on only if the DM never touched it.
    if (line.trim() === '' || line === lineOf(previous)) setLine(lineOf(next))
    if (!switchTouched) setLineOn(true)
  }

  const full = useMemo<Draft>(
    () => ({ ...draft, line: lineOn ? line : null }),
    [draft, lineOn, line],
  )
  const rows = useMemo(() => previewStart(snapshot, full), [snapshot, full])
  const issue = draftIssue(snapshot, full, rows)
  const touched = new Set(rows.map((row) => row.shopId)).size

  // A retry after a failure repeats the request (and the event id); a changed draft is a new one.
  const attempt = useRef({ key: '', eventId: '', requestId: '' })
  const sending = useRef(false)
  const failure = useRef<HTMLDivElement>(null)
  const failedAt = start.isError ? start.submittedAt : 0
  useEffect(() => {
    if (failedAt) {
      failure.current?.focus()
      failure.current?.scrollIntoView({ block: 'center' })
    }
  }, [failedAt])
  const edited = () => {
    if (start.isError) start.reset()
  }
  const change = (patch: Partial<Draft>) => {
    edited()
    setDraft((current) => ({ ...current, ...patch }))
  }

  const submit = async () => {
    if (issue || sending.current) return
    const payload = startPayload(full)
    const key = JSON.stringify(payload)
    if (attempt.current.key !== key)
      attempt.current = { key, eventId: newRequestId(), requestId: newRequestId() }
    sending.current = true
    try {
      const result = await start.mutateAsync({
        eventId: attempt.current.eventId,
        payload,
        requestId: attempt.current.requestId,
      })
      notifications.show({
        message: t('market.started', { name: payload.name, count: result.changed.length }),
        closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
      })
      onClose()
    } catch {
      /* the alert below words it; a stale screen was already read again */
    } finally {
      sending.current = false
    }
  }

  const code: MarketErrorCode | null = errorCode(start.error)
  const blocked = start.isPending

  const categoryList = marketCategories as readonly MarketCategory[]
  const body = (
    <>
      <Radio.Group
        className="eco-field"
        value={choice}
        onChange={(value) => {
          edited()
          pick(value as Choice)
        }}
        label={t('market.template.label')}
        classNames={{ label: 'eco-legend' }}
      >
        <div className="rows">
          {[...templates.map((entry) => entry.key), 'blank' as const].map((key) => {
            const template = templates.find((entry) => entry.key === key)
            return (
              <Radio
                key={key}
                value={key}
                className="mk-choice"
                label={t(`market.template.${key}` as 'market.template.siege')}
                description={
                  template
                    ? `${text.percent(template.percent)} · ${text.categories(template.categories)}`
                    : undefined
                }
              />
            )
          })}
        </div>
      </Radio.Group>

      <TextInput
        label={t('market.name.label')}
        description={t('market.name.hint')}
        maxLength={NAME_LIMIT}
        required
        value={draft.name}
        readOnly={blocked}
        onChange={(event) => change({ name: event.currentTarget.value })}
      />

      <Checkbox.Group
        className="eco-field"
        label={t('market.categories.legend')}
        description={
          <Button
            aria-label={
              draft.categories.length === categoryList.length
                ? t('market.categories.noneName')
                : t('market.categories.allName')
            }
            variant="subtle"
            className="mk-toggle"
            disabled={blocked}
            onClick={() =>
              change({
                categories:
                  draft.categories.length === categoryList.length ? [] : [...categoryList],
              })
            }
          >
            {draft.categories.length === categoryList.length
              ? t('market.categories.none')
              : t('market.categories.all')}
          </Button>
        }
        classNames={{ label: 'eco-legend', description: 'mk-group-toggle' }}
        value={draft.categories}
        onChange={(value) => change({ categories: value as MarketCategory[] })}
      >
        <div className="rows mk-checks-two">
          {categoryList.map((key) => (
            <Checkbox
              key={key}
              value={key}
              className="eco-check"
              disabled={blocked}
              label={text.capitalize(text.category(key))}
            />
          ))}
        </div>
      </Checkbox.Group>

      {shops.length === 0 ? (
        <Empty className="eco-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShopGlyph aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t('market.shops.empty.title')}</EmptyTitle>
            <EmptyDescription>{t('market.shops.empty.body')}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button component={Link} to={`/campaign/${campaignId}/shops`} onClick={onClose}>
              {t('market.shops.empty.action')}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <Checkbox.Group
          className="eco-field"
          label={t('market.shops.legend')}
          description={
            shops.length > 1 ? (
              <Button
                aria-label={
                  draft.shopIds.length === shops.length
                    ? t('market.shops.noneName')
                    : t('market.shops.allName')
                }
                variant="subtle"
                className="mk-toggle"
                disabled={blocked}
                onClick={() =>
                  change({
                    shopIds:
                      draft.shopIds.length === shops.length ? [] : shops.map((shop) => shop.id),
                  })
                }
              >
                {draft.shopIds.length === shops.length
                  ? t('market.shops.none')
                  : t('market.shops.all')}
              </Button>
            ) : undefined
          }
          classNames={{ label: 'eco-legend', description: 'mk-group-toggle' }}
          value={draft.shopIds}
          onChange={(value) => change({ shopIds: value })}
        >
          <div className="rows">
            {shops.map((shop) => (
              <Checkbox
                key={shop.id}
                value={shop.id}
                className="eco-check"
                disabled={blocked}
                label={<span className="user-copy">{shop.name}</span>}
              />
            ))}
          </div>
        </Checkbox.Group>
      )}

      <div className="eco-field">
        <span className="eco-legend" id="mk-percent-label">
          {t('market.percent.label')}
        </span>
        <div className="mk-percent">
          <Stepper
            name={t('market.percent.label')}
            labelledBy="mk-percent-label"
            repeat
            disabled={blocked}
            value={draft.percent}
            min={MIN_PERCENT}
            max={MAX_PERCENT}
            step={5}
            format={text.percent}
            onChange={(value) => {
              // 0 % changes nothing: the stepper steps over it.
              const next = value === 0 ? (draft.percent > 0 ? -5 : 5) : value
              change({ percent: next })
            }}
          />
        </div>
        <Chip.Group
          value={percentPresets.some((p) => p === draft.percent) ? String(draft.percent) : ''}
          onChange={(value) => change({ percent: Number(value) })}
        >
          <div
            ref={tabRow}
            className="key-strip mk-presets"
            data-grow
            role="group"
            aria-label={t('market.percent.presets')}
          >
            {percentPresets.map((value) => (
              <Chip key={value} value={String(value)} disabled={blocked}>
                {text.percent(value)}
              </Chip>
            ))}
          </div>
        </Chip.Group>
      </div>

      <div className="eco-field">
        <Switch
          className="eco-switch"
          label={t('market.line.switch')}
          checked={lineOn}
          disabled={blocked}
          onChange={(event) => {
            edited()
            setSwitchTouched(true)
            setLineOn(event.currentTarget.checked)
          }}
        />
        {lineOn && (
          <Textarea
            label={t('market.line.label')}
            autosize
            minRows={2}
            maxRows={4}
            maxLength={LINE_LIMIT}
            readOnly={blocked}
            value={line}
            onChange={(event) => {
              edited()
              setLine(event.currentTarget.value)
            }}
          />
        )}
      </div>

      <section className="mk-preview" aria-labelledby="mk-preview-title">
        <h3 id="mk-preview-title" className="eco-h">
          {t('market.preview.title')}
        </h3>
        <p className="mk-count tabular" role="status">
          {rows.length === 0
            ? '—'
            : `${t('market.preview.prices', { count: rows.length })} ${t('market.preview.inShops', { count: touched })}`}
        </p>
        <PriceRows rows={rows} snapshot={snapshot} label={t('market.preview.rows')} />
      </section>

      {code && (
        <Alert ref={failure} tabIndex={-1} color="red" role="alert">
          {t(`market.error.${code}` as 'market.error.unavailable', { limit: ACTIVE_LIMIT })}
        </Alert>
      )}
    </>
  )

  const footer = (
    <div className="eco-actions">
      {issue && (
        <p className="eco-wait" role="status">
          {t(`market.wait.${issue}` as 'market.wait.name', { limit: ACTIVE_LIMIT })}
        </p>
      )}
      <Button
        size="md"
        fullWidth
        loading={start.isPending}
        disabled={Boolean(issue)}
        onClick={() => void submit()}
      >
        {start.isError ? t('common.retry') : t('market.start')}
      </Button>
    </div>
  )

  const shared = {
    opened,
    onClose: () => !start.isPending && onClose(),
    title: t('market.sheet.title'),
    closeOnEscape: !start.isPending,
    closeOnClickOutside: !start.isPending,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
    classNames: {
      content: 'eco-drawer',
      body: 'eco-drawer-body',
    },
  }
  const inner = (
    <>
      <div className="eco-scroll">{body}</div>
      {footer}
    </>
  )
  return phone ? (
    <Drawer {...shared} position="bottom" size="auto">
      {inner}
    </Drawer>
  ) : (
    <Drawer {...shared} position="right" size="32rem">
      {inner}
    </Drawer>
  )
}
