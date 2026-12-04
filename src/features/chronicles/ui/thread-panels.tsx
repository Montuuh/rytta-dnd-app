import { useState, type ReactNode } from 'react'
import { useMenuEscape } from '@/shared/ui/use-menu-escape'
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  MultiSelect,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  Title,
} from '@mantine/core'
import {
  ArrowLeftRight,
  Crosshair,
  History,
  Images,
  ImageOff,
  Link as LinkIcon,
  MapPinOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { Modal } from '@/shared/ui/overlays'
import { useAlbum } from '../album-api'
import { useChronicleWrites } from '../api'
import type { MapElementKind } from '../data/threads-repository'
import { kept } from '../domain/album'
import { certainties, personDraft, personShapes, type Person } from '../domain/chronicle'
import {
  arrows,
  kindDraft,
  kindIcons,
  maxPlotPeople,
  palette,
  plotDraft,
  stickyColours,
  stickyDraft,
  strokes,
  threadDraft,
  threadLimits,
  threadMoment,
  threadsOf,
  otherEnd,
  zoneDraft,
  type PictureRef,
  type Plot,
  type Sticky,
  type Thread,
  type ThreadKind,
  type Zone,
} from '../domain/threads'
import { useElementHistory, useThreadWrites } from '../threads-api'
import { useSaveFailed, useUndoNotice } from './feedback'
import { InlineField } from './inline-field'
import type { MapActions } from './map-actions'
import { PictureImage } from './picture-thumb'
import { useMapView, type PanelTarget } from './thread-context'
import { KindMark, LineSample } from './thread-look'
import { kindIconOf, motiveText, paletteNames, useMapSaveFailed } from './thread-words'
import { when } from './words'

type PanelProps = { actions: MapActions; onClose: () => void }

/** The frame of a map editor: its title, its history and closing. */
function PanelFrame({
  title,
  history,
  onClose,
  children,
}: {
  title: ReactNode
  history?: { kind: MapElementKind; id: string }
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <article className="thr-editor" aria-labelledby="thr-editor-title" tabIndex={-1}>
      <header className="thr-editor-head">
        <Title order={2} id="thr-editor-title" className="thr-editor-title">
          {title}
        </Title>
        {history && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size={44}
            aria-label={t('threads.history')}
            onClick={() => setOpen(true)}
          >
            <History size={20} aria-hidden="true" />
          </ActionIcon>
        )}
        <ActionIcon
          variant="subtle"
          color="gray"
          size={44}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X size={22} aria-hidden="true" />
        </ActionIcon>
      </header>
      <Stack gap="md">{children}</Stack>
      {history && (
        <ElementHistory
          kind={history.kind}
          id={history.id}
          opened={open}
          onClose={() => setOpen(false)}
        />
      )}
    </article>
  )
}

/** The newest changes of one element, each restorable. */
function ElementHistory({
  kind,
  id,
  opened,
  onClose,
}: {
  kind: MapElementKind
  id: string
  opened: boolean
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const history = useElementHistory(kind, opened ? id : null)
  const writes = useThreadWrites()
  const failed = useMapSaveFailed()
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('threads.history')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      {history.isPending ? (
        <Text c="dimmed">{t('common.loading')}</Text>
      ) : !history.data || history.data.length === 0 ? (
        <Text c="dimmed">{t('threads.history.empty')}</Text>
      ) : (
        <ol className="thr-history">
          {history.data.map((entry, index) => {
            const action = t(`threads.history.action.${entry.action}`)
            const at = when(entry.at, i18n.language)
            const snap = entry.snapshot
            const words = [snap.name, snap.motive, snap.body].find(
              (value): value is string => typeof value === 'string' && value.trim() !== '',
            )
            return (
              <li key={entry.id}>
                <span className="thr-history-text">
                  <span>
                    {entry.author?.name
                      ? t('threads.history.entry', { action, name: entry.author.name, when: at })
                      : t('threads.history.entryAnonymous', { action, when: at })}
                  </span>
                  {words && <span className="chr-meta user-copy">{words}</span>}
                </span>
                {index > 0 && entry.action !== 'delete' && (
                  <Button
                    variant="default"
                    size="sm"
                    loading={writes.restore.isPending}
                    onClick={() =>
                      void writes.restore
                        .mutateAsync(entry.id)
                        .then(() => onClose())
                        .catch(failed)
                    }
                  >
                    {t('threads.history.restore')}
                  </Button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </Modal>
  )
}

/** An album picture on a thread or a note: chosen from the album, opened there, or cleared. */
function PictureField({
  picture,
  onChange,
}: {
  picture: PictureRef
  onChange: (pictureId: string | null) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const campaign = useCampaign()
  const album = useAlbum()
  const [picking, setPicking] = useState(false)
  const escape = useMenuEscape()
  const choices = album.data ? kept(album.data).filter((p) => view.chronicle.dm || !p.dm_only) : []
  const shown = picture && !picture.removed ? picture : null
  return (
    <div className="thr-field">
      <Text component="span" className="thr-field-label">
        {t('threads.thread.picture')}
      </Text>
      <Group gap="sm" wrap="nowrap">
        {shown ? (
          <Link
            to={`/campaign/${campaign.id}/chronicles/album?picture=${shown.id}`}
            className="thr-picture"
            aria-label={t('threads.thread.pictureOpen')}
          >
            <PictureImage path={shown.thumb_path} alt="" />
          </Link>
        ) : (
          <Text c="dimmed" size="sm">
            {picture?.removed
              ? picture.caption || t('threads.thread.pictureNone')
              : t('threads.thread.pictureNone')}
          </Text>
        )}
        <Menu position="bottom-start" withinPortal {...escape.menu}>
          <Menu.Target>
            <Button
              {...escape.target}
              variant="default"
              size="sm"
              leftSection={<Images size={16} aria-hidden="true" />}
            >
              {t('threads.thread.picture')}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<Images size={16} aria-hidden="true" />}
              disabled={choices.length === 0}
              onClick={() => setPicking(true)}
            >
              {t('chronicles.portrait.fromAlbum')}
            </Menu.Item>
            {picture && (
              <Menu.Item
                leftSection={<ImageOff size={16} aria-hidden="true" />}
                onClick={() => void onChange(null)}
              >
                {t('chronicles.portrait.clear')}
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
      <Modal
        opened={picking}
        onClose={() => setPicking(false)}
        title={t('threads.thread.picture')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        size="lg"
        centered
      >
        <ul className="chr-pick-grid">
          {choices.map((choice) => (
            <li key={choice.id}>
              <button
                type="button"
                className="chr-pick"
                aria-pressed={picture?.id === choice.id}
                aria-label={choice.caption || t('chronicles.album.noCaption')}
                onClick={() => {
                  setPicking(false)
                  void onChange(choice.id)
                }}
              >
                <PictureImage path={choice.thumb_path} alt="" />
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  )
}

/** An episode number edited in place: saved when the field is left. */
function EpisodeField({
  label,
  value,
  min,
  empty,
  onSave,
}: {
  label: string
  value: number | null
  min: number
  /** Shown when the value may be left empty (the thread still holds). */
  empty?: string
  onSave: (value: number | null) => Promise<unknown>
}) {
  const [text, setText] = useState<string | number>(value ?? '')
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setText(value ?? '')
  }
  return (
    <NumberInput
      label={label}
      value={text}
      min={min}
      max={1000}
      allowDecimal={false}
      allowNegative={false}
      hideControls
      inputMode="numeric"
      placeholder={empty}
      onChange={setText}
      onBlur={() => {
        const next = text === '' ? null : Number(text)
        if (next === value) return
        if (next === null && empty === undefined) return setText(value ?? '')
        if (next !== null && (next < min || next > 1000)) return setText(value ?? '')
        void onSave(next)
      }}
    />
  )
}

/** H6: a person on the map opens their Cast card with their threads first, then their look. */
export function PersonLead({
  person,
  placed,
  onConnect,
  onFocus,
  onTakeOff,
}: {
  person: Person
  placed: boolean
  onConnect: () => void
  onFocus: () => void
  onTakeOff: () => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const writes = useChronicleWrites()
  const failed = useSaveFailed()
  const threads = threadsOf(view.map, person.id, view.episode).filter(
    (thread) => threadMoment(thread, view.episode) !== 'later',
  )
  const save = (patch: Partial<Pick<Person, 'shape' | 'size'>>) =>
    void writes.person
      .mutateAsync({
        id: person.id,
        revision: person.revision,
        draft: { ...personDraft(person), ...patch },
      })
      .catch(failed)
  return (
    <section className="thr-lead" aria-labelledby={`thr-lead-${person.id}`}>
      <h3 id={`thr-lead-${person.id}`} className="chr-section-title">
        <span>{t('threads.person.threads')}</span>
      </h3>
      {threads.length === 0 ? (
        <Text c="dimmed">{t('threads.person.noThreads')}</Text>
      ) : (
        <ul className="thr-lead-list">
          {threads.map((thread) => {
            const kind = view.kinds.get(thread.kind_id)
            const other = view.people.get(otherEnd(thread, person.id))
            if (!kind || !other) return null
            const ended = threadMoment(thread, view.episode) === 'ended'
            const words = motiveText(t, thread)
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  className="thr-lead-row"
                  data-ended={ended || undefined}
                  onClick={() => view.open({ kind: 'thread', id: thread.id })}
                >
                  <KindMark kind={kind} />
                  <span className="thr-lead-text">
                    <span className="user-copy">
                      {t('threads.thread.with', { kind: kind.name, name: other.name })}
                    </span>
                    {(words || ended) && (
                      <span className="chr-meta user-copy">
                        {ended
                          ? t('threads.thread.ended', { number: thread.until_episode })
                          : words}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <Group gap="sm">
        <Button
          variant="light"
          leftSection={<LinkIcon size={16} aria-hidden="true" />}
          onClick={onConnect}
        >
          {t('threads.person.connect')}
        </Button>
        <Button
          variant="default"
          leftSection={<Crosshair size={16} aria-hidden="true" />}
          onClick={onFocus}
        >
          {t('threads.radial.focus')}
        </Button>
      </Group>
      <div className="thr-look">
        <h3 className="chr-section-title">
          <span>{t('threads.person.look')}</span>
        </h3>
        <SegmentedControl
          aria-label={t('threads.person.shape')}
          value={person.shape}
          onChange={(shape) => save({ shape: shape as Person['shape'] })}
          data={personShapes.map((shape) => ({ value: shape, label: t(`threads.shape.${shape}`) }))}
        />
        <SegmentedControl
          aria-label={t('threads.person.size')}
          value={String(person.size)}
          onChange={(size) => save({ size: Number(size) })}
          data={([1, 2, 3] as const).map((size) => ({
            value: String(size),
            label: t(`threads.size.${size}`),
          }))}
        />
        {placed && (
          <Button
            variant="subtle"
            color="gray"
            leftSection={<MapPinOff size={16} aria-hidden="true" />}
            onClick={onTakeOff}
          >
            {t('threads.person.offMap')}
          </Button>
        )}
      </div>
    </section>
  )
}

/** Edits one thread; every change is a step the toolbar can undo. */
export function ThreadEditor({ thread, actions, onClose }: PanelProps & { thread: Thread }) {
  const { t } = useTranslation()
  const view = useMapView()
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const kind = view.kinds.get(thread.kind_id)
  const from = view.people.get(thread.from_person)
  const to = view.people.get(thread.to_person)
  const before = threadDraft(thread)
  const save = (patch: Partial<typeof before>) =>
    actions
      .change(t('threads.label.thread'), 'thread', thread.id, thread.revision, before, {
        ...before,
        ...patch,
      })
      .catch(failed)
  const remove = async () => {
    try {
      await actions.change(
        t('threads.label.thread'),
        'thread',
        thread.id,
        thread.revision,
        before,
        null,
      )
      onClose()
      undoNotice(t('threads.thread.deleted'), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <PanelFrame
      title={
        <span className="user-copy">
          {t('threads.thread.label', {
            kind: kind?.name ?? '',
            from: from?.name ?? '',
            to: to?.name ?? '',
          })}
        </span>
      }
      history={{ kind: 'thread', id: thread.id }}
      onClose={onClose}
    >
      <Select
        label={t('threads.thread.kind')}
        value={thread.kind_id}
        allowDeselect={false}
        data={view.map.kinds.map((k) => ({ value: k.id, label: k.name }))}
        leftSection={kind ? <KindMark kind={kind} /> : null}
        renderOption={({ option }) => {
          const k = view.kinds.get(option.value)
          return (
            <Group gap="sm" wrap="nowrap">
              {k && <KindMark kind={k} />}
              <span className="user-copy">{option.label}</span>
            </Group>
          )
        }}
        onChange={(value) => value && void save({ kind_id: value })}
      />
      {kind && kind.arrow !== 'none' && (
        <Button
          variant="default"
          leftSection={<ArrowLeftRight size={16} aria-hidden="true" />}
          onClick={() =>
            void save({ from_person: thread.to_person, to_person: thread.from_person })
          }
        >
          {t('threads.thread.swap')}
        </Button>
      )}
      <div className="thr-field">
        <Text component="span" className="thr-field-label">
          {t('threads.thread.motive')}
        </Text>
        <InlineField
          label={t('threads.thread.motive')}
          value={thread.motive}
          empty={t('threads.thread.motiveEmpty')}
          max={threadLimits.motive}
          onSave={(motive) => save({ motive })}
        />
      </div>
      <div className="thr-field">
        <Text component="span" className="thr-field-label" id={`thr-cert-${thread.id}`}>
          {t('threads.thread.certainty')}
        </Text>
        <SegmentedControl
          aria-labelledby={`thr-cert-${thread.id}`}
          value={thread.certainty}
          onChange={(certainty) => void save({ certainty: certainty as Thread['certainty'] })}
          data={certainties.map((c) => ({ value: c, label: t(`chronicles.certainty.${c}`) }))}
        />
      </div>
      <Group grow align="flex-start">
        <EpisodeField
          label={t('threads.thread.from')}
          value={thread.from_episode}
          min={1}
          onSave={(value) => save({ from_episode: value ?? thread.from_episode })}
        />
        <EpisodeField
          label={t('threads.thread.until')}
          value={thread.until_episode}
          min={thread.from_episode + 1}
          empty={t('threads.thread.untilNone')}
          onSave={(value) => save({ until_episode: value })}
        />
      </Group>
      <PictureField picture={thread.picture} onChange={(picture_id) => save({ picture_id })} />
      {view.chronicle.dm && (
        <Switch
          label={t('threads.thread.dmOnly')}
          checked={thread.dm_only}
          onChange={(event) => void save({ dm_only: event.currentTarget.checked })}
        />
      )}
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('threads.thread.delete')}
        </Button>
      </Group>
    </PanelFrame>
  )
}

/** Edits a thread kind from the legend (H7); deleting one in use asks where its threads go. */
export function KindEditor({ kind, actions, onClose }: PanelProps & { kind: ThreadKind }) {
  const { t } = useTranslation()
  const view = useMapView()
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const [deleting, setDeleting] = useState(false)
  const [moveTo, setMoveTo] = useState<string | null>(null)
  const before = kindDraft(kind)
  const uses = view.map.threads.filter((thread) => thread.kind_id === kind.id).length
  const others = view.map.kinds.filter((k) => k.id !== kind.id)
  const label = t('threads.label.kind', { name: kind.name })
  const save = (patch: Partial<typeof before>) =>
    actions
      .change(label, 'kind', kind.id, kind.revision, before, { ...before, ...patch })
      .catch(failed)
  const remove = async () => {
    try {
      await actions.removeKind(label, kind.id, uses > 0 ? moveTo : null)
      setDeleting(false)
      onClose()
      undoNotice(t('threads.kind.deleted', { name: kind.name }), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <PanelFrame
      title={
        <span className="thr-kind-title">
          <LineSample kind={kind} />
          <span className="user-copy">{kind.name}</span>
        </span>
      }
      history={{ kind: 'kind', id: kind.id }}
      onClose={onClose}
    >
      <div className="thr-field">
        <Text component="span" className="thr-field-label">
          {t('threads.kind.name')}
        </Text>
        <InlineField
          label={t('threads.kind.name')}
          value={kind.name}
          empty={kind.name}
          max={threadLimits.kindName}
          required
          onSave={(name) => save({ name })}
        />
      </div>
      <ColourField
        label={t('threads.kind.colour')}
        value={kind.colour}
        onChange={(colour) => void save({ colour })}
      />
      <div className="thr-field">
        <Text component="span" className="thr-field-label" id={`thr-stroke-${kind.id}`}>
          {t('threads.kind.stroke')}
        </Text>
        <SegmentedControl
          aria-labelledby={`thr-stroke-${kind.id}`}
          value={kind.stroke}
          onChange={(stroke) => void save({ stroke: stroke as ThreadKind['stroke'] })}
          data={strokes.map((s) => ({ value: s, label: t(`threads.kind.stroke.${s}`) }))}
        />
      </div>
      <div className="thr-field">
        <Text component="span" className="thr-field-label" id={`thr-width-${kind.id}`}>
          {t('threads.kind.width')}
        </Text>
        <SegmentedControl
          aria-labelledby={`thr-width-${kind.id}`}
          value={String(kind.width)}
          onChange={(width) => void save({ width: Number(width) })}
          data={([1, 2, 3] as const).map((w) => ({
            value: String(w),
            label: t(`threads.kind.width.${w}`),
          }))}
        />
      </div>
      <div className="thr-field">
        <Text component="span" className="thr-field-label" id={`thr-arrow-${kind.id}`}>
          {t('threads.kind.arrow')}
        </Text>
        <SegmentedControl
          aria-labelledby={`thr-arrow-${kind.id}`}
          value={kind.arrow}
          onChange={(arrow) => void save({ arrow: arrow as ThreadKind['arrow'] })}
          data={arrows.map((a) => ({ value: a, label: t(`threads.kind.arrow.${a}`) }))}
        />
      </div>
      <div className="thr-field" role="radiogroup" aria-label={t('threads.kind.icon')}>
        <Text component="span" className="thr-field-label" aria-hidden="true">
          {t('threads.kind.icon')}
        </Text>
        <div className="thr-icons">
          <button
            type="button"
            role="radio"
            aria-checked={kind.icon === null}
            className="thr-icon-choice"
            onClick={() => void save({ icon: null })}
          >
            <span className="thr-icon-none">{t('threads.kind.icon.none')}</span>
          </button>
          {kindIcons.map((icon) => {
            const Icon = kindIconOf[icon]
            return (
              <button
                key={icon}
                type="button"
                role="radio"
                aria-checked={kind.icon === icon}
                aria-label={t(`threads.kind.icon.${icon}`)}
                className="thr-icon-choice"
                onClick={() => void save({ icon })}
              >
                <Icon size={20} color={kind.colour} aria-hidden="true" />
              </button>
            )
          })}
        </div>
      </div>
      <Text c="dimmed" size="sm">
        {t('threads.kind.uses', { count: uses })}
      </Text>
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          disabled={others.length === 0}
          onClick={() => {
            setMoveTo(others[0]?.id ?? null)
            setDeleting(true)
          }}
        >
          {t('threads.kind.delete')}
        </Button>
      </Group>
      {others.length === 0 && (
        <Text c="dimmed" size="sm">
          {t('threads.kind.last')}
        </Text>
      )}
      <Modal
        opened={deleting}
        onClose={() => setDeleting(false)}
        title={t('threads.kind.deleteTitle', { name: kind.name })}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        centered
      >
        <Stack gap="md">
          {uses > 0 ? (
            <Select
              label={t('threads.kind.deleteMove', { count: uses })}
              value={moveTo}
              allowDeselect={false}
              data={others.map((k) => ({ value: k.id, label: k.name }))}
              onChange={setMoveTo}
            />
          ) : (
            <Text>{t('threads.kind.deleteUnused')}</Text>
          )}
          <Group justify="flex-end">
            <Button color="red" onClick={() => void remove()} disabled={uses > 0 && !moveTo}>
              {t('threads.kind.deleteConfirm')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </PanelFrame>
  )
}

/** A colour from the map's palette, as radio swatches. */
function ColourField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (colour: string) => void
}) {
  const { t } = useTranslation()
  const choices: string[] = palette.includes(value as (typeof palette)[number])
    ? [...palette]
    : [value, ...palette]
  return (
    <div className="thr-field" role="radiogroup" aria-label={label}>
      <Text component="span" className="thr-field-label" aria-hidden="true">
        {label}
      </Text>
      <div className="thr-swatches">
        {choices.map((colour) => (
          <button
            key={colour}
            type="button"
            role="radio"
            aria-checked={colour === value}
            aria-label={paletteNames[colour] ? t(`threads.colour.${paletteNames[colour]}`) : colour}
            className="thr-swatch"
            style={{ background: colour }}
            onClick={() => onChange(colour)}
          />
        ))}
      </div>
    </div>
  )
}

/** Edits a sticky note: its words, colour, picture and who it is on. */
export function StickyEditor({ sticky, actions, onClose }: PanelProps & { sticky: Sticky }) {
  const { t } = useTranslation()
  const view = useMapView()
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const before = stickyDraft(sticky)
  const [body, setBody] = useState(sticky.body)
  const [shown, setShown] = useState(sticky.body)
  if (sticky.body !== shown) {
    setShown(sticky.body)
    setBody(sticky.body)
  }
  const save = (patch: Partial<typeof before>) =>
    actions
      .change(t('threads.label.note'), 'sticky', sticky.id, sticky.revision, before, {
        ...before,
        ...patch,
      })
      .catch(failed)
  const on = sticky.person_id
    ? view.people.get(sticky.person_id)?.name
    : sticky.thread_id
      ? (() => {
          const thread = view.map.threads.find((x) => x.id === sticky.thread_id)
          const kind = thread && view.kinds.get(thread.kind_id)
          return thread && kind
            ? t('threads.thread.label', {
                kind: kind.name,
                from: view.people.get(thread.from_person)?.name ?? '',
                to: view.people.get(thread.to_person)?.name ?? '',
              })
            : undefined
        })()
      : undefined
  const remove = async () => {
    try {
      await actions.change(
        t('threads.label.note'),
        'sticky',
        sticky.id,
        sticky.revision,
        before,
        null,
      )
      onClose()
      undoNotice(t('threads.note.deleted'), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <PanelFrame
      title={t('threads.note.title')}
      history={{ kind: 'sticky', id: sticky.id }}
      onClose={onClose}
    >
      <Text size="sm" c="dimmed" className="user-copy">
        {on ? t('threads.note.on', { name: on }) : t('threads.note.loose')}
      </Text>
      <Textarea
        label={t('threads.note.body')}
        autosize
        minRows={3}
        maxLength={threadLimits.sticky}
        value={body}
        onChange={(event) => setBody(event.currentTarget.value)}
        onBlur={() => {
          const next = body.trim()
          if (!next) return setBody(sticky.body)
          if (next !== sticky.body) void save({ body: next })
        }}
      />
      <div className="thr-field" role="radiogroup" aria-label={t('threads.note.colour')}>
        <Text component="span" className="thr-field-label" aria-hidden="true">
          {t('threads.note.colour')}
        </Text>
        <div className="thr-swatches">
          {stickyColours.map((colour) => (
            <button
              key={colour}
              type="button"
              role="radio"
              aria-checked={sticky.colour === colour}
              aria-label={t(`threads.note.colour.${colour}`)}
              className={`thr-swatch thr-sticky-swatch is-${colour}`}
              onClick={() => void save({ colour })}
            />
          ))}
        </div>
      </div>
      <PictureField picture={sticky.picture} onChange={(picture_id) => save({ picture_id })} />
      <Switch
        label={t('threads.note.fold')}
        checked={sticky.folded}
        onChange={(event) => void save({ folded: event.currentTarget.checked })}
      />
      {view.chronicle.dm && (
        <Switch
          label={t('threads.note.dmOnly')}
          checked={sticky.dm_only}
          onChange={(event) => void save({ dm_only: event.currentTarget.checked })}
        />
      )}
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('threads.note.delete')}
        </Button>
      </Group>
    </PanelFrame>
  )
}

/** Edits a zone: its name and colour; it is moved and resized on the map. */
export function ZoneEditor({ zone, actions, onClose }: PanelProps & { zone: Zone }) {
  const { t } = useTranslation()
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const before = zoneDraft(zone)
  const save = (patch: Partial<typeof before>) =>
    actions
      .change(t('threads.label.zone'), 'zone', zone.id, zone.revision, before, {
        ...before,
        ...patch,
      })
      .catch(failed)
  const remove = async () => {
    try {
      await actions.change(t('threads.label.zone'), 'zone', zone.id, zone.revision, before, null)
      onClose()
      undoNotice(t('threads.zone.deleted'), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  return (
    <PanelFrame
      title={<span className="user-copy">{zone.name}</span>}
      history={{ kind: 'zone', id: zone.id }}
      onClose={onClose}
    >
      <div className="thr-field">
        <Text component="span" className="thr-field-label">
          {t('threads.zone.name')}
        </Text>
        <InlineField
          label={t('threads.zone.name')}
          value={zone.name}
          empty={zone.name}
          max={threadLimits.zoneName}
          required
          onSave={(name) => save({ name })}
        />
      </div>
      <ColourField
        label={t('threads.zone.colour')}
        value={zone.colour}
        onChange={(colour) => void save({ colour })}
      />
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('threads.zone.delete')}
        </Button>
      </Group>
    </PanelFrame>
  )
}

/** Edits an open plot thread: what is unresolved, who is in it and when it opened and closed. */
export function PlotEditor({ plot, actions, onClose }: PanelProps & { plot: Plot }) {
  const { t } = useTranslation()
  const view = useMapView()
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const before = plotDraft(plot)
  const save = (patch: Partial<typeof before>) =>
    actions
      .change(t('threads.label.plot'), 'plot', plot.id, plot.revision, before, {
        ...before,
        ...patch,
      })
      .catch(failed)
  const remove = async () => {
    try {
      await actions.change(t('threads.label.plot'), 'plot', plot.id, plot.revision, before, null)
      onClose()
      undoNotice(t('threads.plot.deleted'), async () => {
        await actions.undo().catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
  const people = view.chronicle.people
    .filter((person) => !person.archived || plot.people.includes(person.id))
    .map((person) => ({ value: person.id, label: person.name }))
  return (
    <PanelFrame
      title={t('threads.plot.title')}
      history={{ kind: 'plot', id: plot.id }}
      onClose={onClose}
    >
      <div className="thr-field">
        <Text component="span" className="thr-field-label">
          {t('threads.plot.body')}
        </Text>
        <InlineField
          label={t('threads.plot.body')}
          value={plot.body}
          empty={plot.body}
          max={threadLimits.plot}
          required
          onSave={(body) => save({ body })}
        />
      </div>
      <MultiSelect
        label={t('threads.plot.people')}
        data={people}
        value={plot.people}
        searchable
        maxValues={view.chronicle.dm ? 30 : maxPlotPeople}
        onChange={(ids) => void save({ people: ids })}
      />
      <Group grow align="flex-start">
        <EpisodeField
          label={t('threads.plot.from')}
          value={plot.from_episode}
          min={1}
          onSave={(value) => save({ from_episode: value ?? plot.from_episode })}
        />
        <EpisodeField
          label={t('threads.plot.closed')}
          value={plot.closed_episode}
          min={plot.from_episode}
          empty={t('threads.plot.open')}
          onSave={(value) => save({ closed_episode: value })}
        />
      </Group>
      {view.chronicle.dm && (
        <Switch
          label={t('threads.plot.dmOnly')}
          checked={plot.dm_only}
          onChange={(event) => void save({ dm_only: event.currentTarget.checked })}
        />
      )}
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="red"
          leftSection={<Trash2 size={16} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('threads.plot.delete')}
        </Button>
      </Group>
    </PanelFrame>
  )
}

/** "Connect with…": the keyboard and screen-reader way to draw a thread (H9). */
export function ConnectDialog({
  from,
  onClose,
  onCreate,
}: {
  from: Person | null
  onClose: () => void
  onCreate: (from: string, to: string, kindId: string) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const [to, setTo] = useState<string | null>(null)
  const [kind, setKind] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  if ((from?.id ?? null) !== shown) {
    setShown(from?.id ?? null)
    setTo(null)
    setKind(view.map.kinds[0]?.id ?? null)
  }
  const people = view.chronicle.people
    .filter((person) => !person.archived && person.id !== from?.id)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => ({ value: person.id, label: person.name }))
  return (
    <Modal
      opened={from !== null}
      onClose={onClose}
      title={from ? t('threads.connect.title', { name: from.name }) : ''}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!from || !to || !kind) return
          setBusy(true)
          void onCreate(from.id, to, kind).finally(() => setBusy(false))
        }}
      >
        <Stack gap="md">
          <Select
            label={t('threads.connect.person')}
            placeholder={t('threads.connect.personPlaceholder')}
            data={people}
            value={to}
            onChange={setTo}
            searchable
            data-autofocus
            nothingFoundMessage={t('threads.searchNone')}
          />
          <div className="thr-field" role="radiogroup" aria-label={t('threads.connect.kind')}>
            <Text component="span" className="thr-field-label" aria-hidden="true">
              {t('threads.connect.kind')}
            </Text>
            <div className="thr-kind-choices">
              {view.map.kinds.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="radio"
                  aria-checked={kind === k.id}
                  className="thr-kind-choice"
                  onClick={() => setKind(k.id)}
                >
                  <KindMark kind={k} />
                  <span className="user-copy">{k.name}</span>
                </button>
              ))}
            </div>
          </div>
          <Group justify="flex-end">
            <Button
              type="submit"
              loading={busy}
              disabled={!to || !kind}
              leftSection={<Plus size={16} aria-hidden="true" />}
            >
              {t('threads.connect.create')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/** Which editor a panel target opens; null when its element is gone. */
export function PanelFor({
  target,
  actions,
  onClose,
  personPanel,
}: {
  target: PanelTarget
  actions: MapActions
  onClose: () => void
  personPanel: (person: Person) => ReactNode
}) {
  const view = useMapView()
  const { map } = view
  if (target.kind === 'person') {
    const person = view.people.get(target.id)
    return person ? personPanel(person) : null
  }
  if (target.kind === 'thread') {
    const thread = map.threads.find((x) => x.id === target.id)
    return thread ? (
      <ThreadEditor key={thread.id} thread={thread} actions={actions} onClose={onClose} />
    ) : null
  }
  if (target.kind === 'kind') {
    const kind = map.kinds.find((x) => x.id === target.id)
    return kind ? (
      <KindEditor key={kind.id} kind={kind} actions={actions} onClose={onClose} />
    ) : null
  }
  if (target.kind === 'sticky') {
    const sticky = map.stickies.find((x) => x.id === target.id)
    return sticky ? (
      <StickyEditor key={sticky.id} sticky={sticky} actions={actions} onClose={onClose} />
    ) : null
  }
  if (target.kind === 'zone') {
    const zone = map.zones.find((x) => x.id === target.id)
    return zone ? (
      <ZoneEditor key={zone.id} zone={zone} actions={actions} onClose={onClose} />
    ) : null
  }
  const plot = map.plots.find((x) => x.id === target.id)
  return plot ? <PlotEditor key={plot.id} plot={plot} actions={actions} onClose={onClose} /> : null
}
