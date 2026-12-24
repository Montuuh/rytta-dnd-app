import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Textarea, TextInput } from '@mantine/core'
import { Check, ImageIcon, ImageOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import type { Showable } from '@/shared/ui/show-context'
import { stay, useTopLayerKeys } from '@/shared/ui/top-layer-keys'
import { loadDraft, saveDraft } from '../data/draft-store'
import { lengthOf, missing, nearLimit, tooLong } from '../domain/content'
import { contentOf, type ShowDraft } from '../domain/draft'
import { contentLimits, type PaperKind, type ShowContent } from '../domain/shows'
import { Paper } from './paper'
import { paperKinds, useSamples } from './samples'
import { PhotoButtons } from './show-sheet'
import { ShownViewer } from './shown-viewer'
import { useRoomy } from './use-roomy'
import { useLocalPicture } from './use-local-picture'
import './send-sheet.css'
import './compose.css'

/** A poster's picture: from the Album or from this device. */
export type PosterPicture = Showable | File | null

export type ComposeProps = {
  campaignId: string
  opened: boolean
  onClose: () => void
  /** The paper it opens on; without one, that of the draft. */
  paper?: PaperKind
  /** Kept by whoever opens it, for as long as the page lives. */
  picture: PosterPicture
  onPicture: (picture: PosterPicture) => void
  /** Chooses an Album picture for the poster; Crónicas offers it. */
  pickFromAlbum?: () => Promise<Showable | null>
  onDone: (content: ShowContent, picture: PosterPicture) => void
}

/** RYT-266 (M4): writing a letter, a note or a poster. What is written is kept until it is shown. */
export function Compose({ opened, ...props }: ComposeProps): ReactNode {
  return opened && <OpenCompose {...props} />
}

/** A poster is seen nailed to its wood, as in the viewer. */
const planks = {
  background: `linear-gradient(rgb(16 9 4 / 45%), rgb(16 9 4 / 45%)), url("${import.meta.env.BASE_URL}tabletop/textures/floors/wood-rough.webp") 0 0 / 300px`,
}

type Field = {
  name: string
  label: string
  value: string
  /** What a word there reads like. */
  sample?: string
  long?: boolean
  set: (next: string) => void
}

function OpenCompose({
  campaignId,
  onClose,
  paper,
  picture,
  onPicture,
  pickFromAlbum,
  onDone,
}: Omit<ComposeProps, 'opened'>) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const roomy = useRoomy()
  const samples = useSamples()
  const wanted = t('showing.wanted')
  const [draft, setDraft] = useState<ShowDraft>(() => {
    const kept = loadDraft(userId, campaignId, wanted)
    return paper ? { ...kept, paper } : kept
  })
  const [wrong, setWrong] = useState<{ field: string; words: string } | null>(null)
  const [preview, setPreview] = useState(false)
  const [noPhoto, setNoPhoto] = useState(false)
  /** With one chosen, where to take another from is asked only when it is to be changed. */
  const [changing, setChanging] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const album = useRef<HTMLButtonElement>(null)
  const changer = useRef<HTMLButtonElement>(null)

  useTopLayerKeys(true, onClose, stay)
  useLayoutEffect(() => {
    ignoreSecondTap()
    return () => ignoreSecondTap()
  }, [])

  const change = (next: ShowDraft) => {
    setDraft(next)
    setWrong(null)
    saveDraft(userId, campaignId, next, wanted)
  }
  const choose = (next: PosterPicture) => {
    setNoPhoto(false)
    setChanging(false)
    onPicture(next)
  }
  const { letter, poster } = draft
  const inLetter = (field: keyof typeof letter, label: string): Field => ({
    name: field,
    label,
    value: letter[field],
    set: (value) => change({ ...draft, letter: { ...letter, [field]: value } }),
  })
  const inPoster = (field: keyof typeof poster, label: string, sample?: string): Field => ({
    name: field,
    label,
    sample,
    value: poster[field],
    set: (value) => change({ ...draft, poster: { ...poster, [field]: value } }),
  })
  const text: Field = {
    name: 'body',
    label: t('showing.text'),
    value: draft.body,
    long: true,
    set: (body) => change({ ...draft, body }),
  }
  const fields: Record<PaperKind, Field[]> = {
    letter: [
      inLetter('greeting', t('showing.greeting')),
      text,
      inLetter('signature', t('showing.signature')),
    ],
    note: [text],
    poster: [
      inPoster('title', t('showing.posterTitle')),
      inPoster('who', t('showing.who'), t('showing.sample.who')),
      text,
      inPoster('reward', t('showing.reward')),
      inPoster('reward_for', t('showing.rewardFor'), t('showing.sample.rewardFor')),
      inPoster('signature', t('showing.signature')),
    ],
  }
  const content = contentOf(draft)
  const limits = contentLimits[draft.paper] as Record<string, number>
  const used = draft.paper === 'poster' ? picture : null
  const local = useLocalPicture(used)
  const { src } = local

  const done = () => {
    const empty = missing(content)
    const long = tooLong(content)
    const field = empty ?? long
    if (!field) return onDone(content, used)
    setWrong({
      field,
      words: t(
        empty === 'title' ? 'showing.titleFirst' : empty ? 'showing.writeFirst' : 'showing.tooLong',
      ),
    })
    form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus()
  }

  const drawField = ({ name, label, value, sample, long, set }: Field) => {
    const max = limits[name] ?? 0
    const props = {
      name,
      label,
      value,
      placeholder: sample,
      autoComplete: 'off',
      error: wrong?.field === name ? wrong.words : undefined,
      description: nearLimit(value, max)
        ? t('showing.used', { used: lengthOf(value), max })
        : undefined,
      inputWrapperOrder: ['label', 'input', 'description', 'error'] as (
        'label' | 'input' | 'description' | 'error'
      )[],
      onChange: (event: { currentTarget: { value: string } }) => set(event.currentTarget.value),
    }
    return long ? (
      <Textarea key={name} {...props} autosize minRows={4} />
    ) : (
      <TextInput key={name} {...props} />
    )
  }
  const pictureField = (
    <div key="picture" className="show-poster-picture" role="group" aria-labelledby="show-picture">
      <span id="show-picture" className="show-label">
        {t('showing.picture')}
      </span>
      {used && !noPhoto && (
        <span className="show-poster-chosen">
          {src ? (
            <img
              src={src}
              alt=""
              onError={() => {
                // A file that does not open is no picture. One of the Album only needs a new address.
                if (used instanceof File) {
                  setNoPhoto(true)
                  onPicture(null)
                } else local.onError()
              }}
            />
          ) : (
            <span className="show-poster-missing">
              {local.failed && <ImageOff size={24} aria-hidden="true" />}
            </span>
          )}
          <Button
            ref={changer}
            variant="default"
            aria-expanded={changing}
            onClick={() => setChanging((open) => !open)}
          >
            {t('showing.pictureChange')}
          </Button>
          <Button
            variant="subtle"
            leftSection={<X size={18} aria-hidden="true" />}
            onClick={() => {
              choose(null)
              focusWhenReady(() => album.current, { preventScroll: true, leaving: null })
            }}
          >
            {t('showing.pictureRemove')}
          </Button>
        </span>
      )}
      {noPhoto && (
        <p className="show-problem" role="alert">
          {t('showing.error.photo')}
        </p>
      )}
      {(!used || noPhoto || changing) && (
        <div className="show-two">
          {pickFromAlbum && (
            <Button
              ref={album}
              variant="default"
              leftSection={<ImageIcon size={20} aria-hidden="true" />}
              onClick={() =>
                void pickFromAlbum().then((next) => {
                  if (next) choose(next)
                  focusWhenReady(() => album.current ?? changer.current, { preventScroll: true })
                })
              }
            >
              {t('showing.fromAlbum')}
            </Button>
          )}
          <PhotoButtons onPhoto={choose} />
        </div>
      )}
    </div>
  )
  const drawn = fields[draft.paper].map(drawField)
  if (draft.paper === 'poster') drawn.splice(2, 0, pictureField)

  return (
    <>
      <Modal
        opened
        onClose={onClose}
        fullScreen
        closeOnEscape={false}
        returnFocus={false}
        zIndex={465}
        title={t('showing.write')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        classNames={{
          content: 'show-compose',
          header: 'show-compose-head',
          title: 'show-sheet-title',
          body: `show-compose-body${roomy ? ' is-roomy' : ''}`,
        }}
      >
        <form
          ref={form}
          className="show-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            done()
          }}
        >
          <div className="show-form-fields">
            <div role="radiogroup" aria-label={t('showing.paper')} className="show-papers">
              {paperKinds.map((kind) => (
                <label key={kind} className="show-pick">
                  <input
                    type="radio"
                    name="paper"
                    className="visually-hidden"
                    data-autofocus={draft.paper === kind || undefined}
                    checked={draft.paper === kind}
                    onChange={() => change({ ...draft, paper: kind })}
                  />
                  <span className="show-paper-art">
                    <Paper content={samples[kind]} size="thumb" />
                  </span>
                  <span className="show-pick-name">
                    {draft.paper === kind && (
                      <Check size={16} strokeWidth={3.4} aria-hidden="true" />
                    )}
                    {t(`showing.kind.${kind}`)}
                  </span>
                </label>
              ))}
            </div>
            {drawn}
          </div>
          <div className="show-dock show-compose-dock">
            {!roomy && (
              <Button variant="default" size="md" onClick={() => setPreview(true)}>
                {t('showing.preview')}
              </Button>
            )}
            <Button type="submit" size="md" aria-disabled={missing(content) !== null || undefined}>
              {t('showing.chooseWho')}
            </Button>
          </div>
        </form>
        {roomy && (
          <div
            className="show-seen-as"
            style={draft.paper === 'poster' ? planks : undefined}
            role="group"
            tabIndex={0}
            aria-label={t(`showing.kind.${draft.paper}`)}
          >
            <Paper content={content} src={src} onPictureError={local.onError} size="full" />
          </div>
        )}
      </Modal>
      <ShownViewer
        opened={preview}
        onClose={() => setPreview(false)}
        title={t(`showing.kind.${draft.paper}`)}
        content={content}
        picture={null}
        src={src}
      />
    </>
  )
}
