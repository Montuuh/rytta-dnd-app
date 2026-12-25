import { useEffect, useRef, useState } from 'react'
import { Alert, Button, NativeSelect, SegmentedControl, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Link2, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useAuth } from '@/features/auth'
import { dmPlaceHref } from '@/features/campaigns'
import { encountersQuery } from '@/features/combat'
import { GpInput } from '@/features/inventory'
import { questsQuery } from '@/features/quests'
import { newRequestId } from '@/shared/lib/request-id'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { economySnapshotQuery } from '../../api'
import { goldError, type GoldErrorCode } from '../../data/gold-repository'
import {
  goldPayload,
  planGold,
  reasonLimit,
  type GivePrefill,
  type GoldDraft,
  type GoldIssue,
  type Person,
} from '../../domain/gold'
import { useMoveGold, usePromises } from '../../gold-api'
import { formatGold } from '../format'
import { GoldPeople } from './gold-people'
import { useUndoNotice } from './use-undo-notice'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './gold.css'
import { ReasonAudience } from '@/shared/ui/reason-audience'

/**
 * Give gold and Charge gold (RYT-211) are one sheet with two directions, so the two never drift
 * apart: a bottom sheet on phones and a side drawer from 48em. It reads the DM's purses from the
 * Treasury snapshot, previews where every purse lands, asks why (the journal keeps it), and ends in
 * one action. Charging refuses a negative purse in words before the server has to. Afterwards a
 * notification offers Undo.
 */
export function GoldSheet({
  campaignId,
  direction,
  opened,
  prefill,
  onClose,
}: {
  campaignId: string
  direction: 'give' | 'charge'
  opened: boolean
  prefill?: GivePrefill | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const give = direction === 'give'
  const snapshot = useQuery({ ...economySnapshotQuery(userId, campaignId), enabled: opened })
  const quests = useQuery({ ...questsQuery(userId, campaignId), enabled: opened })
  const encounters = useQuery({ ...encountersQuery(userId, campaignId), enabled: opened })
  const promises = usePromises(campaignId, null, opened && Boolean(prefill?.promiseId))
  const promise = promises.data?.find((entry) => entry.id === prefill?.promiseId) ?? null
  const move = useMoveGold(campaignId)
  const announce = useUndoNotice(campaignId)
  // Read while rendering the first time: the drawer has not moved focus yet, so this is the opener.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null,
  )

  // What the DM has not touched follows the prefill and the promise as they load; touching a field
  // freezes it, so a late answer never overwrites typing.
  const [split, setSplit] = useState<'even' | 'each'>(give ? 'even' : 'each')
  const [totalTyped, setTotal] = useState<{ value: number | null } | null>(null)
  const [each, setEach] = useState<Record<string, number | null>>({})
  const [picked, setPicked] = useState<string[] | null>(prefill?.characterIds ?? null)
  const [reasonTyped, setReason] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)

  const people: Person[] = (snapshot.data?.characters ?? [])
    .filter((character) => character.status === 'active')
    .map((character) => ({ id: character.id, name: character.name, gold: character.gold }))
  const selected = picked ?? (give ? people.map((person) => person.id) : [])
  const total = totalTyped ? totalTyped.value : (promise?.gold ?? prefill?.amount ?? null)
  const reason =
    reasonTyped ??
    prefill?.reason ??
    (promise
      ? t('gold.promise.reason', { quest: promise.quest_title ?? t('gold.promise.noQuest') })
      : '')
  const defaultLink = promise?.quest_id
    ? `q:${promise.quest_id}`
    : prefill?.questId
      ? `q:${prefill.questId}`
      : prefill?.encounterId
        ? `e:${prefill.encounterId}`
        : ''
  const chosenLink = promise ? defaultLink : (link ?? defaultLink)

  const draft: GoldDraft = { direction, split, total, each, selected, reason }
  const plan = planGold(draft, people)

  const refs = {
    questId: chosenLink.startsWith('q:') ? chosenLink.slice(2) : null,
    encounterId: chosenLink.startsWith('e:')
      ? chosenLink.slice(2)
      : (promise?.encounter_id ?? null),
    promiseId: promise ? promise.id : null,
  }
  const payload = plan.issue ? null : goldPayload(draft, plan.paid, refs)

  // A retry after a failure repeats the same request; a changed draft is a new request.
  const request = useRef({ key: '', id: '' })
  const sending = useRef(false)
  const failure = useRef<HTMLDivElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const failedAt = move.isError ? move.submittedAt : 0
  useEffect(() => {
    if (failedAt) failure.current?.focus()
  }, [failedAt])

  // The fields arrive after the purses are read, later than the drawer's own focus: once, when they
  // show, focus goes to the first thing the DM fills (the total, or the first character to pick).
  const fields = Boolean(snapshot.data) && people.length > 0
  useEffect(() => {
    if (!fields) return
    const frame = requestAnimationFrame(() =>
      scroll.current
        ?.querySelector<HTMLElement>('[data-autofocus], .eco-check input')
        ?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [fields])

  const gp = (value: number) => t('economy.gp', { value: formatGold(value, i18n.language) })
  const edited = () => {
    if (move.isError) move.reset()
  }

  const submit = async () => {
    if (!payload || sending.current) return
    const key = JSON.stringify([direction, payload])
    if (request.current.key !== key) request.current = { key, id: newRequestId() }
    sending.current = true
    try {
      const result = await move.mutateAsync({ direction, payload, requestId: request.current.id })
      const names = new Intl.ListFormat(i18n.language, {
        style: 'long',
        type: 'conjunction',
      }).format(plan.paid.map((row) => row.name))
      announce(
        result,
        t(give ? 'gold.done.give' : 'gold.done.charge', {
          amount: gp(plan.total),
          names,
          reason: reason.trim(),
        }),
        opener,
      )
      onClose()
    } catch {
      // The purses the server saw may differ from the ones on screen: read them again.
      void snapshot.refetch()
    } finally {
      sending.current = false
    }
  }

  const code: GoldErrorCode | null = move.error ? goldError(move.error.message) : null
  const errorText = code
    ? t(
        `gold.error.${code === 'insufficient' || code === 'forbidden' || code === 'gone' || code === 'invalid' || code === 'stale' ? code : 'unavailable'}` as 'gold.error.unavailable',
      )
    : null

  const wait = (issue: GoldIssue) =>
    t(`gold.wait.${issue}` as 'gold.wait.nobody', {
      names: new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(
        plan.short.map((row) => row.name),
      ),
      count: plan.short.length,
    })

  let body
  if (snapshot.isPending)
    body = (
      <div role="status" className="eco-loading">
        <span className="visually-hidden">{t('gold.state.loading')}</span>
        <Skeleton className="tw:h-12 tw:w-full" />
        <Skeleton className="tw:h-40 tw:w-full" />
        <Skeleton className="tw:h-12 tw:w-full" />
      </div>
    )
  else if (!snapshot.data)
    body = (
      <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
        <p>
          {t(snapshot.error?.message === 'forbidden' ? 'gold.state.forbidden' : 'gold.state.error')}
        </p>
        {snapshot.error?.message !== 'forbidden' && (
          <Button variant="default" mt="sm" onClick={() => void snapshot.refetch()}>
            {t('common.retry')}
          </Button>
        )}
      </Alert>
    )
  else if (people.length === 0)
    body = (
      <Empty className="eco-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CoinsGlyph aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{t('gold.state.noCharactersTitle')}</EmptyTitle>
          <EmptyDescription>{t('gold.state.noCharactersBody')}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button component={Link} to={dmPlaceHref(campaignId, 'members')} onClick={onClose}>
            {t('gold.state.noCharactersAction')}
          </Button>
        </EmptyContent>
      </Empty>
    )
  else {
    const questOptions = (quests.data?.quests ?? []).map((quest) => ({
      value: `q:${quest.id}`,
      label: quest.title,
    }))
    const encounterOptions = (encounters.data ?? []).map((encounter) => ({
      value: `e:${encounter.id}`,
      label: encounter.name,
    }))
    const linkData = [
      { value: '', label: t('gold.link.none') },
      ...(questOptions.length ? [{ group: t('gold.link.quests'), items: questOptions }] : []),
      ...(encounterOptions.length
        ? [{ group: t('gold.link.encounters'), items: encounterOptions }]
        : []),
    ]
    body = (
      <>
        {promise && (
          <p className="gd-promise">
            <Link2 size={16} aria-hidden="true" />
            <span className="user-copy">
              {t('gold.promise.pays', {
                amount: promise.gold === null ? '' : gp(promise.gold),
                quest: promise.quest_title ?? t('gold.promise.noQuest'),
              })}
            </span>
          </p>
        )}
        <div className="eco-field">
          <span className="eco-legend" id="gd-split-label">
            {t('gold.split.label')}
          </span>
          <SegmentedControl
            fullWidth
            aria-labelledby="gd-split-label"
            className="gd-split"
            value={split}
            onChange={(value) => {
              edited()
              setSplit(value as 'even' | 'each')
            }}
            data={[
              { value: 'even', label: t(give ? 'gold.split.even' : 'gold.split.evenCharge') },
              { value: 'each', label: t('gold.split.each') },
            ]}
          />
        </div>
        {split === 'even' && (
          <GpInput
            data-autofocus
            label={t(give ? 'gold.total.give' : 'gold.total.charge')}
            description={
              total !== null &&
              selected.length > 0 &&
              Math.round(total * 100) % selected.length !== 0
                ? t('gold.total.hint')
                : undefined
            }
            value={total}
            readOnly={move.isPending}
            onChange={(value) => {
              edited()
              setTotal({ value })
            }}
          />
        )}
        <GoldPeople
          campaignId={campaignId}
          direction={direction}
          people={people}
          rows={plan.rows}
          selected={selected}
          split={split}
          each={each}
          locked={move.isPending}
          onToggle={(id) => {
            edited()
            setPicked(
              selected.includes(id) ? selected.filter((entry) => entry !== id) : [...selected, id],
            )
          }}
          onEach={(id, value) => {
            edited()
            setEach((current) => ({ ...current, [id]: value }))
          }}
        />
        <TextInput
          label={t('gold.reason.label')}
          // RYT-254 (Q2): whoever gets or pays the gold reads this reason in their news.
          description={
            <>
              {t(give ? 'gold.reason.giveHint' : 'gold.reason.chargeHint')}
              {selected.length > 0 && (
                <ReasonAudience>
                  {t('economy.reasonSeen', {
                    count: selected.length,
                    name: people.find((person) => person.id === selected[0])?.name ?? '',
                  })}
                </ReasonAudience>
              )}
            </>
          }
          inputWrapperOrder={['label', 'input', 'description', 'error']}
          maxLength={reasonLimit}
          required
          value={reason}
          readOnly={move.isPending}
          onChange={(event) => {
            edited()
            setReason(event.currentTarget.value)
          }}
        />
        {!promise && linkData.length > 1 && (
          <NativeSelect
            label={t('gold.link.label')}
            data={linkData}
            value={chosenLink}
            disabled={move.isPending}
            onChange={(event) => {
              edited()
              setLink(event.currentTarget.value)
            }}
          />
        )}
        {errorText && (
          <Alert ref={failure} tabIndex={-1} color="red" role="alert">
            {errorText}
          </Alert>
        )}
      </>
    )
  }

  const ready = snapshot.data && people.length > 0
  const footer = ready && (
    <div className="eco-actions">
      <p className="eco-wait" role="status">
        {plan.issue ? wait(plan.issue) : ''}
      </p>
      <Button
        size="md"
        fullWidth
        loading={move.isPending}
        disabled={Boolean(plan.issue)}
        type="submit"
      >
        {move.isError
          ? t('common.retry')
          : plan.total === 0
            ? t(give ? 'gold.give.title' : 'gold.charge.title')
            : t(give ? 'gold.give.action' : 'gold.charge.action', {
                count: plan.paid.length || selected.length,
                amount: gp(plan.total),
              })}
      </Button>
    </div>
  )

  const shared = {
    opened,
    onClose: () => !move.isPending && onClose(),
    title: t(give ? 'gold.give.title' : 'gold.charge.title'),
    closeOnEscape: !move.isPending,
    closeOnClickOutside: !move.isPending,
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
  }
  // Enter in a field sends the form while the action is enabled; a disabled action blocks it.
  const inner = (
    <form
      className="gd-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void submit()
      }}
    >
      <div className="eco-scroll" ref={scroll}>
        {body}
      </div>
      {footer}
    </form>
  )
  return phone ? (
    <Drawer
      {...shared}
      classNames={{ content: 'eco-drawer', body: 'eco-drawer-body' }}
      position="bottom"
      size="auto"
    >
      {inner}
    </Drawer>
  ) : (
    <Drawer
      {...shared}
      classNames={{ content: 'eco-drawer', body: 'eco-drawer-body' }}
      position="right"
      size="30rem"
    >
      {inner}
    </Drawer>
  )
}
