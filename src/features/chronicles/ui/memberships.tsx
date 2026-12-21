import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Menu,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
} from '@mantine/core'
import { Lock, MoreHorizontal, PenLine, Trash2, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import { useCachedCast, useChronicleWrites } from '../api'
import type { Membership, MembershipDraft, Person } from '../domain/chronicle'
import { isFaction } from '../domain/factions'
import { useSaveFailed, useUndoNotice } from './feedback'
import { Monogram } from './monogram'
import { useHoldSheet } from './sheet-hold'

const holdsAt = (m: Membership, episode: number) =>
  m.from_episode <= episode && (m.until_episode === null || episode < m.until_episode)

/** "desde el episodio 6", "episodios 1 a 8" or "solo en el episodio 3": the episodes a membership covers. */
function useSpanText() {
  const { t } = useTranslation()
  return (m: Pick<Membership, 'from_episode' | 'until_episode'>) =>
    m.until_episode === null
      ? t('chronicles.members.since', { from: m.from_episode })
      : m.until_episode - 1 === m.from_episode
        ? t('chronicles.members.only', { from: m.from_episode })
        : t('chronicles.members.range', { from: m.from_episode, to: m.until_episode - 1 })
}

type Editing = { membership: Membership | null; person?: string; faction?: string }

/**
 * The dialog and its way back: closing it puts the keyboard on what opened it (a row's menu, the
 * add button), or on the add button when that row is gone.
 */
function useEditing(set: (editing: Editing | null) => void) {
  const opener = useRef<HTMLElement | null>(null)
  const section = useRef<HTMLElement & HTMLDivElement>(null)
  const back = () =>
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected
        ? opener.current
        : section.current?.querySelector<HTMLElement>('.chr-member-add')
      target?.focus()
    })
  return {
    section,
    open: (editing: Editing, from: HTMLElement | null) => {
      opener.current = from
      set(editing)
    },
    close: () => {
      set(null)
      back()
    },
  }
}

/**
 * RYT-240, ADR 068 decisions 2 and 6: who belongs to a faction and when, on the faction's card; a
 * person's factions on theirs. Anyone who edits the map edits them (P10 A); hiding one is the DM's.
 */
export function FactionMembers({
  faction,
  episode,
  colour,
  onOpen,
}: {
  faction: Person
  episode: number
  /** The faction's colour on the map (its zone's); without a map the ruler is inked neutral. */
  colour?: string
  onOpen?: (id: string) => void
}) {
  const { t } = useTranslation()
  const cast = useCachedCast()
  const spanText = useSpanText()
  const [editing, setEditing] = useState<Editing | null>(null)
  const { open, close, section } = useEditing(setEditing)
  const people = new Map(cast.people.map((p) => [p.id, p]))
  const rows = cast.memberships
    .filter((m) => m.faction_id === faction.id && people.has(m.person_id))
    .sort(
      (a, b) =>
        a.from_episode - b.from_episode ||
        people.get(a.person_id)!.name.localeCompare(people.get(b.person_id)!.name),
    )
  // The ruler runs to the latest episode the story knows, or the one being read past it.
  const last = Math.max(cast.latest, episode, ...rows.map((m) => (m.until_episode ?? 1) - 1))
  const now = rows.filter((m) => holdsAt(m, episode)).length
  const track = (m: Membership): CSSProperties =>
    ({
      '--from': (m.from_episode - 1) / last,
      '--until': Math.min((m.until_episode ?? last + 1) - 1, last) / last,
      '--now': (episode - 0.5) / last,
    }) as CSSProperties
  return (
    <section
      ref={section}
      className="chr-members"
      aria-labelledby={`chr-members-${faction.id}`}
      style={colour ? ({ '--chr-faction': colour } as CSSProperties) : undefined}
    >
      <h3 id={`chr-members-${faction.id}`} className="chr-section-title">
        <span>{t('chronicles.members.title')}</span>
        <span className="chr-count">{t('chronicles.members.now', { count: now, episode })}</span>
      </h3>
      {rows.length === 0 ? (
        <Text c="dimmed">{t('chronicles.members.none')}</Text>
      ) : (
        <ol className="chr-member-list">
          {rows.map((m) => {
            const person = people.get(m.person_id)!
            return (
              <li key={m.id} className="chr-member" data-out={!holdsAt(m, episode) || undefined}>
                <Monogram person={person} />
                <span className="chr-member-text">
                  <EntryLine
                    name={person.name}
                    onOpen={onOpen && (() => onOpen(person.id))}
                    meta={
                      <>
                        {m.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                        {spanText(m)}
                      </>
                    }
                  />
                  <span className="chr-member-track" style={track(m)} aria-hidden="true" />
                </span>
                <MembershipMenu
                  membership={m}
                  label={t('chronicles.members.menu', { name: person.name })}
                  name={person.name}
                  onEdit={(from) => open({ membership: m }, from)}
                  onRemoved={close}
                />
              </li>
            )
          })}
        </ol>
      )}
      <Button
        variant="subtle"
        size="sm"
        className="chr-member-add"
        leftSection={<UserPlus size={16} aria-hidden="true" />}
        onClick={(event) => open({ membership: null, faction: faction.id }, event.currentTarget)}
      >
        {t('chronicles.members.add')}
      </Button>
      {editing && (
        <MembershipDialog editing={editing} episode={episode} fixed="faction" onClose={close} />
      )}
    </section>
  )
}

/** A person's factions, the main one first, each opening its faction. */
export function PersonFactions({
  person,
  episode,
  onOpen,
}: {
  person: Person
  episode: number
  onOpen?: (id: string) => void
}) {
  const { t } = useTranslation()
  const cast = useCachedCast()
  const spanText = useSpanText()
  const [editing, setEditing] = useState<Editing | null>(null)
  const { open, close, section } = useEditing(setEditing)
  const people = new Map(cast.people.map((p) => [p.id, p]))
  const rows = cast.memberships
    .filter((m) => m.person_id === person.id && people.has(m.faction_id))
    .sort((a, b) => Number(b.main) - Number(a.main) || a.from_episode - b.from_episode)
  return (
    <div ref={section} className="chr-factions">
      {rows.length > 0 && (
        <ul className="chr-faction-list">
          {rows.map((m) => {
            const faction = people.get(m.faction_id)!
            return (
              <li
                key={m.id}
                className="chr-faction-row"
                data-out={!holdsAt(m, episode) || undefined}
              >
                <span className="chr-member-text">
                  <EntryLine
                    name={faction.name}
                    onOpen={onOpen && (() => onOpen(faction.id))}
                    meta={
                      <>
                        {m.dm_only && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                        {spanText(m)}
                        {rows.length > 1 && m.main && ` · ${t('chronicles.members.main')}`}
                      </>
                    }
                  />
                </span>
                <MembershipMenu
                  membership={m}
                  label={t('chronicles.members.menu', { name: faction.name })}
                  name={faction.name}
                  onEdit={(from) => open({ membership: m }, from)}
                  onRemoved={close}
                />
              </li>
            )
          })}
        </ul>
      )}
      <Button
        variant="subtle"
        size="sm"
        className="chr-member-add"
        leftSection={<UserPlus size={16} aria-hidden="true" />}
        onClick={(event) => open({ membership: null, person: person.id }, event.currentTarget)}
      >
        {t('chronicles.members.join')}
      </Button>
      {editing && (
        <MembershipDialog editing={editing} episode={episode} fixed="person" onClose={close} />
      )}
    </div>
  )
}

/** A member or a faction and its episodes, one target that opens the entry. */
function EntryLine({ name, meta, onOpen }: { name: string; meta: ReactNode; onOpen?: () => void }) {
  const inner = (
    <>
      <span className="chr-member-name user-copy">{name}</span>
      <span className="chr-meta">{meta}</span>
    </>
  )
  return onOpen ? (
    <button type="button" className="chr-member-open" onClick={onOpen}>
      {inner}
    </button>
  ) : (
    <span className="chr-member-open">{inner}</span>
  )
}

function MembershipMenu({
  membership,
  label,
  name,
  onEdit,
  onRemoved,
}: {
  membership: Membership
  label: string
  name: string
  onEdit: (from: HTMLElement | null) => void
  /** The row is gone: the keyboard goes to the section's add button. */
  onRemoved: () => void
}) {
  const target = useRef<HTMLButtonElement>(null)
  const { t } = useTranslation()
  const escape = useMenuEscape()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const undoNotice = useUndoNotice()
  const remove = async () => {
    try {
      await writes.removeMembership.mutateAsync(membership)
      onRemoved()
      undoNotice(t('chronicles.members.removed', { name }), async () => {
        await writes.membership
          .mutateAsync({ id: membership.id, revision: null, draft: draftOf(membership) })
          .catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <Menu position="bottom-end" withinPortal {...escape.menu}>
      <Menu.Target>
        <ActionIcon
          {...escape.target}
          ref={target}
          variant="subtle"
          color="gray"
          size={44}
          aria-label={label}
        >
          <MoreHorizontal size={18} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<PenLine size={16} aria-hidden="true" />}
          onClick={() => onEdit(target.current)}
        >
          {t('chronicles.members.edit')}
        </Menu.Item>
        <Menu.Item
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('chronicles.members.remove')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

const draftOf = (m: Membership): MembershipDraft => ({
  person_id: m.person_id,
  faction_id: m.faction_id,
  from_episode: m.from_episode,
  until_episode: m.until_episode,
  main: m.main,
  dm_only: m.dm_only,
})

/** Adds or edits a membership: who, which faction, from which episode and the one they leave in. */
function MembershipDialog({
  editing,
  episode,
  fixed,
  onClose,
}: {
  editing: Editing
  episode: number
  /** The side the card already names, shown as the dialog's title. */
  fixed: 'person' | 'faction'
  onClose: () => void
}) {
  const { t } = useTranslation()
  const cast = useCachedCast()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  // Escape closes this dialog only, not the phone sheet holding the card it opened from.
  useHoldSheet()
  const current = editing.membership
  const [person, setPerson] = useState(current?.person_id ?? editing.person ?? '')
  const [faction, setFaction] = useState(current?.faction_id ?? editing.faction ?? '')
  const [from, setFrom] = useState<number | string>(current?.from_episode ?? episode)
  const [until, setUntil] = useState<number | string>(current?.until_episode ?? '')
  const hasMain = cast.memberships.some(
    (m) => m.person_id === person && m.main && m.id !== current?.id,
  )
  const [main, setMain] = useState(current?.main ?? !hasMain)
  const [secret, setSecret] = useState(current?.dm_only ?? false)
  const entries = cast.people.filter((p) => !p.archived || p.id === person || p.id === faction)
  const choices = (
    fixed === 'faction' ? entries.filter((p) => !isFaction(p)) : entries.filter(isFaction)
  ).sort((a, b) => a.name.localeCompare(b.name))
  const named = cast.people.find((p) => p.id === (fixed === 'faction' ? faction : person))
  const start = typeof from === 'number' ? from : null
  const end = typeof until === 'number' ? until : null
  const valid =
    person !== '' &&
    faction !== '' &&
    start !== null &&
    start >= 1 &&
    start <= 999 &&
    (end === null || (end > start && end <= 1000))
  const submit = async () => {
    if (!valid) return
    try {
      await writes.membership.mutateAsync({
        id: current?.id ?? crypto.randomUUID(),
        revision: current?.revision ?? null,
        draft: {
          person_id: person,
          faction_id: faction,
          from_episode: start,
          until_episode: end,
          main,
          dm_only: cast.dm && secret,
        },
      })
      onClose()
    } catch (error) {
      failed(error)
    }
  }
  return (
    <Modal
      opened
      onClose={onClose}
      title={t(
        fixed === 'faction'
          ? 'chronicles.members.dialogFaction'
          : 'chronicles.members.dialogPerson',
        {
          name: named?.name ?? '',
        },
      )}
      centered
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Stack gap="md">
          <Select
            label={
              fixed === 'faction' ? t('chronicles.members.person') : t('chronicles.members.faction')
            }
            data={choices.map((p) => ({ value: p.id, label: p.name }))}
            value={(fixed === 'faction' ? person : faction) || null}
            searchable
            allowDeselect={false}
            data-autofocus={current ? undefined : true}
            nothingFoundMessage={t('chronicles.members.noMatch')}
            comboboxProps={{ withinPortal: true }}
            onChange={(value) =>
              fixed === 'faction' ? setPerson(value ?? '') : setFaction(value ?? '')
            }
          />
          <Group grow align="flex-start" wrap="wrap">
            <NumberInput
              label={t('chronicles.members.from')}
              data-autofocus={current ? true : undefined}
              value={from}
              min={1}
              max={999}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              inputMode="numeric"
              required
              onChange={setFrom}
            />
            <NumberInput
              label={t('chronicles.members.until')}
              placeholder={t('chronicles.members.stays')}
              value={until}
              min={2}
              max={1000}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              inputMode="numeric"
              error={
                end !== null && start !== null && end <= start
                  ? t('chronicles.members.after')
                  : undefined
              }
              onChange={setUntil}
            />
          </Group>
          <Checkbox
            label={t('chronicles.members.mainLabel')}
            checked={main}
            onChange={(event) => setMain(event.currentTarget.checked)}
          />
          {cast.dm && (
            <Switch
              className="chr-new-secret"
              size="md"
              checked={secret}
              onChange={(event) => setSecret(event.currentTarget.checked)}
              label={
                <span className="chr-switch-label">
                  <Lock size={14} aria-hidden="true" /> {t('chronicles.newSecret')}
                </span>
              }
            />
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t('chronicles.add.cancel')}
            </Button>
            <Button type="submit" loading={writes.membership.isPending} disabled={!valid}>
              {current ? t('chronicles.members.save') : t('chronicles.members.addDo')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
