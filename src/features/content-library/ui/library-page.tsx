import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, FileUp, PencilLine, Plus, Search, Users } from 'lucide-react'
import { useAdminStatus } from '@/features/admin'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { PageHead } from '@/shared/ui/page-head'
import { usePhone } from '@/shared/ui/use-viewport'
import { draftsQuery, libraryQuery } from '../api'
import {
  contentCounts,
  entryName,
  entryOrigins,
  isCoverKind,
  knownKinds,
  libraryErrorCode,
  missingLanguage,
  packTitle,
  sortRows,
  type ContentLanguage,
  type ContentPack,
  type EntryOrigin,
} from '../domain/library'
import { EntryThumb } from './entry-image'
import { hasPicture } from './entry-picture'
import { ImportDialog, PackDialog, PublishDialog } from './dialogs'
import { OffersDialog } from './offers-dialog'
import { PackCoverField } from './pack-cover-field'
import { EntryEditor } from './entry-editor'
import { entryMeta, kindLabel, originFilterLabel, originLabel, packLine } from './labels'
import { hasKeptEdits, keepEdits, useKeptEditsVersion } from './unsaved'
import { routeOf } from '@/shared/lib/app-path'
import { BookshelfGlyph } from '@/shared/ui/glyphs/drawings/bookshelf'
import './library.css'

type Dialog =
  | { kind: 'pack'; pack: ContentPack | null }
  | { kind: 'import'; pack: ContentPack }
  | { kind: 'offers'; pack: ContentPack }
  | { kind: 'publish'; pack: ContentPack }
  | null

/** Library links and navigation that ask before an unsaved entry is left. */
export type Guard = {
  /** onClick of library links: asks first when the open entry has unsaved changes. */
  link: (event: MouseEvent<HTMLAnchorElement>) => void
  go: (to: string) => void
}

/**
 * RYT-093 content library manager: packs, the entries of one kind and the entry editor, in three
 * columns on a laptop, two on a tablet and one screen at a time on a phone (the route decides).
 */
export function LibraryPage() {
  const { t, i18n } = useTranslation()
  const language: ContentLanguage = i18n.language.startsWith('en') ? 'en' : 'es'
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const params = useParams()
  const navigate = useNavigate()
  const phone = usePhone()
  const library = useQuery(libraryQuery(userId))
  const [dialog, setDialog] = useState<Dialog>(null)
  const location = useLocation()
  // A notice belongs to the screen it was raised on: it shows there and goes once that screen is
  // left (`seen` waits for a notice raised just before navigating to its screen).
  const [notice, setNotice] = useState<{ text: string; at: string; seen: boolean } | null>(null)
  if (notice && !notice.seen && notice.at === location.pathname)
    setNotice({ ...notice, seen: true })
  if (notice?.seen && notice.at !== location.pathname) setNotice(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const dirty = useRef(false)
  const returnFocus = useRef<HTMLElement | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const listScroll = useRef(0)
  const previousDepth = useRef<string | null>(null)
  const lastEntry = useRef<string | null>(null)
  const lastPack = useRef<string | null>(null)
  // The pack heading takes focus once it renders (it may still be loading after an upload).
  const entriesFocus = useRef(false)
  const entriesTitle = useCallback((node: HTMLHeadingElement | null) => {
    if (!node || !entriesFocus.current) return
    entriesFocus.current = false
    node.focus()
  }, [])
  const focusEntries = () => {
    entriesFocus.current = true
    requestAnimationFrame(() => {
      const node = document.getElementById('lib-entries-title')
      if (node instanceof HTMLHeadingElement) entriesTitle(node)
    })
  }

  const openDialog = (next: Dialog) => {
    returnFocus.current = document.activeElement as HTMLElement | null
    setDialog(next)
  }
  // Closed dialogs give focus back to what opened them, or to the page heading.
  const closeDialog = () => {
    setDialog(null)
    const target = returnFocus.current
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus()
      else titleRef.current?.focus()
    })
  }
  const go = useCallback(
    (to: string) => {
      if (dirty.current) setLeaving(to)
      else void navigate(to)
    },
    [navigate],
  )
  const guard: Guard = {
    link: (event) => {
      const to =
        routeOf(event.currentTarget.href, window.location.origin, import.meta.env.BASE_URL) ?? ''
      // The open screen itself: nothing to leave.
      if (to === location.pathname) return event.preventDefault()
      if (!dirty.current) return
      event.preventDefault()
      setLeaving(to)
    },
    go,
  }
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  const packs = library.data?.packs ?? []
  // After a delete, focus moves to the pack list once the deleted pack has left it.
  const deletedPack = useRef<string | null>(null)
  useEffect(() => {
    const gone = deletedPack.current
    if (!gone || !library.data || library.data.packs.some((p) => p.id === gone)) return
    deletedPack.current = null
    ;(document.getElementById('lib-packs-title') ?? titleRef.current)?.focus()
  }, [library.data])
  const pack = packs.find((p) => p.id === params.packId) ?? null
  const depth = !pack ? 'packs' : params.entryId ? 'editor' : 'entries'
  // Phones show one pane: the editor starts at the top, and the list comes back where it was,
  // with focus on the entry just left.
  useEffect(() => {
    if (!phone) return
    const keep = () => {
      if (previousDepth.current === 'entries') listScroll.current = window.scrollY
    }
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [phone])
  useLayoutEffect(() => {
    const active = document.activeElement
    if (!phone) {
      // Side by side, focus only moves when the change removed the focused element (browser back
      // from an entry, for one): to the row just left, else the heading of the pane shown.
      if (previousDepth.current !== null && (!active || active === document.body)) {
        const row = params.entryId
          ? null
          : document.querySelector<HTMLElement>(`[data-entry="${lastEntry.current}"]`)
        const target =
          depth === 'packs'
            ? (document.querySelector<HTMLElement>(`[data-pack="${lastPack.current}"]`) ??
              document.getElementById('lib-packs-title'))
            : (row ?? document.getElementById('lib-entries-title'))
        target?.focus({ preventScroll: true })
      }
    } else if (depth === 'entries' && previousDepth.current === 'editor') {
      window.scrollTo(0, listScroll.current)
      const row = document.querySelector<HTMLElement>(`[data-entry="${lastEntry.current}"]`)
      ;(row ?? document.getElementById('lib-entries-title'))?.focus({ preventScroll: true })
    } else if (depth !== previousDepth.current && previousDepth.current !== null) {
      window.scrollTo(0, 0)
      // The pane that held the pressed link is hidden: focus the screen that replaced it.
      const target =
        depth === 'packs'
          ? (document.querySelector<HTMLElement>(`[data-pack="${lastPack.current}"]`) ??
            document.getElementById('lib-packs-title'))
          : depth === 'entries'
            ? document.getElementById('lib-entries-title')
            : null
      target?.focus({ preventScroll: true })
    }
    if (params.packId) lastPack.current = params.packId
    if (params.entryId) lastEntry.current = params.entryId
    previousDepth.current = depth
  }, [depth, phone, params.packId, params.entryId])

  if (library.isPending)
    return (
      <div className="lib-page lib-center" role="status">
        <Loader aria-label={t('library.title')} />
      </div>
    )
  if (library.isError) {
    const code = libraryErrorCode(library.error.message)
    return (
      <div className="lib-page">
        <PageHead title={t('library.title')} />
        <Alert color="red" title={t(`library.error.${code}`)} role="alert">
          <Button variant="light" color="red" onClick={() => void library.refetch()}>
            {t('library.retry')}
          </Button>
        </Alert>
      </div>
    )
  }
  if (!library.data.editor)
    return (
      <div className="lib-page">
        <PageHead title={t('library.title')} />
        <div className="lib-empty">
          <BookshelfGlyph size={32} aria-hidden="true" />
          <Title order={2}>{t('library.forbiddenTitle')}</Title>
          <Button component={Link} to="/" variant="light">
            {t('library.backHome')}
          </Button>
        </div>
      </div>
    )

  // The reserved cover entry is not content: its kind is never a screen of its own.
  const kind = pack
    ? params.kind && !isCoverKind(params.kind)
      ? params.kind
      : defaultKind(pack)
    : null
  const newPackButton = (
    <Button
      variant="light"
      leftSection={<Plus size={18} aria-hidden="true" />}
      onClick={() => openDialog({ kind: 'pack', pack: null })}
    >
      {t('library.newPack')}
    </Button>
  )
  // On a phone, the inner screens keep the space for the pane: no lede, actions or visible title.
  const compact = phone && depth !== 'packs'

  return (
    <div className="lib-page">
      <PageHead
        title={t('library.title')}
        titleClassName={compact ? 'visually-hidden' : undefined}
        headingRef={titleRef}
        description={compact ? undefined : t('library.lede')}
        compactOnPhone
        actions={
          compact || packs.length === 0 ? undefined : (
            <Group gap="xs" wrap="wrap">
              {newPackButton}
            </Group>
          )
        }
      />
      {notice?.at === location.pathname && (
        <Alert
          role="status"
          className="lib-notice"
          withCloseButton
          closeButtonLabel={t('library.dismiss')}
          onClose={() => {
            setNotice(null)
            const heading = document.getElementById('lib-entries-title')
            if (heading instanceof HTMLHeadingElement && heading.offsetParent) heading.focus()
            else titleRef.current?.focus()
          }}
        >
          {notice.text}
        </Alert>
      )}
      {packs.length === 0 ? (
        <div className="lib-empty">
          <BookshelfGlyph size={32} aria-hidden="true" />
          <Title order={2}>{t('library.emptyTitle')}</Title>
          <Group gap="xs" justify="center">
            {newPackButton}
          </Group>
        </div>
      ) : (
        <div className={`lib-grid lib-depth-${depth}`}>
          <nav className="lib-pane lib-packs" aria-labelledby="lib-packs-title">
            <h2 id="lib-packs-title" className="lib-pane-title" tabIndex={-1}>
              {t('library.packs')}
            </h2>
            <ul className="lib-list">
              {packs.map((item) => {
                const to = `/library/${item.id}/${defaultKind(item)}`
                return (
                  <li key={item.id}>
                    <NavLink
                      to={to}
                      onClick={guard.link}
                      data-pack={item.id}
                      className={`lib-row${item.id === pack?.id ? ' is-current' : ''}`}
                      aria-current={item.id === pack?.id ? 'page' : undefined}
                    >
                      <span className="lib-row-name">{packTitle(item, language)}</span>
                      <span className="lib-row-meta">{packLine(t, item)}</span>
                      {!!item.pending && (
                        <span className="lib-row-state">
                          {t('library.pending', { count: item.pending })}
                        </span>
                      )}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </nav>
          <section className="lib-pane lib-entries" aria-labelledby="lib-entries-title">
            {pack && kind ? (
              <EntryPane
                key={pack.id}
                pack={pack}
                kind={kind}
                language={language}
                userId={userId}
                entryId={params.entryId}
                guard={guard}
                onEdit={() => openDialog({ kind: 'pack', pack })}
                onImport={() => openDialog({ kind: 'import', pack })}
                onPublish={() => openDialog({ kind: 'publish', pack })}
                onOffers={() => openDialog({ kind: 'offers', pack })}
                titleRef={entriesTitle}
              />
            ) : (
              <Text className="lib-prompt" id="lib-entries-title">
                {t('library.choosePack')}
              </Text>
            )}
          </section>
          <section className="lib-pane lib-editor" aria-label={t('library.form')}>
            {pack && kind && params.entryId ? (
              <EntryEditor
                key={`${pack.id}:${kind}:${params.entryId}`}
                pack={pack}
                kind={kind}
                entryId={params.entryId}
                language={language}
                userId={userId}
                guard={guard}
                onDirtyChange={(value) => {
                  dirty.current = value
                }}
                onCreated={(id) => {
                  dirty.current = false
                  void navigate(`/library/${pack.id}/${kind}/${id}`, { replace: true })
                }}
                onGone={() => {
                  dirty.current = false
                  void navigate(`/library/${pack.id}/${kind}`, { replace: true })
                  focusEntries()
                }}
              />
            ) : (
              <Text className="lib-prompt">{pack ? t('library.chooseEntry') : ''}</Text>
            )}
          </section>
        </div>
      )}
      <Modal
        opened={leaving !== null}
        onClose={() => setLeaving(null)}
        title={t('library.leaveTitle')}
        closeButtonProps={{ 'aria-label': t('library.cancel'), size: 44 }}
      >
        <Text>{t('library.leaveBody')}</Text>
        <Group justify="flex-end" mt="md">
          <Button variant="subtle" data-autofocus onClick={() => setLeaving(null)}>
            {t('library.keepEditing')}
          </Button>
          <Button
            color="red"
            variant="light"
            onClick={() => {
              const to = leaving
              if (pack && kind && params.entryId)
                keepEdits({ userId, packId: pack.id, kind, entryId: params.entryId }, null)
              dirty.current = false
              setLeaving(null)
              if (to) void navigate(to)
            }}
          >
            {t('library.discard')}
          </Button>
        </Group>
      </Modal>
      {dialog?.kind === 'pack' && (
        <PackDialog
          pack={dialog.pack}
          onClose={closeDialog}
          onSaved={(id) => {
            if (dialog.pack) return closeDialog()
            // A new pack opens, with focus on its heading.
            setDialog(null)
            go(`/library/${id}`)
            focusEntries()
          }}
          onDeleted={() => {
            deletedPack.current = dialog.pack?.id ?? null
            setDialog(null)
            go('/library')
          }}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog
          pack={dialog.pack}
          language={language}
          onClose={closeDialog}
          onDone={(message) => {
            closeDialog()
            setNotice({ text: message, at: location.pathname, seen: true })
          }}
        />
      )}
      {dialog?.kind === 'offers' && (
        <OffersDialog pack={dialog.pack} language={language} onClose={closeDialog} />
      )}
      {dialog?.kind === 'publish' && (
        <PublishDialog
          pack={dialog.pack}
          language={language}
          onClose={closeDialog}
          onDone={(message) => {
            // The publish banner that opened it is gone: focus the pack.
            setDialog(null)
            setNotice({ text: message, at: location.pathname, seen: true })
            focusEntries()
          }}
        />
      )}
    </div>
  )
}

/** The kind a pack opens on: creatures when it has them, else its largest kind. */
function defaultKind(pack: ContentPack): string {
  const counts = contentCounts(pack.drafts ?? pack.kinds)
  if (counts.creature) return 'creature'
  const [largest] = Object.entries(counts).sort((a, b) => b[1] - a[1])
  return largest?.[0] ?? 'creature'
}

function EntryPane({
  pack,
  kind,
  language,
  userId,
  entryId,
  guard,
  onEdit,
  onImport,
  onPublish,
  onOffers,
  titleRef,
}: {
  pack: ContentPack
  kind: string
  language: ContentLanguage
  userId: string
  entryId: string | undefined
  guard: Guard
  onEdit: () => void
  onImport: () => void
  onPublish: () => void
  onOffers: () => void
  titleRef: (node: HTMLHeadingElement | null) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  // RYT-174: the base pack's entries carry their origin; other packs send none and get no filter.
  const [origin, setOrigin] = useState<'all' | EntryOrigin>('all')
  // Another kind starts with an empty search and every origin.
  const [searchKind, setSearchKind] = useState(kind)
  if (searchKind !== kind) {
    setSearchKind(kind)
    setQuery('')
    setOrigin('all')
  }
  const drafts = useQuery(draftsQuery(userId, pack.id, kind))
  const counts = contentCounts(pack.drafts ?? pack.kinds)
  const kinds = [...new Set([...Object.keys(counts), ...knownKinds, kind])].map((value) => ({
    value,
    label: counts[value] ? `${kindLabel(t, value)} · ${counts[value]}` : kindLabel(t, value),
  }))
  // Rows mark entries with kept edits: repaint when that changes.
  useKeptEditsVersion()
  const found = sortRows(drafts.data ?? [], query, language)
  // Only where the kind mixes origins: a kind that is all SRD would offer two empty lists.
  const withOrigin = (drafts.data ?? []).some((row) => row.origin && row.origin !== 'srd')
  const shown = withOrigin ? origin : 'all'
  const rows = shown === 'all' ? found : found.filter((row) => row.origin === shown)
  const originCount = (value: EntryOrigin) => found.filter((row) => row.origin === value).length
  const title = packTitle(pack, language)
  // RYT-163: a private pack's owner, or a super admin, chooses the campaigns that see it.
  const admin = useAdminStatus()
  const manages = pack.visibility === 'private' && (pack.mine || admin.data?.super_admin === true)
  return (
    <Stack gap="sm" className="lib-entries-inner">
      <Link to="/library" onClick={guard.link} className="quiet-word lib-back">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('library.backToPacks')}
      </Link>
      <div className="lib-pack-head">
        <div>
          <h2 id="lib-entries-title" className="lib-pack-title" tabIndex={-1} ref={titleRef}>
            {title}
          </h2>
          <Text size="sm" c="dimmed" className="lib-pack-line">
            {packLine(t, pack)}
          </Text>
        </div>
        <Group gap={4} wrap="wrap">
          <Button
            variant="subtle"
            leftSection={<PencilLine size={18} aria-hidden="true" />}
            onClick={onEdit}
          >
            {t('library.editPack')}
          </Button>
          <Button
            variant="subtle"
            leftSection={<FileUp size={18} aria-hidden="true" />}
            onClick={onImport}
          >
            {t('library.import')}
          </Button>
          {manages && (
            <Button
              variant="subtle"
              leftSection={<Users size={18} aria-hidden="true" />}
              onClick={onOffers}
            >
              {t('library.offers.open')}
            </Button>
          )}
        </Group>
      </div>
      <PackCoverField pack={pack} language={language} userId={userId} />
      {!!pack.pending && (
        <div className="lib-banner">
          <span>{t('library.pending', { count: pack.pending })}</span>
          <Button onClick={onPublish}>{t('library.publish', { version: pack.version + 1 })}</Button>
        </div>
      )}
      <Select
        label={t('library.kindLabel')}
        data={kinds}
        value={kind}
        allowDeselect={false}
        onChange={(value) => value && guard.go(`/library/${pack.id}/${value}`)}
      />
      <TextInput
        type="search"
        aria-label={t('library.search', { pack: title })}
        placeholder={t('library.searchShort')}
        leftSection={<Search size={16} aria-hidden="true" />}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {withOrigin && (
        <SegmentedControl
          fullWidth
          aria-label={t('library.originFilter')}
          className="lib-origin"
          value={shown}
          onChange={(value) => setOrigin(value as 'all' | EntryOrigin)}
          data={[
            { value: 'all' as const, count: found.length },
            ...entryOrigins.map((value) => ({ value, count: originCount(value) })),
          ].map(({ value, count }) => ({
            value,
            label: (
              <span className="lib-origin-seg">
                <span>{originFilterLabel(t, value, title)}</span>{' '}
                <span className="lib-origin-n">{count}</span>
              </span>
            ),
          }))}
        />
      )}
      <Button
        variant="light"
        leftSection={<Plus size={18} aria-hidden="true" />}
        onClick={() => guard.go(`/library/${pack.id}/${kind}/new`)}
      >
        {t('library.newEntry')}
      </Button>
      {drafts.isPending ? (
        <Loader size="sm" aria-label={kindLabel(t, kind)} />
      ) : drafts.isError ? (
        <Alert
          color="red"
          role="alert"
          title={t(`library.error.${libraryErrorCode(drafts.error.message)}`)}
        >
          <Button variant="light" color="red" onClick={() => void drafts.refetch()}>
            {t('library.retry')}
          </Button>
        </Alert>
      ) : rows.length === 0 ? (
        <Text className="lib-prompt">
          {found.length > 0
            ? t('library.noOrigin')
            : query.trim()
              ? t('library.noMatches', { query: query.trim() })
              : t('library.noEntries')}
        </Text>
      ) : (
        <ul className="lib-list lib-entry-list">
          {rows.map((row) => {
            const missing = missingLanguage(row)
            // Before the first version every entry is new: the banner says it once.
            const state =
              row.state === 'published' || (row.state === 'new' && pack.version === 0)
                ? null
                : t(`library.state.${row.state}`)
            const to = `/library/${pack.id}/${kind}/${row.id}`
            return (
              <li key={row.id}>
                <NavLink
                  to={to}
                  onClick={guard.link}
                  data-entry={row.id}
                  className={`lib-row${row.id === entryId ? ' is-current' : ''}${row.state === 'deleted' ? ' is-deleted' : ''}${hasPicture(kind) ? ' has-thumb' : ''}`}
                  aria-current={row.id === entryId ? 'page' : undefined}
                >
                  {hasPicture(kind) && <EntryThumb row={row} userId={userId} />}
                  <span className="lib-row-name">{entryName(row, language)}</span>
                  <span className="lib-row-meta">
                    {[
                      entryMeta(t, row),
                      row.origin ? originLabel(t, row.origin, title) : null,
                      state,
                      missing ? t(`library.missing.${missing}`) : null,
                      hasKeptEdits({ userId, packId: pack.id, kind, entryId: row.id })
                        ? t('library.unsavedRow')
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </NavLink>
              </li>
            )
          })}
        </ul>
      )}
    </Stack>
  )
}
