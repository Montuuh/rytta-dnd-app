import { useState, type ReactNode } from 'react'
import { Button, Checkbox, Stack, Text } from '@mantine/core'
import { Spline, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import type { Membership, Person } from '../domain/chronicle'
import type { Bundle, Conversion } from '../domain/faction-convert'
import type { ThreadKind } from '../domain/threads'
import { Monogram } from './monogram'
import { KindMark } from './thread-look'
import { arrowGlyphs } from './thread-words'

const seenKey = (campaignId: string) => `rytta.threads.convertSeen.${campaignId}`
const signature = (conversion: Conversion) =>
  conversion.bundles
    .map((b) => b.key)
    .sort()
    .join(',')

/**
 * RYT-240, P7 A: a quiet line over the map while some threads repeat to every member of a faction.
 * "Not now" hides it until other bundles appear; the Add menu keeps the way back.
 */
export function ConvertNotice({
  conversion,
  campaignId,
  onReview,
  children,
}: {
  conversion: Conversion
  campaignId: string
  onReview: () => void
  /** What takes its place while it has nothing to say, or once it is put away. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const sign = signature(conversion)
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(seenKey(campaignId))
    } catch {
      return null
    }
  })
  if (!sign || seen === sign) return children
  const removed = conversion.before - conversion.after + conversion.bundles.length
  return (
    <div className="thr-convert-notice" role="status">
      <Spline size={16} aria-hidden="true" />
      <Text size="sm" className="thr-convert-text">
        {t('threads.convert.notice', { count: removed })}
      </Text>
      <Button size="sm" variant="light" onClick={onReview}>
        {t('threads.convert.review')}
      </Button>
      <Button
        size="sm"
        variant="subtle"
        color="gray"
        leftSection={<X size={14} aria-hidden="true" />}
        onClick={(event) => {
          // The button goes away with the notice: the keyboard goes on from the tools below it.
          event.currentTarget
            .closest('.thr-board')
            ?.querySelector<HTMLElement>('.thr-toolbar button:not(:disabled)')
            ?.focus({ preventScroll: true })
          try {
            localStorage.setItem(seenKey(campaignId), sign)
          } catch {
            // Without storage the line simply comes back next time.
          }
          setSeen(sign)
        }}
      >
        {t('threads.convert.notNow')}
      </Button>
    </div>
  )
}

/** After the list changes, the keyboard goes to `selector` in the dialog, else to `fallback`. */
function focusIn(selector: string, fallback: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const dialog = document.querySelector('.thr-convert')
      const target =
        dialog?.querySelector<HTMLElement>(selector) ??
        dialog?.closest('[role="dialog"]')?.querySelector<HTMLElement>(fallback)
      target?.focus()
    }),
  )
}

/** Names joined as a sentence: "Lilia y Vera", "Lilia, Vera y Bío". */
function useList() {
  const { i18n } = useTranslation()
  const format = new Intl.ListFormat(i18n.language, { type: 'conjunction' })
  return (names: string[]) => format.format(names)
}

/**
 * The assistant (ADR 068 decision 7): each bundle with what it becomes, the threads kept as they
 * are, how the members then stand, and, for the DM, entries that read as groups to turn into
 * factions one by one. Converting is one step on the map's undo.
 */
export function ConvertDialog({
  opened,
  conversion,
  people,
  kinds,
  memberships,
  groups,
  phone,
  plan,
  onConvert,
  onGroup,
  onClose,
}: {
  opened: boolean
  conversion: Conversion
  people: Map<string, Person>
  kinds: Map<string, ThreadKind>
  memberships: Membership[]
  /** DM only: entries that read as groups. */
  groups: Person[]
  phone: boolean
  /** The conversion of the bundles kept ticked, with its counts. */
  plan: (keys: Set<string>) => Conversion
  onConvert: (keys: Set<string>) => Promise<void>
  /** Answers how to undo it, or null when it failed. */
  onGroup: (entry: Person) => Promise<(() => Promise<void>) | null>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const list = useList()
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  // Entries turned into factions here, each with its Undo, in the place their row had.
  const [turned, setTurned] = useState<{ entry: Person; undo: () => Promise<void> }[]>([])
  // Each entry keeps its place in the list, offered or turned into a faction.
  const rows = [
    ...groups.filter((entry) => !turned.some((x) => x.entry.id === entry.id)),
    ...turned.map((x) => x.entry),
  ].sort((a, b) => a.name.localeCompare(b.name))
  const keys = new Set(conversion.bundles.map((b) => b.key).filter((key) => !left.has(key)))
  const chosen = plan(keys)
  const name = (id: string) => people.get(id)?.name ?? ''
  const factions = [...new Set(conversion.bundles.map((b) => b.faction_id))]

  const keptLine = (bundle: Bundle) => {
    const names = [
      ...new Set(
        bundle.kept.map((k) =>
          name(k.from_person === bundle.other_id ? k.to_person : k.from_person),
        ),
      ),
    ]
    return t('threads.convert.kept', { count: names.length, names: list(names) })
  }

  const bundleLine = (bundle: Bundle) => {
    const kind = kinds.get(bundle.kind_id)
    const arrow = kind ? arrowGlyphs[kind.arrow] : '→'
    const [from, to] = bundle.toFaction
      ? [bundle.other_id, bundle.faction_id]
      : [bundle.faction_id, bundle.other_id]
    return (
      <span className="thr-convert-bundle">
        {kind && <KindMark kind={kind} />}
        <span className="thr-lead-text">
          <span className="thr-lead-line user-copy">
            {name(from)}{' '}
            <span className="thr-lead-arrow" aria-hidden="true">
              {arrow}
            </span>{' '}
            <span className="thr-lead-motive">{bundle.motive || kind?.name}</span>{' '}
            <span className="thr-lead-arrow" aria-hidden="true">
              {arrow}
            </span>{' '}
            {name(to)}
          </span>{' '}
          <span className="chr-meta">
            {t('threads.convert.count', { count: bundle.removed.length })}
          </span>
          {bundle.kept.length > 0 && (
            <span className="chr-meta thr-convert-kept user-copy">{keptLine(bundle)}</span>
          )}
        </span>
      </span>
    )
  }

  /** How the faction's members stand once converted: who joins later, who leaves. */
  const membersLine = (factionId: string) => {
    const plans = new Map(
      chosen.memberships.filter((p) => p.faction_id === factionId).map((p) => [p.person_id, p]),
    )
    const spans = memberships
      .filter((m) => m.faction_id === factionId)
      .map((m) => plans.get(m.person_id) ?? m)
    for (const p of plans.values())
      if (!spans.some((s) => s.person_id === p.person_id)) spans.push(p)
    const joins = new Map<number, string[]>()
    const leaves = new Map<number, string[]>()
    for (const s of spans) {
      if (s.from_episode > 1)
        joins.set(s.from_episode, [...(joins.get(s.from_episode) ?? []), name(s.person_id)])
      if (s.until_episode !== null)
        leaves.set(s.until_episode, [...(leaves.get(s.until_episode) ?? []), name(s.person_id)])
    }
    const parts = [
      ...[...joins].map(([episode, names]) =>
        t('threads.convert.joins', { count: names.length, names: list(names), episode }),
      ),
      ...[...leaves].map(([episode, names]) =>
        t('threads.convert.leaves', { count: names.length, names: list(names), episode }),
      ),
    ]
    return parts.length > 0 ? `${parts.join('. ')}.` : null
  }

  const notNow = (
    <Button variant="default" onClick={onClose}>
      {t('threads.convert.notNow')}
    </Button>
  )
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('threads.convert.title')}
      size="lg"
      fullScreen={phone}
      centered={!phone}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="lg" className="thr-convert">
        {factions.map((factionId) => (
          <section key={factionId} aria-labelledby={`thr-convert-${factionId}`}>
            <h3 id={`thr-convert-${factionId}`} className="chr-section-title">
              <span className="user-copy">{name(factionId)}</span>
            </h3>
            <ul className="thr-convert-list">
              {conversion.bundles
                .filter((b) => b.faction_id === factionId)
                .map((bundle) => (
                  <li key={bundle.key}>
                    <Checkbox
                      size="md"
                      checked={!left.has(bundle.key)}
                      onChange={(event) => {
                        const on = event.currentTarget.checked
                        setLeft((set) => {
                          const next = new Set(set)
                          if (on) next.delete(bundle.key)
                          else next.add(bundle.key)
                          return next
                        })
                      }}
                      label={bundleLine(bundle)}
                    />
                  </li>
                ))}
            </ul>
            {membersLine(factionId) && (
              <Text size="sm" className="thr-convert-members user-copy">
                {membersLine(factionId)}
              </Text>
            )}
          </section>
        ))}
        {(groups.length > 0 || turned.length > 0) && (
          <section aria-labelledby="thr-convert-groups">
            <h3 id="thr-convert-groups" className="chr-section-title">
              <span>{t('threads.convert.groups')}</span>
            </h3>
            <ul className="thr-convert-list">
              {rows.map((entry) => {
                const done = turned.find((x) => x.entry.id === entry.id)
                if (done)
                  return (
                    <li key={entry.id} className="thr-convert-group" data-turned="true">
                      <span className="thr-lead-text thr-convert-group-name user-copy">
                        {t('threads.convert.groupDone', { name: entry.name })}
                      </span>
                      <Button
                        variant="subtle"
                        size="sm"
                        data-undo-for={entry.id}
                        loading={busy === entry.id}
                        aria-label={t('threads.convert.groupUndo', { name: entry.name })}
                        onClick={() => {
                          setBusy(entry.id)
                          void done.undo().finally(() => {
                            setBusy(null)
                            setTurned((list) => list.filter((x) => x.entry.id !== entry.id))
                            focusIn(
                              `[data-group-entry="${entry.id}"]`,
                              '.thr-convert-actions button',
                            )
                          })
                        }}
                      >
                        {t('threads.convert.undo')}
                      </Button>
                    </li>
                  )
                const inside = memberships
                  .filter((m) => m.person_id === entry.id)
                  .map((m) => name(m.faction_id))
                  .filter(Boolean)
                return (
                  <li key={entry.id} className="thr-convert-group">
                    <Monogram person={entry} />
                    <span className="thr-lead-text thr-convert-group-name">
                      <span className="user-copy">{entry.name}</span>{' '}
                      {inside.length > 0 && (
                        <span className="chr-meta user-copy">
                          {t('threads.convert.leavesFaction', { names: list(inside) })}
                        </span>
                      )}
                    </span>
                    <Button
                      variant="subtle"
                      size="sm"
                      data-group-entry={entry.id}
                      loading={busy === entry.id}
                      aria-label={t('threads.convert.groupDoNamed', { name: entry.name })}
                      onClick={() => {
                        setBusy(entry.id)
                        void onGroup(entry).then((undo) => {
                          setBusy(null)
                          if (!undo) return
                          setTurned((list) => [...list, { entry, undo }])
                          // The keyboard goes to this entry's Undo, in its own row.
                          focusIn(`[data-undo-for="${entry.id}"]`, '.thr-convert-actions button')
                        })
                      }}
                    >
                      {t('threads.convert.groupDo')}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        {/* On the phone the two answers stack full width, the conversion first. */}
        <div className="thr-convert-actions" data-phone={phone || undefined}>
          {!phone && notNow}
          {conversion.bundles.length > 0 && (
            <Button
              disabled={keys.size === 0}
              loading={busy === 'convert'}
              onClick={() => {
                setBusy('convert')
                void onConvert(keys).finally(() => setBusy(null))
              }}
            >
              {keys.size === 0
                ? t('threads.convert.doNone')
                : t('threads.convert.do', { before: chosen.before, after: chosen.after })}
            </Button>
          )}
          {phone && notNow}
        </div>
      </Stack>
    </Modal>
  )
}
