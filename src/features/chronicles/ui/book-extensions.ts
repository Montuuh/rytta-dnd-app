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

export type MentionItem = { id: string; label: string; hint: string }

/** The editor's extensions. Mentions keep only the person id; the name is read live. */
export function bookExtensions(options: {
  placeholder: string
  picture: ComponentType<ReactNodeViewProps>
  name: (id: string) => string
  slash: MenuStore<MenuItem>
  slashItems: (query: string) => MenuItem[]
  mentions: MenuStore<MentionItem>
  people: (query: string) => MentionItem[]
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
      ],
    }),
    Placeholder.configure({ placeholder: options.placeholder, showOnlyCurrent: true }),
    Asterism,
    pictureNode(options.picture),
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
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: 'mention', attrs: { id: props.id } },
              { type: 'text', text: ' ' },
            ])
            .run()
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
