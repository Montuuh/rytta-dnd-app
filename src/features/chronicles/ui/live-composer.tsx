import { useEffect, useId, useRef, useState } from 'react'
import {
  ActionIcon,
  Button,
  Combobox,
  FileButton,
  Switch,
  TextInput,
  VisuallyHidden,
  useCombobox,
} from '@mantine/core'
import { Camera, Lock, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { EncodedPicture } from '../data/album-repository'
import { encodePicture } from '../data/picture-encode'
import {
  buildNote,
  liveLimits,
  mentionQuery,
  pickMention,
  suggestPeople,
  type LiveNotePayload,
  type Picked,
} from '../domain/live'
import type { Person } from '../domain/chronicle'

type Failure = 'empty' | 'person' | 'long' | 'mentions' | 'picture' | 'device'

/**
 * RYT-218 (S4 A): one line with @ mentions, a Milestone switch, a picture and, for the DM, DM
 * only. The note is built here once, with its own ids, and handed to the queue.
 */
export function NoteComposer({
  people,
  dm,
  autoFocus,
  onNote,
}: {
  people: Person[]
  dm: boolean
  autoFocus?: boolean
  onNote: (
    payload: LiveNotePayload,
    picture: { caption: string; people: string[]; files: EncodedPicture } | null,
  ) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [written, setWritten] = useState('')
  const [caret, setCaret] = useState(0)
  const [picked, setPicked] = useState<Picked[]>([])
  const [milestone, setMilestone] = useState(false)
  const [dmOnly, setDmOnly] = useState(false)
  const [picture, setPicture] = useState<{ files: EncodedPicture; preview: string } | null>(null)
  const [encoding, setEncoding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() })

  useEffect(() => () => void (picture && URL.revokeObjectURL(picture.preview)), [picture])

  const at = mentionQuery(written, caret)
  const shown = at ? suggestPeople(people, at.query) : []
  const open = shown.length > 0

  const pick = (personId: string) => {
    const person = people.find((p) => p.id === personId)
    if (!person) return
    const next = pickMention(written, caret, person.name)
    setWritten(next.text)
    setCaret(next.caret)
    setPicked((list) => [
      ...list.filter((p) => p.id !== person.id),
      { id: person.id, name: person.name },
    ])
    combobox.closeDropdown()
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const choose = async (file: File | null) => {
    if (!file) return
    setEncoding(true)
    setFailure(null)
    try {
      const files = await encodePicture(file)
      setPicture({ files, preview: URL.createObjectURL(files.thumb) })
      setMilestone(false)
      setDmOnly(false)
    } catch {
      setFailure('picture')
    } finally {
      setEncoding(false)
    }
  }

  const submit = async () => {
    if (busy || encoding) return
    const built = buildNote(
      { written, picked, milestone, dmOnly, picture: picture !== null },
      { fact: crypto.randomUUID(), picture: picture ? crypto.randomUUID() : null },
      new Date(),
    )
    if (!built.ok) {
      setFailure(built.reason)
      input.current?.focus()
      return
    }
    setBusy(true)
    try {
      await onNote(
        built.payload,
        picture ? { caption: built.caption, people: built.people, files: picture.files } : null,
      )
      setWritten('')
      setCaret(0)
      setPicked([])
      setMilestone(false)
      setPicture(null)
      setFailure(null)
      // The sheet closes on send and gives focus back to the Note button.
      if (!autoFocus) input.current?.focus()
    } catch {
      setFailure('device')
    } finally {
      setBusy(false)
    }
  }

  const error = failure ? t(`live.problem.${failure}`) : null
  return (
    <form
      className="live-composer"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Combobox store={combobox} onOptionSubmit={pick} withinPortal={false} position="top-start">
        <Combobox.Target targetType="input">
          <TextInput
            ref={input}
            label={t('live.note')}
            labelProps={{ className: autoFocus ? 'live-label visually-hidden' : 'live-label' }}
            placeholder={
              picture
                ? t('live.captionHint')
                : milestone
                  ? t('live.milestoneHint')
                  : t('live.noteHint')
            }
            value={written}
            maxLength={liveLimits.text + 400}
            autoComplete="off"
            data-autofocus={autoFocus || undefined}
            error={error}
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              const value = event.currentTarget.value
              const position = event.currentTarget.selectionStart ?? value.length
              setWritten(value)
              setCaret(position)
              setFailure(null)
              if (mentionQuery(value, position)) {
                combobox.openDropdown()
                combobox.updateSelectedOptionIndex()
                requestAnimationFrame(() => combobox.selectFirstOption())
              } else combobox.closeDropdown()
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
            onBlur={() => combobox.closeDropdown()}
          />
        </Combobox.Target>
        <Combobox.Dropdown hidden={!open} className="live-suggest">
          <Combobox.Options aria-label={t('live.people')}>
            {shown.map((person) => (
              <Combobox.Option key={person.id} value={person.id} className="live-suggest-option">
                <span className="user-copy">{person.name}</span>
                {person.role && <small className="user-copy">{person.role}</small>}
              </Combobox.Option>
            ))}
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      <VisuallyHidden id={`${id}-hint`}>{t('live.mentionHelp')}</VisuallyHidden>

      {picture && (
        <div className="live-picture">
          <img src={picture.preview} alt="" />
          <ActionIcon
            variant="default"
            size={44}
            aria-label={t('live.removePicture')}
            onClick={() => setPicture(null)}
          >
            <X size={18} aria-hidden="true" />
          </ActionIcon>
        </div>
      )}

      <div className="live-tools">
        <Switch
          label={t('live.milestone')}
          checked={milestone}
          disabled={picture !== null}
          onChange={(event) => setMilestone(event.currentTarget.checked)}
          classNames={{ root: 'live-switch' }}
        />
        <FileButton onChange={(file) => void choose(file)} accept="image/*">
          {(props) => (
            <Button
              {...props}
              variant="subtle"
              color="gray"
              loading={encoding}
              leftSection={<Camera size={18} aria-hidden="true" />}
              className="live-tool"
            >
              {t('live.picture')}
            </Button>
          )}
        </FileButton>
        {dm && (
          <Switch
            label={
              <span className="live-switch-label">
                <Lock size={14} aria-hidden="true" />
                {t('live.dmOnly')}
              </span>
            }
            checked={dmOnly}
            disabled={picture !== null}
            onChange={(event) => setDmOnly(event.currentTarget.checked)}
            classNames={{ root: 'live-switch' }}
          />
        )}
        <Button type="submit" className="live-send" loading={busy} disabled={encoding}>
          {t('live.add')}
        </Button>
      </div>
    </form>
  )
}
