import { useEffect, useId, useRef, useState } from 'react'
import { Alert, Button, Group, Loader, Stack, Text, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronRight, Copy, MessageCircle, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { adminFailureQuery, adminFailuresQuery, useResolveFailure } from '../api'
import { buildParts, failureReport, type FailureDetail, type FailureRow } from '../domain/failures'
import { AdminLoadError } from './admin-load-error'
import { useDate } from './use-date'

/** The name of the screen at an address, as its page is titled; null for a campaign's own home. */
export type PlaceTitle = (place: string) => string | null

function useFailureTitle(placeTitle: PlaceTitle) {
  const { t } = useTranslation()
  return ({ kind, place, note }: Pick<FailureRow, 'kind' | 'place'> & { note?: string | null }) =>
    kind === 'told' && note
      ? t('superAdmin.failures.told', { note })
      : t(`superAdmin.failures.${kind === 'told' ? 'toldTitle' : kind}`, {
          place: placeTitle(place) ?? t('superAdmin.failures.home'),
        })
}

/** RYT-276 (F5 A): each failure once, with how many times it has happened, and what was told. */
export function FailuresTab({ placeTitle }: { placeTitle: PlaceTitle }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const [params, setParams] = useSearchParams()
  const list = useQuery(adminFailuresQuery(state.user!.id))
  const selected = params.get('failure')
  // Each press brings the page into view, that of the row already chosen too; so does the mail's link.
  const [asked, setAsked] = useState(1)
  if (list.isPending) return <Loader size="sm" aria-label={t('common.loading')} />
  if (list.isError) return <AdminLoadError onRetry={() => void list.refetch()} />
  const open = list.data.filter(({ resolved_at }) => !resolved_at)
  const resolved = list.data.filter(({ resolved_at }) => resolved_at)
  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('failure', id)
    setParams(next, { replace: true })
    setAsked((times) => times + 1)
  }
  const rows = (label: string, failures: FailureRow[]) => (
    <ul className="rows" aria-label={label}>
      {failures.map((failure) => (
        <FailureLine
          key={failure.id}
          failure={failure}
          selected={failure.id === selected}
          onSelect={() => select(failure.id)}
          placeTitle={placeTitle}
        />
      ))}
    </ul>
  )
  return (
    <div className="admin-campaigns">
      <Stack gap="lg" className="admin-directory">
        {open.length > 0 ? (
          rows(t('superAdmin.failures.openList'), open)
        ) : (
          <Text c="dimmed">{t('superAdmin.failures.none')}</Text>
        )}
        {resolved.length > 0 && (
          <Stack gap="xs">
            <Title order={2} size="h3">
              {t('superAdmin.failures.resolved')}
            </Title>
            {rows(t('superAdmin.failures.resolved'), resolved)}
          </Stack>
        )}
      </Stack>
      {selected && (
        <FailurePage key={selected} id={selected} asked={asked} placeTitle={placeTitle} />
      )}
    </div>
  )
}

const icons = { told: MessageCircle, resolved: Check, open: TriangleAlert }

function FailureLine({
  failure,
  selected,
  onSelect,
  placeTitle,
}: {
  failure: FailureRow
  selected: boolean
  onSelect: () => void
  placeTitle: PlaceTitle
}) {
  const { t, i18n } = useTranslation()
  const date = useDate()
  const title = useFailureTitle(placeTitle)
  const look = failure.resolved_at ? 'resolved' : failure.kind === 'told' ? 'told' : 'open'
  const Icon = icons[look]
  const others = failure.people - failure.names.length
  const names = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(failure.names)
  const who =
    failure.people === 0
      ? t('superAdmin.failures.nobody')
      : failure.names.length === 0
        ? t('superAdmin.failures.people', { count: failure.people })
        : others > 0
          ? t('superAdmin.failures.andMore', { names: failure.names.join(', '), count: others })
          : names
  return (
    <li className="rows-line">
      <button
        type="button"
        className="rows-press"
        aria-current={selected || undefined}
        onClick={onSelect}
      >
        <span className="rows-face admin-failure-face" data-look={look}>
          <Icon size={20} aria-hidden="true" />
        </span>
        <span className="rows-words">
          <span className="rows-name user-copy admin-failure-name">{title(failure)}</span>
          <span className="rows-note user-copy">
            {who} · <span className="admin-failure-when">{date(failure.last_at, true)}</span>
          </span>
        </span>
        {failure.kind !== 'told' && (
          <span className="rows-value">
            <span aria-hidden="true">{failure.times}</span>
            <span className="visually-hidden">
              {t('superAdmin.failures.times', { count: failure.times })}
            </span>
          </span>
        )}
      </button>
    </li>
  )
}

function FailurePage({
  id,
  asked,
  placeTitle,
}: {
  id: string
  asked: number
  placeTitle: PlaceTitle
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const failure = useQuery(adminFailureQuery(state.user!.id, id))
  const title = useFailureTitle(placeTitle)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const refused = useRef<HTMLDivElement>(null)
  const answered = !failure.isPending
  useEffect(() => {
    const target = heading.current ?? refused.current
    if (!answered || !target) return
    const { top } = target.getBoundingClientRect()
    // Beside the list, on a wide screen, it is in view already.
    if (top < 0 || top > window.innerHeight / 2) {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
    }
    target.focus({ preventScroll: true })
  }, [asked, answered])
  if (failure.isPending) return <Loader size="sm" aria-label={t('common.loading')} />
  if (failure.isError)
    return (
      <div ref={refused} tabIndex={-1} className="admin-summary-title">
        {failure.error.message === 'notFound' ? (
          <Alert color="red" role="alert">
            {t('superAdmin.failures.gone')}
          </Alert>
        ) : (
          <AdminLoadError onRetry={() => void failure.refetch()} />
        )}
      </div>
    )
  const told = failure.data.kind === 'told'
  return (
    <section className="page-card" aria-labelledby={headingId}>
      <Stack gap="md">
        <Title
          order={2}
          id={headingId}
          ref={heading}
          tabIndex={-1}
          className="user-copy admin-summary-title"
        >
          {title(failure.data)}
        </Title>
        {/* Who told it and when are the first of the facts. */}
        {told && (
          <blockquote className="admin-failure-told user-copy">
            {failure.data.notes[0]?.note}
          </blockquote>
        )}
        <FailureFacts failure={failure.data} />
        {!told && failure.data.notes.length > 0 && <FailureNotes notes={failure.data.notes} />}
        {(failure.data.error || failure.data.trace) && (
          <div className="admin-failure-code">
            {failure.data.error && <code>{failure.data.error}</code>}
            {failure.data.trace && (
              <details>
                <summary>
                  <ChevronRight size={18} aria-hidden="true" />
                  {t('superAdmin.failures.trace')}
                </summary>
                {/* It scrolls sideways, so the keyboard has to reach it. */}
                <pre tabIndex={0}>{failure.data.trace}</pre>
              </details>
            )}
          </div>
        )}
        <FailureActions failure={failure.data} />
      </Stack>
    </section>
  )
}

function FailureFacts({ failure }: { failure: FailureDetail }) {
  const { t, i18n } = useTranslation()
  const date = useDate()
  const told = failure.kind === 'told'
  const build = buildParts(failure.build)
  const nameOf = ({ name, account }: FailureDetail['people'][number]) =>
    name ?? t(account ? 'superAdmin.failures.unnamed' : 'superAdmin.failures.nobody')
  const other = (value: string) =>
    value === 'Other' ? t('superAdmin.failures.deviceOther') : value
  return (
    <dl className="admin-facts">
      <dt>{t(told ? 'superAdmin.failures.whoTold' : 'superAdmin.failures.who')}</dt>
      <dd className="user-copy">
        {failure.people.map((person, at) => (
          <div key={at}>
            {told
              ? nameOf(person)
              : t('superAdmin.failures.whoTimes', { name: nameOf(person), count: person.times })}
          </div>
        ))}
      </dd>
      {failure.campaigns.length > 0 && (
        <>
          <dt>{t('superAdmin.failures.campaign')}</dt>
          <dd className="user-copy">
            {new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(failure.campaigns)}
          </dd>
        </>
      )}
      {failure.times > 1 && (
        <>
          <dt>{t('superAdmin.failures.first')}</dt>
          <dd>{date(failure.first_at, true)}</dd>
        </>
      )}
      <dt>{t(failure.times > 1 ? 'superAdmin.failures.last' : 'superAdmin.failures.when')}</dt>
      <dd>{date(failure.last_at, true)}</dd>
      <dt>{t('superAdmin.failures.build')}</dt>
      <dd>{build.at === null ? build.commit : `${date(build.at, true)} (${build.commit})`}</dd>
      <dt>{t('superAdmin.failures.device')}</dt>
      <dd>
        {failure.devices.map(({ device, browser, installed }, at) => (
          <div key={at}>
            {[
              other(device),
              other(browser),
              ...(installed ? [t('superAdmin.failures.installed')] : []),
            ].join(', ')}
          </div>
        ))}
      </dd>
      {failure.operation && (
        <>
          <dt>{t('superAdmin.failures.operation')}</dt>
          <dd>
            <code>{failure.operation}</code>
          </dd>
        </>
      )}
      {failure.resolved_at && (
        <>
          <dt>{t('superAdmin.failures.resolvedAt')}</dt>
          <dd>{date(failure.resolved_at, true)}</dd>
        </>
      )}
    </dl>
  )
}

function FailureNotes({ notes }: { notes: FailureDetail['notes'] }) {
  const { t } = useTranslation()
  const date = useDate()
  return (
    <ul className="admin-failure-notes">
      {notes.map(({ note, name, account, at }, index) => (
        <li key={index}>
          <blockquote className="user-copy">{note}</blockquote>
          <span className="rows-note user-copy">
            {t('superAdmin.failures.said', {
              name:
                name ?? t(account ? 'superAdmin.failures.unnamed' : 'superAdmin.failures.nobody'),
              at: date(at, true),
            })}
          </span>
        </li>
      ))}
    </ul>
  )
}

function FailureActions({ failure }: { failure: FailureDetail }) {
  const { t } = useTranslation()
  const resolve = useResolveFailure()
  const [said, setSaid] = useState('')
  const [copied, setCopied] = useState<'copied' | 'copyFailed' | null>(null)
  useEffect(() => {
    if (copied !== 'copied') return
    const timer = window.setTimeout(() => setCopied(null), 4000)
    return () => window.clearTimeout(timer)
  }, [copied])
  const done = !!failure.resolved_at
  return (
    <>
      {(resolve.isError || copied === 'copyFailed') && (
        <Alert color="red" role="alert">
          {t(resolve.isError ? 'superAdmin.actionError' : 'superAdmin.failures.copyFailed')}
        </Alert>
      )}
      <Group gap="sm">
        {/* Not `loading`: a disabled button would drop the focus while it waits. */}
        <Button
          variant={done ? 'default' : 'filled'}
          aria-disabled={resolve.isPending || undefined}
          aria-busy={resolve.isPending || undefined}
          leftSection={resolve.isPending ? <Loader size={16} aria-hidden="true" /> : undefined}
          onClick={() => {
            if (resolve.isPending) return
            setSaid('')
            resolve.mutate(
              { id: failure.id, resolved: !done },
              {
                onSuccess: () =>
                  setSaid(t(`superAdmin.failures.${done ? 'reopened' : 'resolvedAt'}`)),
              },
            )
          }}
        >
          {t(done ? 'superAdmin.failures.reopen' : 'superAdmin.failures.resolve')}
        </Button>
        <Button
          variant="default"
          leftSection={
            copied === 'copied' ? (
              <Check size={18} aria-hidden="true" />
            ) : (
              <Copy size={18} aria-hidden="true" />
            )
          }
          onClick={() =>
            void navigator.clipboard.writeText(failureReport(failure)).then(
              () => {
                // What was said before is not said again when this goes.
                setSaid('')
                setCopied('copied')
              },
              () => setCopied('copyFailed'),
            )
          }
        >
          {t(copied === 'copied' ? 'superAdmin.failures.copied' : 'superAdmin.failures.copy')}
        </Button>
      </Group>
      <span className="visually-hidden" role="status">
        {copied === 'copied' ? t('superAdmin.failures.copied') : said}
      </span>
    </>
  )
}
