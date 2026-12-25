import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
  Menu,
  Select,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core'
import {
  ChevronDown,
  ChevronRight,
  Eye,
  ImagePlus,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useCampaign, useCampaignView } from '@/features/campaigns'
import { ShownWall, shownTo, useShown } from '@/features/showing'
import { EmptyPage } from '@/shared/ui/empty-page'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { useAlbum, useAlbumWrites, usePictureUploads } from '../album-api'
import { UploadTile } from './upload-tile'
import { useMissingLink } from './missing-link'
import {
  albumLimits,
  daysLeft,
  kept,
  onTab,
  pictureDraft,
  playerAlbum,
  removedPictures,
  rolls,
  type Album,
  type AlbumTab,
  type NamedAlbum,
  type Picture,
} from '../domain/album'
import { latestEpisode, type Chronicle } from '../domain/chronicle'
import { rollLabel } from './words'
import { useSaveFailed } from './feedback'
import { PictureImage } from './picture-thumb'
import { PictureViewer } from './picture-viewer'
import { withoutParam } from './without-param'

/** RYT-009: the album place. */
export function AlbumPlace({ chronicle }: { chronicle: Chronicle }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const query = useAlbum()
  const { previewUserId } = useCampaignView()
  const wall = useShown(campaign.id)
  // Both at once, so that the tabs never move under a finger when "Mostrado" comes to be the first.
  if (query.isPending || (wall.isLoading && wall.errorUpdateCount === 0))
    return <Loader aria-label={t('common.loading')} />
  if (!query.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('chronicles.album.error')}</Text>
          <Button size="sm" variant="default" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  // The DM previewing as a Player sees exactly what a Player would.
  const album = campaign.role === 'dm' ? query.data : playerAlbum(query.data, chronicle)
  const previewing = query.data.dm && campaign.role !== 'dm'
  // The DM's list as that Player has it; as no Player in particular, nobody knows what they keep.
  const things = !previewing
    ? (wall.data?.items ?? [])
    : previewUserId === null
      ? []
      : shownTo(wall.data?.items ?? [], previewUserId)
  // Counted, not `isError`, which goes away while it is asked for again.
  const unread = wall.errorUpdateCount > 0 && !wall.data && !(previewing && previewUserId === null)
  return (
    <AlbumBody
      chronicle={chronicle}
      album={album}
      hung={
        things.length > 0
          ? {
              count: `${things.length}${wall.hasNextPage ? '+' : ''}`,
              asPlayer: previewing ? previewUserId : null,
            }
          : unread
            ? { count: null, asPlayer: previewing ? previewUserId : null }
            : null
      }
    />
  )
}

/** RYT-266: "Mostrado", which is there only with something in it, or when it could not be read. */
type Hung = { count: string | null; asPlayer: string | null }
/** Its place in the address: `/chronicles/album?shown` opens it. */
const shownParam = 'shown'

/** A tile's width follows the picture's shape; the row height is set in CSS. */
const tileFlex = (width: number, height: number) => {
  const ratio = Math.min(3, Math.max(0.4, width / Math.max(1, height)))
  return { flex: `${ratio} 1 calc(var(--chr-row) * ${ratio})` }
}

function AlbumBody({
  chronicle,
  album,
  hung,
}: {
  chronicle: Chronicle
  album: Album
  hung: Hung | null
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const phone = usePhone()
  const failed = useSaveFailed()
  const writes = useAlbumWrites()
  const uploads = usePictureUploads()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<AlbumTab>('rolls')
  const [secret, setSecret] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showRemoved, setShowRemoved] = useState(false)
  const [naming, setNaming] = useState<{
    id: string
    revision: number | null
    name: string
  } | null>(null)
  const [batch, setBatch] = useState<{ ids: string[] } | null>(null)
  const [dropping, setDropping] = useState<NamedAlbum | null>(null)
  const [now] = useState(() => Date.now())
  const input = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const latest = latestEpisode(chronicle)
  const dm = album.dm

  const portraits = useMemo(
    () => new Set(chronicle.people.flatMap((p) => (p.portrait ? [p.portrait.id] : []))),
    [chronicle.people],
  )
  const pictures = kept(album)
  const removed = removedPictures(album)
  const named = album.albums.slice().sort((a, b) => a.name.localeCompare(b.name))
  const onWall = hung !== null && params.has(shownParam)
  const pick = (value: AlbumTab) => {
    const wanted = value === shownParam
    if (!wanted) setTab(value)
    if (wanted === params.has(shownParam)) return
    const next = new URLSearchParams(params)
    if (wanted) next.set(shownParam, '')
    else next.delete(shownParam)
    setParams(next, { replace: true })
  }
  const activeTab =
    tab === 'rolls' || tab === 'maps' || tab === 'portraits' || named.some((a) => a.id === tab)
      ? tab
      : 'rolls'
  const shown = pictures.filter((p) => onTab(p, activeTab, portraits))
  const tabs: {
    value: AlbumTab
    label: string
    count: number | string | null
    secret?: boolean
  }[] = [
    ...(hung ? [{ value: shownParam, label: t('showing.tab'), count: hung.count }] : []),
    { value: 'rolls', label: t('chronicles.album.tab.rolls'), count: pictures.length },
    {
      value: 'maps',
      label: t('chronicles.album.tab.maps'),
      count: pictures.filter((p) => onTab(p, 'maps', portraits)).length,
    },
    {
      value: 'portraits',
      label: t('chronicles.album.tab.portraits'),
      count: pictures.filter((p) => onTab(p, 'portraits', portraits)).length,
    },
    ...named.map((a) => ({
      value: a.id,
      label: a.name,
      secret: a.dm_only,
      count: pictures.filter((p) => p.albums.includes(a.id)).length,
    })),
  ]
  const current = onWall ? null : (named.find((a) => a.id === activeTab) ?? null)

  // The viewer follows the address, so a link opens a picture; Back closes it (useBackToClose).
  const openId = params.get('picture')
  const open = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('picture', id)
    else next.delete('picture')
    setParams(next, { replace: true })
  }
  // RYT-258: the first steps and "+" on the cover come here to add: the picker opens when the browser
  // still counts their touch, and the button takes the focus either way.
  const adding = params.has('add')
  useEffect(() => {
    if (!adding) return
    setParams((now) => withoutParam(withoutParam(now, 'add'), shownParam), { replace: true })
    addRef.current?.focus()
    if (navigator.userActivation?.isActive) input.current?.click()
  }, [adding, setParams])
  const viewerList = shown.some((p) => p.id === openId) ? shown : pictures
  const viewerIndex = viewerList.findIndex((p) => p.id === openId)
  useMissingLink('picture', openId !== null && viewerIndex < 0, t('chronicles.link.picture'))

  const start = (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith('image/'))
    if (!images.length) return
    // What goes up is seen going up.
    if (onWall) pick('rolls')
    const ids = uploads.add(images, {
      episode: latest,
      caption: '',
      alt: '',
      albums: current
        ? [current.id]
        : activeTab === 'maps' || activeTab === 'portraits'
          ? [activeTab]
          : [],
      people: [],
      dm_only: dm && secret,
    })
    setBatch({ ids })
  }

  // The batch sheet opens once every picture of the batch has landed or failed.
  // A failed one waits for Retry or Discard first.
  const waiting = uploads.uploads.filter((u) => batch?.ids.includes(u.id)).length
  const batchOpen = batch !== null && waiting === 0
  const landed = batch ? album.pictures.filter((p) => batch.ids.includes(p.id)) : []

  const sheet = (list: Picture[], key: string) => {
    const busy = uploads.uploads.filter((u) =>
      key === 'flat' ? true : String(u.episode ?? 'none') === key,
    )
    if (!list.length && !busy.length) return null
    return (
      <ul className="chr-contact" aria-label={t('chronicles.album.pictures')}>
        {busy.map((upload) => (
          <UploadTile
            key={upload.id}
            upload={upload}
            onRetry={uploads.retry}
            onDiscard={uploads.discard}
          />
        ))}
        {list.map((picture) => (
          <li key={picture.id} style={tileFlex(picture.width, picture.height)}>
            <button
              type="button"
              className="chr-tile"
              data-picture={picture.id}
              aria-label={[
                picture.caption || t('chronicles.album.noCaption'),
                picture.dm_only ? t('chronicles.dmOnly') : '',
              ]
                .filter(Boolean)
                .join(', ')}
              onClick={() => open(picture.id)}
            >
              <PictureImage path={picture.thumb_path} alt="" />
              {picture.dm_only && (
                <span className="chr-tile-lock" aria-hidden="true">
                  <Lock size={14} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    )
  }

  const body =
    activeTab === 'rolls' ? (
      <div className="chr-rolls">
        {rolls(
          pictures,
          chronicle.episodes,
          uploads.uploads.flatMap((u) => (u.episode === null ? [] : [u.episode])),
        )
          .filter(
            (roll) =>
              roll.pictures.length > 0 || uploads.uploads.some((u) => u.episode === roll.episode),
          )
          .map((roll) => {
            const key = String(roll.episode ?? 'none')
            return (
              <section key={key} className="chr-roll" aria-labelledby={`chr-roll-${key}`}>
                <h2 className="chr-roll-head" id={`chr-roll-${key}`}>
                  <span className="chr-roll-ep">
                    {roll.episode === null
                      ? t('chronicles.album.unfiled')
                      : t('chronicles.ep', { number: roll.episode })}
                  </span>
                  {roll.title && <span className="chr-roll-title user-copy">{roll.title}</span>}
                  <span className="chr-meta">{roll.pictures.length}</span>
                </h2>
                {sheet(roll.pictures, key)}
              </section>
            )
          })}
      </div>
    ) : (
      sheet(shown, 'flat')
    )

  const empty = pictures.length === 0 && uploads.uploads.length === 0
  // A fresh album is one invitation (round ten, A1 A): no tabs at zero until the first picture.
  // The DM keeps the "DM only" switch, so a first secret picture is never shared by mistake.
  const fresh = empty && named.length === 0 && removed.length === 0 && hung === null
  const secretSwitch = dm && (
    <Switch
      className="chr-secret-switch content-switch"
      checked={secret}
      onChange={(event) => setSecret(event.currentTarget.checked)}
      label={t('chronicles.album.uploadSecret')}
      size="md"
    />
  )
  const addButton = (
    <Button
      ref={addRef}
      className={phone ? 'chr-add is-floating' : 'chr-add'}
      leftSection={<ImagePlus size={18} aria-hidden="true" />}
      onClick={() => input.current?.click()}
    >
      {t('chronicles.album.add')}
    </Button>
  )

  return (
    <div
      className={`chr-album${dragging ? ' is-dropping' : ''}`}
      onDragOver={(event) => {
        if (phone || !event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false)
      }}
      onDrop={(event) => {
        if (phone) return
        event.preventDefault()
        setDragging(false)
        start([...event.dataTransfer.files])
      }}
    >
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          start([...(event.currentTarget.files ?? [])])
          event.currentTarget.value = ''
        }}
      />
      {fresh ? (
        <EmptyPage
          painting="empty-pages/album"
          title={t('chronicles.album.emptyTitle')}
          text={phone ? undefined : t('chronicles.album.drop')}
        >
          <Button
            ref={addRef}
            className="chr-add"
            leftSection={<ImagePlus size={18} aria-hidden="true" />}
            onClick={() => input.current?.click()}
          >
            {t('chronicles.album.add')}
          </Button>
          {secretSwitch}
        </EmptyPage>
      ) : (
        <>
          <div className="chr-album-bar">
            <Tabs
              value={onWall ? shownParam : activeTab}
              onChange={(value) => value && pick(value)}
              className="chr-album-tabs"
              activateTabWithKeyboard={false}
            >
              <Tabs.List aria-label={t('chronicles.album.albums')}>
                {tabs.map((item) => (
                  <Tabs.Tab key={item.value} value={item.value}>
                    {item.secret && <Lock size={12} aria-label={t('chronicles.dmOnly')} />}
                    <span className="user-copy">{item.label}</span>
                    {item.count !== null && <span className="chr-count">{item.count}</span>}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs>
            <ActionIcon
              variant="subtle"
              size={44}
              aria-label={t('chronicles.album.newAlbum')}
              onClick={() => setNaming({ id: crypto.randomUUID(), revision: null, name: '' })}
            >
              <Plus size={20} aria-hidden="true" />
            </ActionIcon>
            {current && (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    size={44}
                    aria-label={t('chronicles.album.albumMenu', { name: current.name })}
                  >
                    <MoreHorizontal size={20} aria-hidden="true" />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    leftSection={<Pencil size={16} aria-hidden="true" />}
                    onClick={() => setNaming({ ...current })}
                  >
                    {t('chronicles.album.rename')}
                  </Menu.Item>
                  {dm && (
                    // D3 A: a DM-only album keeps its name and its own pictures from Players.
                    <Menu.Item
                      leftSection={
                        current.dm_only ? (
                          <Eye size={16} aria-hidden="true" />
                        ) : (
                          <Lock size={16} aria-hidden="true" />
                        )
                      }
                      onClick={() =>
                        void writes.albumSecret
                          .mutateAsync({
                            id: current.id,
                            revision: current.revision,
                            secret: !current.dm_only,
                          })
                          .catch(failed)
                      }
                    >
                      {current.dm_only
                        ? t('chronicles.album.showPlayers')
                        : t('chronicles.album.hidePlayers')}
                    </Menu.Item>
                  )}
                  <Menu.Item
                    color="red"
                    leftSection={<Trash2 size={16} aria-hidden="true" />}
                    onClick={() => setDropping(current)}
                  >
                    {t('chronicles.album.deleteAlbum')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
            {!onWall && (
              <div className="chr-album-actions">
                {secretSwitch}
                {!phone && addButton}
              </div>
            )}
          </div>

          {onWall ? (
            <PartBoundary look="panel" name={t('showing.tab')}>
              <Suspense fallback={<Loader aria-label={t('common.loading')} />}>
                <ShownWall campaignId={campaign.id} asPlayer={hung.asPlayer} />
              </Suspense>
            </PartBoundary>
          ) : empty ? (
            <div className="chr-panel chr-album-empty">
              <Text>
                {activeTab === 'rolls'
                  ? t('chronicles.album.empty')
                  : t('chronicles.album.emptyTab')}
              </Text>
              {!phone && <Text c="dimmed">{t('chronicles.album.drop')}</Text>}
            </div>
          ) : shown.length === 0 && activeTab !== 'rolls' && uploads.uploads.length === 0 ? (
            <div className="chr-panel chr-album-empty">
              <Text>{t('chronicles.album.emptyTab')}</Text>
            </div>
          ) : (
            body
          )}
        </>
      )}

      {!onWall && removed.length > 0 && (
        <section className="chr-removed">
          <button
            type="button"
            className="chr-archived-toggle"
            aria-expanded={showRemoved}
            aria-controls="chr-removed"
            onClick={() => setShowRemoved((value) => !value)}
          >
            {showRemoved ? (
              <ChevronDown size={16} aria-hidden="true" />
            ) : (
              <ChevronRight size={16} aria-hidden="true" />
            )}
            {t('chronicles.album.removedList', { count: removed.length })}
          </button>
          {showRemoved && (
            <ul className="chr-removed-list" id="chr-removed">
              {removed.map((picture) => (
                <li key={picture.id}>
                  <PictureImage path={picture.thumb_path} alt="" className="chr-removed-thumb" />
                  <span className="chr-removed-text">
                    <span className="user-copy">
                      {picture.caption || t('chronicles.album.noCaption')}
                    </span>
                    <span className="chr-meta">
                      {t('chronicles.album.daysLeft', {
                        count: daysLeft(picture.removed_at!, now),
                      })}
                    </span>
                  </span>
                  <Button
                    variant="default"
                    leftSection={<RotateCcw size={16} aria-hidden="true" />}
                    loading={writes.remove.isPending && writes.remove.variables?.id === picture.id}
                    onClick={() =>
                      void writes.remove
                        .mutateAsync({ id: picture.id, revision: picture.revision, removed: false })
                        .catch(failed)
                    }
                  >
                    {t('chronicles.album.restore')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {phone && !fresh && !onWall && addButton}

      {viewerIndex >= 0 && (
        <PictureViewer
          pictures={viewerList}
          index={viewerIndex}
          album={album}
          chronicle={chronicle}
          onShow={(id) => {
            const next = new URLSearchParams(params)
            next.set('picture', id)
            setParams(next, { replace: true })
          }}
          onClose={() => {
            const id = openId
            open(null)
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>(`[data-picture="${id}"]`)?.focus(),
            )
          }}
        />
      )}

      <AlbumName
        value={naming}
        onClose={() => setNaming(null)}
        onSaved={(id) => {
          setNaming(null)
          pick(id)
        }}
      />

      <Modal
        opened={dropping !== null}
        onClose={() => setDropping(null)}
        title={t('chronicles.album.deleteTitle', { name: dropping?.name ?? '' })}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        centered
      >
        <Text className="user-copy">{t('chronicles.album.deleteBody')}</Text>
        <div className="chr-confirm-actions">
          <Button variant="default" onClick={() => setDropping(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            color="red"
            variant="light"
            loading={writes.dropAlbum.isPending}
            onClick={() => {
              if (!dropping) return
              void writes.dropAlbum
                .mutateAsync({ id: dropping.id, revision: dropping.revision })
                .then(() => {
                  setDropping(null)
                  setTab('rolls')
                })
                .catch((error: unknown) => {
                  setDropping(null)
                  failed(error)
                })
            }}
          >
            {t('chronicles.album.deleteConfirm')}
          </Button>
        </div>
      </Modal>

      <BatchSheet
        opened={batchOpen && landed.length > 0}
        ids={batch?.ids ?? []}
        landed={landed}
        album={album}
        chronicle={chronicle}
        onApply={(change) => uploads.retarget(batch?.ids ?? [], change)}
        onClose={() => {
          setBatch(null)
          requestAnimationFrame(() => (addRef.current ?? input.current)?.focus())
        }}
      />
    </div>
  )
}

/** Names a new album or renames one. */
function AlbumName({
  value,
  onClose,
  onSaved,
}: {
  value: { id: string; revision: number | null; name: string } | null
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const { t } = useTranslation()
  const writes = useAlbumWrites()
  const [name, setName] = useState('')
  const [shown, setShown] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if ((value?.id ?? null) !== shown) {
    setShown(value?.id ?? null)
    setName(value?.name ?? '')
    setError(null)
  }
  const submit = async () => {
    if (!value || !name.trim()) return
    try {
      await writes.album.mutateAsync({ id: value.id, revision: value.revision, name: name.trim() })
      onSaved(value.id)
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : ''
      setError(
        code === 'taken'
          ? t('chronicles.album.taken')
          : code === 'quota'
            ? t('chronicles.album.tooMany')
            : t('chronicles.saveError.unavailable'),
      )
    }
  }
  return (
    <Modal
      opened={value !== null}
      onClose={onClose}
      title={
        value?.revision === null ? t('chronicles.album.newAlbum') : t('chronicles.album.rename')
      }
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Stack gap="md">
          <TextInput
            label={t('chronicles.album.name')}
            value={name}
            maxLength={albumLimits.name}
            required
            data-autofocus
            error={error}
            onChange={(event) => {
              setName(event.currentTarget.value)
              setError(null)
            }}
          />
          <Group justify="flex-end">
            <Button type="submit" loading={writes.album.isPending} disabled={!name.trim()}>
              {t('chronicles.album.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/** Á2: after a batch lands, one sheet moves it to another roll, files it or hides it. */
function BatchSheet({
  opened,
  ids,
  landed,
  album,
  chronicle,
  onApply,
  onClose,
}: {
  opened: boolean
  ids: string[]
  landed: Picture[]
  album: Album
  chronicle: Chronicle
  onApply: (change: Partial<Picture>) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const writes = useAlbumWrites()
  const failed = useSaveFailed()
  const latest = latestEpisode(chronicle)
  const first = landed[0]
  const [episode, setEpisode] = useState<string>(String(first?.episode ?? latest))
  const [extra, setExtra] = useState<string | null>(null)
  const [secret, setSecret] = useState(first?.dm_only ?? false)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  if (opened !== shown) {
    setShown(opened)
    if (opened) {
      setEpisode(String(first?.episode ?? latest))
      setExtra(null)
      setSecret(first?.dm_only ?? false)
    }
  }
  const numbers = Array.from(
    new Set([
      ...chronicle.episodes.map((e) => e.number),
      latest,
      ...landed.flatMap((p) => (p.episode ? [p.episode] : [])),
    ]),
  ).sort((a, b) => b - a)
  const titles = new Map(chronicle.episodes.map((e) => [e.number, e.title]))
  const apply = async () => {
    setBusy(true)
    const change = {
      episode: Number(episode),
      ...(album.dm ? { dm_only: secret } : {}),
    }
    onApply(change)
    try {
      for (const picture of landed) {
        const albums =
          extra && !picture.albums.includes(extra) ? [...picture.albums, extra] : picture.albums
        const draft = { ...pictureDraft(picture), ...change, albums }
        if (JSON.stringify(draft) !== JSON.stringify(pictureDraft(picture)))
          await writes.save.mutateAsync({ picture, draft })
      }
      onClose()
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('chronicles.album.batchTitle', { count: ids.length })}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <Stack gap="md">
        <Select
          label={t('chronicles.album.roll')}
          data={numbers.map((n) => ({
            value: String(n),
            label: rollLabel(t, n, titles.get(n)),
          }))}
          value={episode}
          allowDeselect={false}
          onChange={(value) => value && setEpisode(value)}
          data-autofocus
        />
        <Select
          label={t('chronicles.album.alsoIn')}
          placeholder={t('chronicles.album.noAlbum')}
          clearable
          data={[
            { value: 'maps', label: t('chronicles.album.tab.maps') },
            { value: 'portraits', label: t('chronicles.album.tab.portraits') },
            ...album.albums.map((a) => ({ value: a.id, label: a.name })),
          ]}
          value={extra}
          onChange={setExtra}
        />
        {album.dm && (
          <Switch
            checked={secret}
            onChange={(event) => setSecret(event.currentTarget.checked)}
            label={t('chronicles.dmOnly')}
            size="md"
          />
        )}
        <Group justify="flex-end">
          <Button onClick={() => void apply()} loading={busy}>
            {t('chronicles.album.done')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
