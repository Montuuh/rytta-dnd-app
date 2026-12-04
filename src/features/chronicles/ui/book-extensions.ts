import { Extension, Node, mergeAttributes, type Editor, type Range } from '@tiptap/core'
import Mention from '@tiptap/extension-mention'
import UniqueID from '@tiptap/extension-unique-id'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { NodeSelection, PluginKey, Selection } from '@tiptap/pm/state'
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { ComponentType } from 'react'
import { bookDocSchema, type BookDoc, type PictureLayout } from '../domain/book'

/** RYT-216: the editor's schema is the server's list of nodes, so a paste keeps nothing else. */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    bookBlocks: {
      insertAsterism: () => ReturnType
      insertPicture: (attrs: {
        layout: PictureLayout
        pictures: string[]
        side?: 'start' | 'end' | null
      }) => ReturnType
      moveBlock: (direction: -1 | 1) => ReturnType
    }
  }
}

/** RYT-217: the node views of the special blocks, drawn by the editor. */
export type SpecialViews = Record<
  'dialogue' | 'letter' | 'prophecy' | 'roll' | 'milestone' | 'chapterThreads',
  ComponentType<ReactNodeViewProps>
>

const attr = (name: string, fallback: unknown = null) => ({
  [name]: {
    default: fallback,
    parseHTML: (el: HTMLElement) => {
      const raw = el.getAttribute(`data-${name}`)
      if (raw === null) return fallback
      return typeof fallback === 'number' ? Number(raw) : raw
    },
    renderHTML: (attrs: Record<string, unknown>) =>
      attrs[name] === null || attrs[name] === undefined
        ? {}
        : { [`data-${name}`]: String(attrs[name]) },
  },
})

// Inputs and buttons inside a block keep their own keys and clicks.
const ownEvents = {
  stopEvent: ({ event }: { event: Event }) =>
    event.target instanceof HTMLElement &&
    event.target.closest('input, textarea, button, select, [role="combobox"]') !== null,
}

/** The special blocks of a chronicle (B1 A): each one a node the server knows. */
export function specialNodes(views: SpecialViews) {
  const block = (
    name: keyof SpecialViews,
    spec: { content?: string; attrs: Record<string, unknown> },
  ) =>
    Node.create({
      name,
      group: 'block',
      ...(spec.content ? { content: spec.content } : { atom: true }),
      selectable: true,
      draggable: true,
      defining: true,
      isolating: true,
      addAttributes: () => spec.attrs,
      parseHTML: () => [{ tag: `div[data-block="${name}"]` }],
      renderHTML: ({ HTMLAttributes }) =>
        spec.content
          ? ['div', mergeAttributes(HTMLAttributes, { 'data-block': name }), 0]
          : ['div', mergeAttributes(HTMLAttributes, { 'data-block': name })],
      addNodeView: () => ReactNodeViewRenderer(views[name], ownEvents),
    })
  return [
    block('dialogue', { content: 'inline*', attrs: { ...attr('person') } }),
    block('letter', {
      content: 'paragraph+',
      attrs: { ...attr('heading'), ...attr('signature') },
    }),
    block('prophecy', { attrs: { ...attr('plot'), ...attr('card') } }),
    block('roll', {
      content: 'inline*',
      attrs: {
        ...attr('die', 20),
        ...attr('result', 10),
        ...attr('natural'),
        ...attr('check'),
        ...attr('person'),
      },
    }),
    block('milestone', { attrs: { ...attr('fact') } }),
    block('chapterThreads', { attrs: {} }),
  ]
}

/** The block that holds the selection, as the book stores it: its id and place. */
export function currentBlock(editor: Editor) {
  const { $from } = editor.state.selection
  const index =
    $from.depth > 0 ? $from.index(0) : Math.min($from.index(0), editor.state.doc.childCount - 1)
  const node = editor.state.doc.maybeChild(index)
  const id = node?.attrs.id as string | null | undefined
  return id ? { blockId: id, index } : null
}

export const Asterism = Node.create({
  name: 'asterism',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-asterism]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes(HTMLAttributes, { 'data-asterism': '', class: 'chr-book-asterism' }),
    '⁂',
  ],
  addCommands() {
    return {
      insertAsterism:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    }
  },
})

export function pictureNode(view: ComponentType<ReactNodeViewProps>) {
  return Node.create({
    name: 'picture',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,
    addAttributes: () => ({
      layout: {
        default: 'full',
        parseHTML: (el) => el.getAttribute('data-layout') ?? 'full',
        renderHTML: (attrs) => ({ 'data-layout': attrs.layout }),
      },
      pictures: {
        default: [],
        parseHTML: (el) => (el.getAttribute('data-pictures') ?? '').split(',').filter(Boolean),
        renderHTML: (attrs) => ({ 'data-pictures': (attrs.pictures as string[]).join(',') }),
      },
      caption: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-caption'),
        renderHTML: (attrs) => (attrs.caption ? { 'data-caption': attrs.caption } : {}),
      },
      side: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-side'),
        renderHTML: (attrs) => (attrs.side ? { 'data-side': attrs.side } : {}),
      },
    }),
    parseHTML: () => [{ tag: 'figure[data-picture]' }],
    renderHTML: ({ HTMLAttributes }) => [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-picture': '' }),
    ],
    addNodeView: () =>
      ReactNodeViewRenderer(view, {
        // Inputs inside the picture (its caption) keep their own keys and clicks.
        stopEvent: ({ event }) =>
          event.target instanceof HTMLElement &&
          event.target.closest('input, textarea, button') !== null,
      }),
    addCommands() {
      return {
        insertPicture:
          (attrs) =>
          ({ commands }) =>
            commands.insertContent({
              type: this.name,
              attrs: { caption: null, side: null, ...attrs },
            }),
      }
    },
  })
}

/** Moves the top-level block holding the selection one place up or down (L3: "move"). */
export const BlockMoves = Extension.create({
  name: 'blockMoves',
  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': () => this.editor.commands.moveBlock(-1),
      'Alt-ArrowDown': () => this.editor.commands.moveBlock(1),
    }
  },
  addCommands() {
    return {
      moveBlock:
        (direction) =>
        ({ state, dispatch }) => {
          const { $from } = state.selection
          const index = $from.index(0)
          const target = index + direction
          if (target < 0 || target >= state.doc.childCount) return false
          if (!dispatch) return true
          const node = state.doc.child(index)
          const neighbour = state.doc.child(target)
          const start = $from.posAtIndex(index, 0)
          const offset = state.selection.from - start
          // Up: the block goes where its neighbour starts; down: after the neighbour, once removed.
          const at = direction === -1 ? start - neighbour.nodeSize : start + neighbour.nodeSize
          const tr = state.tr.delete(start, start + node.nodeSize).insert(at, node)
          tr.setSelection(
            node.isAtom
              ? NodeSelection.create(tr.doc, at)
              : Selection.near(
                  tr.doc.resolve(Math.min(at + Math.max(offset, 1), tr.doc.content.size)),
                ),
          )
          dispatch(tr.scrollIntoView())
          return true
        },
    }
  },
})

export type MenuItem = {
  key: string
  label: string
  glyph: string
  run: (editor: Editor, range: Range) => void
}

/** A suggestion's state for a React menu: the items, the chosen one and where to draw it. */
export type MenuState<I> = {
  items: I[]
  index: number
  /** Where the caret is now; read again after the page scrolls. */
  rect: (() => DOMRect | null) | null
  pick: (item: I) => void
} | null

export function menuStore<I>() {
  let state: MenuState<I> = null
  const listeners = new Set<() => void>()
  const set = (next: MenuState<I>) => {
    state = next
    listeners.forEach((listener) => listener())
  }
  return {
    get: () => state,
    set,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Arrow keys, Enter and Escape while the menu is open. */
    key: (event: KeyboardEvent) => {
      if (!state || state.items.length === 0) return event.key === 'Escape' && state !== null
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        set({ ...state, index: (state.index + step + state.items.length) % state.items.length })
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        state.pick(state.items[state.index]!)
        return true
      }
      if (event.key === 'Escape') {
        set(null)
        return true
      }
      return false
    },
  }
}
export type MenuStore<I> = ReturnType<typeof menuStore<I>>

function bridge<I>(store: MenuStore<I>) {
  return () => {
    const show = (props: SuggestionProps<I, I>) =>
      store.set({
        items: props.items,
        index: Math.min(store.get()?.index ?? 0, Math.max(0, props.items.length - 1)),
        rect: props.clientRect ?? null,
        pick: (item) => props.command(item),
      })
    return {
      onStart: (props: SuggestionProps<I, I>) => {
        store.set(null)
        show(props)
      },
      onUpdate: show,
      onExit: () => store.set(null),
      onKeyDown: ({ event }: { event: KeyboardEvent }) => store.key(event),
    }
  }
}

/** "/" on an empty line opens the blocks (L3 A, tablet). */
export function slashCommands(store: MenuStore<MenuItem>, items: (query: string) => MenuItem[]) {
  return Extension.create({
    name: 'slashCommands',
    addProseMirrorPlugins() {
      return [
        Suggestion<MenuItem, MenuItem>({
          editor: this.editor,
          pluginKey: new PluginKey('bookSlash'),
          char: '/',
          startOfLine: true,
          items: ({ query }) => items(query),
          command: ({ editor, range, props }) => props.run(editor, range),
          render: bridge(store),
        }),
      ]
    },
  })
}

/** A cast member to mention, or (B12 A) a name to create in the cast. */
export type MentionItem = { id: string; label: string; hint: string; create?: boolean }

/** The editor's extensions. Mentions keep only the person id; the name is read live. */
export function bookExtensions(options: {
  placeholder: string
  picture: ComponentType<ReactNodeViewProps>
  name: (id: string) => string
  slash: MenuStore<MenuItem>
  slashItems: (query: string) => MenuItem[]
  mentions: MenuStore<MentionItem>
  people: (query: string) => MentionItem[]
  special: SpecialViews
  /** "Crear «X» en el reparto": creates the person and returns its id. */
  createPerson: (name: string) => Promise<string | null>
}) {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      code: false,
      codeBlock: false,
      strike: false,
      horizontalRule: false,
      link: false,
      underline: false,
    }),
    UniqueID.configure({
      types: [
        'paragraph',
        'heading',
        'blockquote',
        'bulletList',
        'orderedList',
        'asterism',
        'picture',
        'dialogue',
        'letter',
        'prophecy',
        'roll',
        'milestone',
        'chapterThreads',
      ],
    }),
    Placeholder.configure({ placeholder: options.placeholder, showOnlyCurrent: true }),
    Asterism,
    pictureNode(options.picture),
    ...specialNodes(options.special),
    BlockMoves,
    slashCommands(options.slash, options.slashItems),
    Mention.extend({
      addAttributes: () => ({
        id: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-id'),
          renderHTML: (attrs) => ({ 'data-id': attrs.id }),
        },
      }),
    }).configure({
      HTMLAttributes: { class: 'chr-book-mention' },
      renderText: ({ node }) => options.name(node.attrs.id as string),
      renderHTML: ({ node }) => [
        'span',
        { 'data-type': 'mention', 'data-id': node.attrs.id, class: 'chr-book-mention' },
        options.name(node.attrs.id as string),
      ],
      suggestion: {
        char: '@',
        pluginKey: new PluginKey('bookMention'),
        items: ({ query }) => options.people(query),
        command: ({ editor, range, props: attrs }) => {
          const props = attrs as unknown as MentionItem
          const put = (id: string) =>
            editor
              .chain()
              .focus()
              .insertContent([
                { type: 'mention', attrs: { id } },
                { type: 'text', text: ' ' },
              ])
              .run()
          if (!props.create) {
            editor.chain().focus().deleteRange(range).run()
            put(props.id)
            return
          }
          editor.chain().focus().deleteRange(range).run()
          void options.createPerson(props.label).then((id) => {
            if (id) put(id)
            else editor.chain().focus().insertContent(props.label).run()
          })
        },
        render: bridge(options.mentions),
      },
    }),
  ]
}

const allowedAttrs: Record<string, string[]> = {
  paragraph: ['id'],
  heading: ['id', 'level'],
  blockquote: ['id'],
  bulletList: ['id'],
  orderedList: ['id', 'start', 'type'],
  asterism: ['id'],
  picture: ['id', 'layout', 'pictures', 'caption', 'side'],
  mention: ['id'],
  dialogue: ['id', 'person'],
  letter: ['id', 'heading', 'signature'],
  prophecy: ['id', 'plot', 'card'],
  roll: ['id', 'die', 'result', 'natural', 'check', 'person'],
  milestone: ['id', 'fact'],
  chapterThreads: ['id'],
}

/** The editor's JSON reduced to what the book stores, then checked like the server checks it. */
export function toBookDoc(json: unknown): BookDoc | null {
  const clean = (node: unknown): unknown => {
    if (!node || typeof node !== 'object') return node
    const source = node as Record<string, unknown>
    const out: Record<string, unknown> = { type: source.type }
    if (typeof source.text === 'string') out.text = source.text
    if (Array.isArray(source.marks) && source.marks.length > 0)
      out.marks = source.marks.map((mark) => ({ type: (mark as { type: string }).type }))
    const keep = allowedAttrs[source.type as string]
    if (keep && source.attrs && typeof source.attrs === 'object') {
      const attrs = source.attrs as Record<string, unknown>
      out.attrs = Object.fromEntries(
        keep.filter((key) => key in attrs).map((key) => [key, attrs[key]]),
      )
      if (source.type === 'orderedList') {
        const list = out.attrs as Record<string, unknown>
        if (list.type !== null && list.type !== undefined) list.type = null
        if (list.start === 1) list.start = null
      }
    }
    if (Array.isArray(source.content) && source.content.length > 0)
      out.content = source.content.map(clean)
    return out
  }
  const parsed = bookDocSchema.safeParse(clean(json))
  return parsed.success ? parsed.data : null
}
