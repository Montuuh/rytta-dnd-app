import { createContext, useContext, useState, type ReactNode } from 'react'
import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { Trash2 } from 'lucide-react'
import { Selection } from '@tiptap/pm/state'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { useThreadWrites } from '../threads-api'
import { bookLetterLimits, dice, type BookRoll, type Die } from '../domain/book'
import type { Fact, Person } from '../domain/chronicle'
import { threadLimits, type Plot } from '../domain/threads'
import {
  ChapterThreads,
  Dialogue,
  Letter,
  Milestone,
  ProphecyCard,
  Roll,
  type WorldContext,
} from './book-blocks'
import { FactComposer } from './fact-composer'
import { useSaveFailed } from './feedback'
import { withMinus } from '@/shared/lib/signed'

/** RYT-217: the special blocks while writing (B1 A). Each block reads like the page and keeps its
 * own fields beside the text; the atoms carry a way to remove them for touch. */

type Blocks = {
  people: ReadonlyMap<string, Person>
  cast: { value: string; label: string }[]
  world: WorldContext | undefined
}
const BlocksCtx = createContext<Blocks | null>(null)

export function BlocksProvider({
  people,
  world,
  children,
}: {
  people: ReadonlyMap<string, Person>
  world: WorldContext | undefined
  children: ReactNode
}) {
  const cast = [...people.values()]
    .filter((person) => !person.archived)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => ({ value: person.id, label: person.name }))
  return <BlocksCtx.Provider value={{ people, cast, world }}>{children}</BlocksCtx.Provider>
}

const useBlocks = () => useContext(BlocksCtx)
const orNull = (value: string) => (value.trim() ? value : null)

/** Removes a block from its top corner; its name says which one ("Quitar el bloque: Profecía
 * «La Torre»"). */
function Remove({
  what,
  editor,
  getPos,
}: {
  what: string
  editor: ReactNodeViewProps['editor']
  getPos: ReactNodeViewProps['getPos']
}) {
  const { t } = useTranslation()
  const label = t('book.blockRemoveNamed', { what })
  // Deletes the block and leaves a text caret where it stood, never a whole block selected, so
  // the next key types instead of replacing another block (review NB3, NB5).
  const remove = () => {
    const at = getPos()
    if (typeof at !== 'number') return
    editor
      .chain()
      .command(({ tr }) => {
        const node = tr.doc.nodeAt(at)
        if (!node) return false
        tr.delete(at, at + node.nodeSize)
        const $at = tr.doc.resolve(Math.min(at, tr.doc.content.size))
        const caret = Selection.findFrom($at, 1, true) ?? Selection.findFrom($at, -1, true)
        if (caret) tr.setSelection(caret)
        return true
      })
      .run()
    editor.commands.focus()
  }
  return (
    <span className="chr-book-blocktools" contentEditable={false}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={44}
        className="chr-book-blockremove"
        aria-label={label}
        title={t('book.blockRemove')}
        onClick={remove}
      >
        <Trash2 size={18} aria-hidden="true" />
      </ActionIcon>
    </span>
  )
}

export function DialogueView({ node, updateAttributes }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const blocks = useBlocks()
  const id = (node.attrs.person as string | null) ?? null
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <Dialogue
        person={id ? blocks?.people.get(id) : undefined}
        speaker={
          <span contentEditable={false}>
            <Select
              variant="unstyled"
              classNames={{ input: 'chr-book-say-pick' }}
              aria-label={t('book.dialogue.speaker')}
              placeholder={t('book.dialogue.speaker')}
              data={blocks?.cast ?? []}
              value={id}
              onChange={(value) => updateAttributes({ person: value })}
              searchable
              comboboxProps={{ withinPortal: true }}
            />
          </span>
        }
      >
        <NodeViewContent<'span'> as="span" className="chr-book-inline-edit" />
      </Dialogue>
    </NodeViewWrapper>
  )
}

export function LetterView({ node, updateAttributes }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const attrs = node.attrs as { heading: string | null; signature: string | null }
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <Letter
        attrs={{ id: '', ...attrs }}
        heading={
          <input
            className="chr-book-letter-field chr-book-letter-from"
            contentEditable={false}
            aria-label={t('book.letter.heading')}
            placeholder={t('book.letter.heading')}
            maxLength={bookLetterLimits.heading}
            value={attrs.heading ?? ''}
            onChange={(event) => updateAttributes({ heading: orNull(event.currentTarget.value) })}
          />
        }
        signature={
          <input
            className="chr-book-letter-field chr-book-letter-sign"
            contentEditable={false}
            aria-label={t('book.letter.signature')}
            placeholder={t('book.letter.signature')}
            maxLength={bookLetterLimits.signature}
            value={attrs.signature ?? ''}
            onChange={(event) => updateAttributes({ signature: orNull(event.currentTarget.value) })}
          />
        }
      >
        <NodeViewContent />
      </Letter>
    </NodeViewWrapper>
  )
}

export function ProphecyView({ editor, getPos, node, updateAttributes }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const blocks = useBlocks()
  const attrs = node.attrs as { id: string; plot: string; card: string | null }
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <ProphecyCard
        attrs={attrs}
        world={blocks?.world}
        card={
          <input
            className="chr-book-card-field"
            contentEditable={false}
            aria-label={t('book.prophecy.card')}
            placeholder={t('book.prophecy.card')}
            maxLength={bookLetterLimits.card}
            value={attrs.card ?? ''}
            onChange={(event) => updateAttributes({ card: orNull(event.currentTarget.value) })}
          />
        }
      />
      <Remove
        editor={editor}
        getPos={getPos}
        what={
          attrs.card?.trim()
            ? `${t('book.block.prophecy')} «${attrs.card.trim()}»`
            : t('book.block.prophecy')
        }
      />
    </NodeViewWrapper>
  )
}

export function RollView({ editor, getPos, node, updateAttributes }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const blocks = useBlocks()
  const [editing, setEditing] = useState(false)
  const attrs = node.attrs as BookRoll['attrs']
  const person = attrs.person ? blocks?.people.get(attrs.person) : undefined
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <Roll
        attrs={attrs}
        person={person}
        fields={
          <span className="chr-book-roll-head" contentEditable={false}>
            <small className="user-copy">
              {[
                person?.name,
                attrs.check?.trim(),
                t('book.roll.die', { die: attrs.die }),
                t('book.roll.result', { value: withMinus(attrs.result) }),
              ]
                .filter(Boolean)
                .join(', ')}
            </small>
            <button type="button" className="chr-book-link" onClick={() => setEditing(true)}>
              {t('book.roll.edit')}
            </button>
          </span>
        }
      >
        <NodeViewContent<'span'> as="span" className="chr-book-inline-edit" />
      </Roll>
      <Remove
        editor={editor}
        getPos={getPos}
        what={[t('book.block.roll'), attrs.check?.trim()].filter(Boolean).join(' ')}
      />
      {editing && (
        <RollDialog
          initial={attrs}
          cast={blocks?.cast ?? []}
          onClose={() => setEditing(false)}
          onSave={(next) => {
            updateAttributes(next)
            setEditing(false)
          }}
        />
      )}
    </NodeViewWrapper>
  )
}

export function MilestoneView({ editor, getPos, node }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const blocks = useBlocks()
  const attrs = node.attrs as { id: string; fact: string }
  const fact = blocks?.world?.facts.get(attrs.fact)?.fact.body
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <Milestone attrs={attrs} world={blocks?.world} />
      <Remove
        editor={editor}
        getPos={getPos}
        what={fact ? `${t('book.block.milestone')} «${fact}»` : t('book.block.milestone')}
      />
    </NodeViewWrapper>
  )
}

export function ThreadsView({ editor, getPos }: ReactNodeViewProps) {
  const { t } = useTranslation()
  const blocks = useBlocks()
  return (
    <NodeViewWrapper className="chr-book-special" data-drag-handle="">
      <ChapterThreads world={blocks?.world} people={blocks?.people ?? new Map()} />
      <Remove editor={editor} getPos={getPos} what={t('book.block.threads')} />
    </NodeViewWrapper>
  )
}

type RollFields = Omit<BookRoll['attrs'], 'id'>

/** The die, its result and what was rolled (B4 A). */
export function RollDialog({
  initial,
  cast,
  onClose,
  onSave,
}: {
  initial: RollFields | null
  cast: { value: string; label: string }[]
  onClose: () => void
  onSave: (roll: RollFields) => void
}) {
  const { t } = useTranslation()
  const [die, setDie] = useState<Die>(initial?.die ?? 20)
  const [result, setResult] = useState<number | string>(initial?.result ?? '')
  const [natural, setNatural] = useState<number | string>(initial?.natural ?? '')
  const [check, setCheck] = useState(initial?.check ?? '')
  const [person, setPerson] = useState<string | null>(initial?.person ?? null)
  const value = typeof result === 'number' ? result : Number.parseInt(result, 10)
  const nat = typeof natural === 'number' ? natural : Number.parseInt(natural, 10)
  const validNat = natural === '' || (Number.isInteger(nat) && nat >= 1 && nat <= die)
  const valid = Number.isInteger(value) && value >= -999 && value <= 999 && validNat
  return (
    <Modal
      opened
      onClose={onClose}
      title={t('book.block.roll')}
      centered
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          onSave({
            die,
            result: value,
            natural: natural === '' ? null : nat,
            check: orNull(check),
            person,
          })
        }}
      >
        <Stack gap="md">
          <SegmentedControl
            aria-label={t('book.roll.dieLabel')}
            value={String(die)}
            onChange={(next) => setDie(Number(next) as Die)}
            data={dice.map((d) => ({ value: String(d), label: t('book.roll.die', { die: d }) }))}
            fullWidth
          />
          <Group grow align="flex-start">
            <NumberInput
              label={t('book.roll.resultLabel')}
              value={result}
              onChange={setResult}
              allowDecimal={false}
              min={-999}
              max={999}
              data-autofocus
            />
            <NumberInput
              label={t('book.roll.naturalLabel')}
              value={natural}
              onChange={setNatural}
              allowDecimal={false}
              min={1}
              max={die}
              error={validNat ? undefined : t('book.roll.naturalRange', { die })}
            />
          </Group>
          <TextInput
            label={t('book.roll.check')}
            placeholder={t('book.roll.checkPlaceholder')}
            maxLength={bookLetterLimits.check}
            value={check}
            onChange={(event) => setCheck(event.currentTarget.value)}
          />
          <Select
            label={t('book.roll.who')}
            data={cast}
            value={person}
            onChange={setPerson}
            searchable
            clearable
          />
          <Group justify="flex-end">
            <Button type="submit" mih={44} disabled={!valid}>
              {t(initial ? 'book.roll.save' : 'book.roll.add')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/** A prophecy is a plot thread: pick an open one or write a new one from this episode (B3 A). */
export function ProphecyDialog({
  plots,
  episode,
  onClose,
  onPick,
}: {
  plots: readonly Plot[]
  episode: number
  onClose: () => void
  onPick: (plot: string) => void
}) {
  const { t } = useTranslation()
  const writes = useThreadWrites()
  const failed = useSaveFailed()
  const open = plots.filter((plot) => plot.closed_episode === null && !plot.dm_only)
  const [mode, setMode] = useState<'new' | 'open'>('new')
  const [picked, setPicked] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (mode === 'open') {
      if (picked) onPick(picked)
      return
    }
    const text = body.trim()
    if (!text) return
    const id = crypto.randomUUID()
    setBusy(true)
    try {
      await writes.plot.mutateAsync({
        id,
        revision: null,
        draft: {
          body: text,
          people: [],
          from_episode: episode,
          closed_episode: null,
          x: 40 + (plots.length % 8) * 30,
          y: 40 + (plots.length % 8) * 20,
          dm_only: false,
        },
      })
      onPick(id)
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      opened
      onClose={onClose}
      title={t('book.block.prophecy')}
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
          {open.length > 0 && (
            <SegmentedControl
              aria-label={t('book.prophecy.which')}
              value={mode}
              onChange={(value) => setMode(value as 'new' | 'open')}
              data={[
                { value: 'new', label: t('book.prophecy.new') },
                { value: 'open', label: t('book.prophecy.existing') },
              ]}
              fullWidth
            />
          )}
          {mode === 'new' ? (
            <>
              <Textarea
                label={t('book.prophecy.text')}
                autosize
                minRows={2}
                maxRows={6}
                maxLength={threadLimits.plot}
                value={body}
                data-autofocus
                onChange={(event) => setBody(event.currentTarget.value)}
              />
              <Text size="sm" c="dimmed">
                {t('book.world.fromEpisode', { n: episode })}
              </Text>
            </>
          ) : (
            <Select
              label={t('book.prophecy.existing')}
              data={open.map((plot) => ({ value: plot.id, label: plot.body }))}
              value={picked}
              onChange={setPicked}
              searchable
            />
          )}
          <Group justify="flex-end">
            <Button
              type="submit"
              mih={44}
              loading={busy}
              disabled={mode === 'new' ? !body.trim() : !picked}
            >
              {t('book.prophecy.add')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/** A milestone block writes the milestone into the person's life line first (B5 A). */
export function MilestoneDialog({
  cast,
  episode,
  dm,
  onClose,
  onSaved,
}: {
  cast: { value: string; label: string }[]
  episode: number
  dm: boolean
  onClose: () => void
  onSaved: (fact: Fact) => void
}) {
  const { t } = useTranslation()
  const [person, setPerson] = useState<string | null>(null)
  return (
    <Modal
      opened
      onClose={onClose}
      title={t('book.block.milestone')}
      centered
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="md">
        <Select
          label={t('book.milestone.who')}
          data={cast}
          value={person}
          onChange={setPerson}
          searchable
          data-autofocus
        />
        {person && (
          <FactComposer
            key={person}
            personId={person}
            episode={episode}
            dm={dm}
            editing={null}
            initialKind="milestone"
            onSaved={(fact) => {
              if (fact.kind === 'milestone' && !fact.dm_only) onSaved(fact)
            }}
            onDone={onClose}
          />
        )}
      </Stack>
    </Modal>
  )
}
